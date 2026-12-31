/* Считываемость верхней панели на всех временах суток.
   Плашки — стекло поверх сцены, поэтому цвет под текстом зависит от того, что за плашкой: небо, солнце, холмы, лианы, лампа.
   Тест накладывает стекло каждой темы на каждый цвет её сцены и проверяет контрастность по WCAG:
   текст не ниже 4.5:1, золотые знаки и кружки времени суток не ниже 3:1. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = sel => {
  const m = src.match(new RegExp(sel.replace('.', '\\.') + '\\{([^}]*)\\}'));
  if (!m) throw new Error('в index.html нет блока ' + sel);
  const vars = {};
  for (const v of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[v[1]] = v[2].trim();
  return vars;
};
const root = block(':root');
const THEMES = ['dawn', 'day', 'dusk', 'night'].map(id => ({id, v: {...root, ...block('.t-' + id)}}));

const parse = s => {
  s = String(s).trim();
  if (s === 'transparent') return [0, 0, 0, 0];
  let m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; }
  throw new Error('не разобрать цвет ' + s);
};
/* цвет a поверх непрозрачного b */
const over = (a, b, k = 1) => { const t = a[3] * k; return [0, 1, 2].map(i => a[i] * t + b[i] * (1 - t)).concat(1); };
const lum = c => { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/* всё, что может оказаться за плашкой верхней панели: небо, светило и ореол, облака, холмы, пол, лианы и абажуры ламп */
const BEHIND = ['sky0', 'sky1', 'sky2', 'sky3', 'sun', 'sun-core', 'halo', 'cloud', 'hill0', 'hill1', 'hill2', 'floor0', 'fol0', 'fol1', 'fol2'];
const NONTEXT = ['sky0', 'sky1', 'sky2', 'sky3', 'sun', 'sun-core', 'halo', 'cloud', 'hill0', 'hill1', 'hill2'];

for (const {id, v} of THEMES) {
  const glass = parse(v.chip), ink = parse(v['ink-top']);
  const backs = BEHIND.map(k => [k, parse(v[k])]);

  test(`${id}: текст на плашках верхней панели читается на любом фоне (≥ 4.5:1)`, () => {
    for (const [k, b] of backs) {
      const under = over(glass, b);
      const r = ratio(ink, under);
      assert.ok(r >= 4.5, `${id}: текст на стекле поверх ${k} — ${r.toFixed(2)}:1`);
    }
  });

  /* золотые знаки на стекле: обводка «семя дня», рамка выполненной цели, полоса прогресса, точка новой находки.
     Это не текст, им хватает 3:1 на больших фонах (небо, светило, облака, холмы); тонкие лианы за плашкой в расчёт не берутся */
  test(`${id}: золото интерфейса видно на стекле (≥ 3:1)`, () => {
    const g = parse(v['gold-ui']);
    for (const [name, b] of backs) {
      if (!NONTEXT.includes(name)) continue;
      const r = ratio(g, over(glass, b));
      assert.ok(r >= 3, `${id}: золото поверх ${name} — ${r.toFixed(2)}:1`);
    }
  });

  /* кружки времени суток живут в карточке настроек. Карточка тёмная при любом времени суток, но обводка кружков (--sw-ring) от него зависит:
     каждый кружок должен отличаться от фона карточки заливкой или своей обводкой */
  test(`${id}: кружки времени суток различимы на карточке настроек (≥ 3:1)`, () => {
    const ring = parse(v['sw-ring']);
    for (const t of ['sw-dawn', 'sw-day', 'sw-dusk', 'sw-night']) {
      for (const k of ['over-soil0', 'over-soil1']) {
        const card = parse(v[k]), cands = [ratio(parse(v[t]), card), ratio(over(ring, card), card)];
        if (t === 'sw-night') cands.push(ratio(over(parse(v['sw-night-line']), card), card));
        const best = Math.max(...cands);
        assert.ok(best >= 3, `${id}: кружок ${t} на ${k} — ${best.toFixed(2)}:1`);
      }
    }
  });

  test(`${id}: ореол под счётом того же тона, что стекло`, () => {
    const h = parse(v['halo-top']);
    /* светлый текст — тёмный ореол, тёмный текст — светлый */
    assert.ok(ratio(ink, [h[0], h[1], h[2], 1]) >= 7, `${id}: ореол ${v['halo-top']} слабо отделяет счёт`);
  });

  /* плашки инструментов под грядкой: стекло --card поверх пола теплицы и листвы. Рисунок лопатки и точки её запаса — не текст,
     им хватает 3:1: опознаётся либо тёмный край янтарной эмали (--y2), либо обводка инструмента (--tool-rim) */
  test(`${id}: лопатка и её запас видны на плашке под грядкой (≥ 3:1)`, () => {
    const card = parse(v.card), rim = parse(v['tool-rim']), blade = parse(v.y2);
    for (const k of ['floor0', 'floor1', 'fol0', 'fol1', 'fol2']) {
      const pill = over(card, parse(v[k]));
      const best = Math.max(ratio(blade, pill), ratio(over(rim, pill), pill));
      assert.ok(best >= 3, `${id}: лопатка на плашке поверх ${k} — ${best.toFixed(2)}:1`);
    }
  });

  /* пустая лопатка и потраченные точки запаса держатся только на обводке: заливка у них бледная. Значит, обводка одна должна давать 3:1 на любом фоне */
  test(`${id}: обводка инструмента одна видна на плашке под грядкой (≥ 3:1)`, () => {
    const card = parse(v.card), rim = parse(v['tool-rim']);
    for (const k of ['floor0', 'floor1', 'fol0', 'fol1', 'fol2']) {
      const pill = over(card, parse(v[k])), r = ratio(over(rim, pill), pill);
      assert.ok(r >= 3, `${id}: обводка на плашке поверх ${k} — ${r.toFixed(2)}:1`);
    }
  });
}

/* карточки поверх игры одного тёмного цвета при любом времени суток: их цвета заданы в :root */
test('карточки: текст читается (≥ 4.5:1), золото выбора и медали видны (≥ 3:1)', () => {
  for (const k of ['over-soil0', 'over-soil1']) {
    const card = parse(root[k]);
    for (const t of ['over-ink', 'over-muted']) {
      const r = ratio(over(parse(root[t]), card), card);
      assert.ok(r >= 4.5, `текст ${t} на ${k} — ${r.toFixed(2)}:1`);
    }
    for (const t of ['gold', 'medal1', 'medal2', 'medal3']) {
      const r = ratio(over(parse(root[t]), card), card);
      assert.ok(r >= 3, `${t} на ${k} — ${r.toFixed(2)}:1`);
    }
  }
  /* бронза, серебро и золото отличаются друг от друга не только цветом: рядом всегда стоит слово; здесь проверяется, что бронза не сливается с золотом по светлоте */
  assert.ok(ratio(parse(root.medal3), parse(root.medal1)) >= 1.5, 'бронза и золото слишком близки по светлоте');
});
