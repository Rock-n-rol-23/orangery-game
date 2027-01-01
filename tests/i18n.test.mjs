/* Словарь языков: наборы ru, en и pt совпадают по ключам и по виду значений, формы числа выбираются верно,
   язык при старте выбирается в заданном порядке, а в коде игры нет надписей мимо словаря. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE} from './pure.mjs';

const {I18N, LANGS, tx, tn, cn, setLang, pickLang, langOf} = PURE;
const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const CYR = /[А-Яа-яЁё]/;
/* формы числа: в русском их три, в английском и португальском две */
const PLURALS = ['pts', 'move', 'moveGen', 'bud', 'flower', 'lotus', 'merge', 'dbl', 'day', 'times', 'leftV'];
/* каждое значение словаря листом: путь и строка */
const leaves = (v, path, out = []) => {
  if (typeof v === 'string') out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => leaves(x, path + '[' + i + ']', out));
  else Object.keys(v).forEach(k => leaves(v[k], path ? path + '.' + k : k, out));
  return out;
};
const shape = v => typeof v === 'string' ? 's' : Array.isArray(v) ? '[' + v.map(shape).join(',') + ']' : '{' + Object.keys(v).sort().map(k => k + ':' + shape(v[k])).join(',') + '}';
const holes = s => (s.match(/\{\w+\}/g) || []).sort().join(' ');
const each = fn => { try { LANGS.forEach(l => { setLang(l); fn(l); }); } finally { setLang('ru'); } };

test('языки: ровно три, русский по умолчанию', () => {
  assert.deepEqual(LANGS, ['ru', 'en', 'pt']);
  assert.deepEqual(Object.keys(I18N).sort(), ['en', 'pt', 'ru']);
  assert.equal(PURE.lang(), 'ru');
  assert.deepEqual(Object.keys(PURE.LANG_NAMES), LANGS);
});

test('словарь: во всех языках одни и те же ключи', () => {
  const ru = Object.keys(I18N.ru).sort();
  assert.ok(ru.length > 300, 'ключей подозрительно мало: ' + ru.length);
  for (const l of ['en', 'pt']) {
    const k = Object.keys(I18N[l]).sort();
    assert.deepEqual(k.filter(x => ru.indexOf(x) < 0), [], l + ': лишние ключи');
    assert.deepEqual(ru.filter(x => k.indexOf(x) < 0), [], l + ': не хватает ключей');
  }
  /* названия и рецепты всех 17 растений */
  const plants = Object.keys(I18N.ru.plants).sort();
  assert.equal(plants.length, 17);
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(I18N[l].plants).sort(), plants, l + ': растения');
    for (const k of plants) assert.ok(I18N[l].plants[k].length === 2 && I18N[l].plants[k].every(x => typeof x === 'string' && x.trim()), `${l}: plants.${k}`);
  }
});

test('словарь: вид значений совпадает (строка, список, число строк), кроме форм числа', () => {
  for (const k of Object.keys(I18N.ru)) {
    if (PLURALS.indexOf(k) >= 0) continue;
    for (const l of ['en', 'pt']) assert.equal(shape(I18N[l][k]), shape(I18N.ru[k]), `${l}: ${k}`);
  }
  for (const k of PLURALS) {
    assert.equal(I18N.ru[k].length, 3, 'ru: ' + k);
    assert.equal(I18N.en[k].length, 2, 'en: ' + k);
    assert.equal(I18N.pt[k].length, 2, 'pt: ' + k);
  }
});

test('словарь: подстановки {имя} одинаковы во всех языках', () => {
  const ru = new Map(leaves(I18N.ru, ''));
  /* «остался/осталось» в английском не нужен: там глагол стоит в самой фразе */
  const free = {en: ['bflyLeft']};
  for (const l of ['en', 'pt']) for (const [path, s] of leaves(I18N[l], '')) {
    if (PLURALS.some(k => path.startsWith(k + '['))) continue;
    if ((free[l] || []).indexOf(path) >= 0) { assert.ok(holes(ru.get(path)).indexOf(holes(s).split(' ')[0]) >= 0, `${l}: ${path}`); continue; }
    assert.equal(holes(s), holes(ru.get(path)), `${l}: ${path}`);
  }
});

test('словарь: пустых надписей нет, в переводах нет кириллицы, в русском она есть', () => {
  const empty = {ru: ['stageNew[0]', 'stageNew[1]'], en: ['stageNew[0]', 'stageNew[1]', 'leftV[0]', 'leftV[1]'], pt: ['stageNew[0]', 'stageNew[1]']};
  for (const l of LANGS) for (const [path, s] of leaves(I18N[l], '')) {
    if (empty[l].indexOf(path) >= 0) { assert.equal(s, '', `${l}: ${path}`); continue; }
    /* sep — разделитель разрядов: в русском это пробел */
    if (path === 'sep') { assert.equal(s.length, 1, `${l}: sep`); continue; }
    assert.ok(s.trim().length > 0, `${l}: ${path} пусто`);
    if (l !== 'ru') assert.ok(!CYR.test(s), `${l}: ${path} с кириллицей: ${s}`);
  }
  /* русская надпись без единой русской буквы — либо служебный шаблон, либо забытый перевод */
  const plain = leaves(I18N.ru, '').filter(([, s]) => s && !CYR.test(s)).map(([path]) => path).sort();
  assert.deepEqual(plain, ['date', 'herbTimes', 'sep', 'timesColon']);
  /* переводы не остались русскими строками и не совпадают с ними целиком */
  const ru = new Map(leaves(I18N.ru, ''));
  for (const l of ['en', 'pt']) for (const [path, s] of leaves(I18N[l], '')) {
    if (!CYR.test(ru.get(path) || '')) continue;
    assert.notEqual(s, ru.get(path), `${l}: ${path} не переведено`);
  }
});

test('формы числа: ходы, очки, бутоны, цветки, лотосы на трёх языках', () => {
  const ru = {move: ['ход', 'хода', 'ходов'], pts: ['очко', 'очка', 'очков'], bud: ['бутон', 'бутона', 'бутонов'], flower: ['цветок', 'цветка', 'цветков'], lotus: ['лотос', 'лотоса', 'лотосов']};
  const one = [1, 21, 31, 101, 1001], few = [2, 3, 4, 22, 34, 102], many = [0, 5, 6, 10, 11, 12, 13, 14, 19, 20, 25, 100, 111, 112, 1000];
  setLang('ru');
  for (const k of Object.keys(ru)) {
    for (const n of one) assert.equal(tn(k, n), ru[k][0], `ru ${k} ${n}`);
    for (const n of few) assert.equal(tn(k, n), ru[k][1], `ru ${k} ${n}`);
    for (const n of many) assert.equal(tn(k, n), ru[k][2], `ru ${k} ${n}`);
  }
  assert.equal(cn('move', 5), '5 ходов');
  assert.equal(PURE.movesUpTo(21), '21 хода');
  assert.equal(PURE.movesUpTo(20), '20 ходов');
  const two = {
    en: {move: ['move', 'moves'], pts: ['point', 'points'], bud: ['bud', 'buds'], flower: ['flower', 'flowers'], lotus: ['lotus', 'lotuses']},
    pt: {move: ['jogada', 'jogadas'], pts: ['ponto', 'pontos'], bud: ['botão', 'botões'], flower: ['flor', 'flores'], lotus: ['lótus', 'lótus']}
  };
  try {
    for (const l of ['en', 'pt']) {
      setLang(l);
      for (const k of Object.keys(two[l])) {
        assert.equal(tn(k, 1), two[l][k][0], `${l} ${k} 1`);
        for (const n of [0, 2, 5, 11, 21, 101]) assert.equal(tn(k, n), two[l][k][1], `${l} ${k} ${n}`);
      }
      assert.equal(PURE.ptsWord(1), two[l].pts[0]);
      assert.equal(PURE.movesWord(21), two[l].move[1]);
    }
    setLang('en');
    assert.equal(cn('move', 1), '1 move');
    assert.equal(cn('lotus', 3), '3 lotuses');
    assert.equal(PURE.movesUpTo(21), '21 moves');
    setLang('pt');
    assert.equal(cn('bud', 2), '2 botões');
    assert.equal(cn('flower', 1), '1 flor');
  } finally { setLang('ru'); }
});

test('надпись по ключу: подстановка, запасной русский, неизвестный ключ и язык', () => {
  assert.equal(tx('best', {n: 5}), 'рекорд 5');
  assert.equal(tx('stageOf', {n: 2, N: 6}), 'Ступень 2 из 6');
  assert.equal(tx('best'), 'рекорд {n}', 'без значений шаблон остаётся как есть');
  assert.equal(tx('нет-такого'), 'нет-такого');
  try {
    assert.equal(setLang('en'), 'en');
    assert.equal(tx('best', {n: 5}), 'best 5');
    assert.equal(tx('date', {d: 3, m: tx('months')[11]}), 'December 3');
    assert.equal(setLang('pt'), 'pt');
    assert.equal(tx('date', {d: 3, m: tx('months')[11]}), '3 de dezembro');
    assert.equal(setLang('de'), 'ru', 'незнакомый язык — русский');
    assert.equal(tx('date', {d: 3, m: tx('months')[11]}), '3 декабря');
  } finally { setLang('ru'); }
});

test('язык при старте: адрес, сохранённый выбор, площадка, браузер, запасной', () => {
  const p = pickLang;
  assert.equal(p({url: 'pt', saved: 'ru', pf: 'en', nav: 'ru-RU'}), 'pt', 'адрес главнее всего');
  assert.equal(p({url: null, saved: 'en', pf: 'ru', nav: 'pt-BR'}), 'en', 'затем выбор игрока');
  assert.equal(p({url: null, saved: null, pf: 'pt', nav: 'ru'}), 'pt', 'затем площадка');
  assert.equal(p({url: null, saved: null, pf: null, nav: 'pt-BR'}), 'pt', 'затем браузер');
  assert.equal(p({url: null, saved: null, pf: '', nav: 'ru-RU'}), 'ru');
  assert.equal(p({url: null, saved: null, pf: null, nav: 'en-US'}), 'en');
  /* не русский и не известный игре язык — английский */
  assert.equal(p({url: null, saved: null, pf: null, nav: 'de-DE'}), 'en');
  assert.equal(p({url: null, saved: null, pf: 'tr', nav: 'ru-RU'}), 'en', 'площадка назвала незнакомый язык');
  /* незнакомый язык в адресе и в сохранённом выборе пропускается */
  assert.equal(p({url: 'xx', saved: null, pf: null, nav: 'ru'}), 'ru');
  assert.equal(p({url: 'xx', saved: 'zz', pf: 'pt', nav: 'ru'}), 'pt');
  /* ничего не известно: русский */
  assert.equal(p({url: null, saved: null, pf: null, nav: null}), 'ru');
  assert.equal(p({}), 'ru');
  assert.equal(langOf('PT-br'), 'pt');
  assert.equal(langOf('en_US'), 'en');
  assert.equal(langOf('  ru '), 'ru');
  assert.equal(langOf(''), null);
  assert.equal(langOf(undefined), null);
  assert.equal(langOf('fr'), null);
  assert.equal(langOf('fr', 'en'), 'en');
});

test('расчётные надписи переведены: медали, рецепты, подпись результата', () => {
  /* шесть дней подряд — все шесть заданий круга */
  const days = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].map(PURE.taskOf);
  assert.equal(new Set(days.map(t => t.type + t.n)).size, 6);
  each(l => days.forEach(t => {
    const label = PURE.taskLabel(t), rec = PURE.taskRecipe(t), med = PURE.taskMedals(t);
    assert.ok(label && typeof label === 'string', l + ': подпись задания');
    assert.ok(rec.cap && typeof rec.cap === 'string', l + ': рецепт');
    assert.equal(med.length, 3);
    const all = [label, rec.cap, med.map(m => m.cap).join(' '), PURE.paceText(t, 3), PURE.tryText(true, 2, 14), PURE.tryText(false, 0, 14),
      PURE.shareText({daily: true, date: 'x', label, moves: 14, medal: 2}), PURE.shareText({score: 1200, lotus: 2}), PURE.leftText(10, 30), PURE.leftText(23, 40)].join(' | ');
    assert.equal(CYR.test(all), l === 'ru', `${l}: ${all}`);
    assert.ok(all.indexOf('{') < 0, `${l}: осталась подстановка: ${all}`);
  }));
  /* имена медалей для старых записей остаются русскими: на них опирается проверка пакета */
  assert.deepEqual(PURE.MEDAL_NAMES, ['бронза', 'серебро', 'золото']);
});

/* код игры без комментариев и без самого словаря */
function code() {
  let out = '', i = 0, st = null;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (st) { out += c; if (c === '\\') { out += d; i += 2; continue; } if (c === st || (c === '\n' && st !== '`')) st = null; i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); out += src.slice(i, e + 2).replace(/[^\n]/g, ' '); i = e + 2; continue; }
    if (c === '/' && d === '/' && src[i - 1] !== ':' && src[i - 1] !== '\\') { const e = src.indexOf('\n', i); out += ' '.repeat(e - i); i = e; continue; }
    if (c === '<' && src.startsWith('<!--', i)) { const e = src.indexOf('-->', i); out += src.slice(i, e + 3).replace(/[^\n]/g, ' '); i = e + 3; continue; }
    if (c === '"' || c === "'" || c === '`') st = c;
    out += c; i++;
  }
  const a = out.indexOf('const I18N={'), b = out.indexOf('const LANGS=');
  assert.ok(a > 0 && b > a, 'словарь в коде не найден');
  return out.slice(0, a) + out.slice(a, b).replace(/[^\n]/g, ' ') + out.slice(b);
}

test('в коде игры нет надписей мимо словаря', () => {
  const lines = code().split('\n'), hits = [];
  lines.forEach(l => { if (CYR.test(l)) hits.push(l.trim()); });
  /* разрешено: заголовок страницы до запуска кода, текст без JavaScript (на трёх языках), русские имена медалей старых записей,
     название русского языка в переключателе и клавиша «я» для отмены на русской раскладке */
  const ok = [/^<title>Оранжерея<\/title>$/, /^<noscript>/, /^const MEDAL_NAMES=\['бронза','серебро','золото'\];$/, /^const LANG_NAMES=\{ru:'Русский'/, /e\.key==='я'\|\|e\.key==='Я'/];
  const bad = hits.filter(h => !ok.some(re => re.test(h)));
  assert.deepEqual(bad.map(h => h.slice(0, 120)), []);
  assert.equal(hits.length, ok.length, 'каждое исключение встречается ровно один раз');
});

test('каждый ключ из кода есть в словаре, лишних ключей в словаре нет', () => {
  const body = code(), used = new Set();
  for (const m of body.matchAll(/\b(?:TR|TN|CN|tx|tn|cn)\('([A-Za-z0-9_]+)'(?=[,)\]])/g)) used.add(m[1]);
  assert.ok(used.size > 250, 'ключей в коде найдено мало: ' + used.size);
  const keys = Object.keys(I18N.ru);
  assert.deepEqual([...used].filter(k => keys.indexOf(k) < 0).sort(), [], 'в коде есть ключи, которых нет в словаре');
  /* ключи, которые код собирает из частей: TR('ad_'+…), TR('sc'+n+'t'), TR(cond?'a':'b') */
  const built = [/^ad_(ad|wait|early|fail)$/, /^stuck_(can|shovel|either|both|undo)$/, /^undo_(place|dig|swap)$/, /^th_(dawn|day|dusk|night)$/,
    /^gp_(buds|flowers|lotus|combo|score|big|double)$/, /^sc[2-6]t?$/, /^shop_(noads|cans5|shovels3)(_d)?$/];
  const tern = new Set();
  for (const m of body.matchAll(/\b(?:TR|TN|CN|tx)\(([^()]*\?[^()]*)\)/g)) for (const q of m[1].matchAll(/'([A-Za-z0-9_]+)'/g)) tern.add(q[1]);
  /* ключ, переданный дальше именем (say('ad_early'), shopCard('shopOk')): в коде он стоит строкой в кавычках */
  const named = k => k.length > 4 && body.indexOf("'" + k + "'") >= 0;
  const unused = keys.filter(k => !used.has(k) && !tern.has(k) && !built.some(re => re.test(k)) && !named(k)).sort();
  assert.deepEqual(unused, [], 'ключи словаря, которые код не использует');
  /* собранные из частей ключи существуют все до одного */
  for (const k of ['ad_ad', 'ad_wait', 'ad_early', 'ad_fail', 'stuck_can', 'stuck_shovel', 'stuck_either', 'stuck_both', 'stuck_undo', 'undo_place', 'undo_dig', 'undo_swap',
    'th_dawn', 'th_day', 'th_dusk', 'th_night', 'gp_buds', 'gp_flowers', 'gp_lotus', 'gp_combo', 'gp_score', 'gp_big', 'gp_double',
    'sc2', 'sc2t', 'sc3', 'sc3t', 'sc4', 'sc4t', 'sc5', 'sc5t', 'sc6', 'sc6t', 'shop_noads', 'shop_noads_d', 'shop_cans5', 'shop_cans5_d', 'shop_shovels3', 'shop_shovels3_d'])
    assert.ok(keys.indexOf(k) >= 0, 'нет ключа ' + k);
});

test('страница: значок без запроса к серверу, язык и заголовок ставит код', () => {
  assert.match(src, /<link rel="icon" href="data:image\/svg\+xml,/);
  assert.match(src, /document\.documentElement\.lang=/);
  assert.match(src, /document\.title=TR\('title'\)/);
  assert.equal(I18N.ru.title, 'Оранжерея');
  assert.equal(I18N.en.title, 'Orangery: Garden Merge');
  assert.equal(I18N.pt.title, 'Estufa: Jardim Merge');
});

test('разряды числа разделены по правилам языка', () => {
  assert.equal(PURE.I18N.ru.sep, ' ');
  assert.equal(PURE.I18N.en.sep, ',');
  assert.equal(PURE.I18N.pt.sep, '.');
  assert.ok(src.includes("/g,TR('sep'));"), 'fmt берёт разделитель из словаря');
});

test('слова, которые редактор просил не пускать в переводы', () => {
  const flat = l => JSON.stringify(PURE.I18N[l]);
  /* «erva» без «daninha» в Бразилии читается как сленг; «zerar» в играх значит «пройти до конца» */
  assert.doesNotMatch(flat('pt').replace(/erva daninha/gi, ''), /\berva\b/i);
  assert.doesNotMatch(flat('pt'), /zera/i);
  assert.doesNotMatch(flat('en'), /dig(s)? out|Press again/);
});
