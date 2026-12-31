/* Проверка десктопной раскладки «Оранжереи» по сетке из docs/superpowers/specs/2026-11-22-desktop-sign-layout-design.md.
   Запуск в открытой игре (окно заметно шире, чем выше, и шире 900 px либо не выше 500 px), из консоли разработчика:
     eval(await fetch('/tools/desk-check.js').then(r => r.text())); deskCheck()
   Возвращает {ok, fails, m}: ok — всё сошлось, fails — что не сошлось, m — замеры в единицах поля. В игру не входит. */
window.deskCheck = function () {
  const fails = [], m = {}, T = 0.75;
  const game = document.getElementById('game'), C = game.getScreenCTM();
  const U = el => { if (!el) return null; const r = el.getBoundingClientRect(); return {x: (r.left - C.e) / C.a, y: (r.top - C.f) / C.d, w: r.width / C.a, h: r.height / C.d, px: r}; };
  const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
  const near = (a, b, what, t = T) => { if (!(Math.abs(a - b) <= t)) fails.push(`${what}: ${a.toFixed(1)} вместо ${b.toFixed(1)}`); };
  const hit = (a, b) => a && b && a.x < b.x + b.w - T && b.x < a.x + a.w - T && a.y < b.y + b.h - T && b.y < a.y + a.h - T;
  if (!document.getElementById('stage').classList.contains('desktop')) return {ok: false, fails: ['десктопная раскладка не включена'], m};

  const L = m.left = U(q('#desk-left')), B = m.board = U(q('#board rect')), R = m.right = U(q('#desk-right'));
  if (!L || !R) return {ok: false, fails: ['нет панелей #desk-left / #desk-right'], m};
  near(L.y, B.y, 'верх левой панели = верх грядки'); near(R.y, B.y, 'верх правой панели = верх грядки');
  near(L.y + L.h, B.y + B.h, 'низ левой панели = низ грядки'); near(R.y + R.h, B.y + B.h, 'низ правой панели = низ грядки');
  near(L.w, 184, 'ширина левой панели'); near(R.w, 184, 'ширина правой панели');
  near(B.x - (L.x + L.w), 24, 'зазор слева от грядки'); near(R.x - (B.x + B.w), 24, 'зазор справа от грядки');
  const ml = L.px.left, mr = innerWidth - L.px.left - (R.px.right - L.px.left);
  m.margins = [ml, innerWidth - R.px.right];
  if (Math.abs(ml - (innerWidth - R.px.right)) > 1.5) fails.push(`поля по краям не равны: ${ml.toFixed(1)} и ${(innerWidth - R.px.right).toFixed(1)} px`);

  /* шапка: «семя дня» во всю левую колонку; правила, гербарий и шестерёнка у правого края правой, одна высота и одна линия */
  const seed = m.seed = U(q('#seed-c .ring')), help = m.help = U(q('#help .ring')), herb = m.herb = U(q('#herb .ring')), gear = m.gear = U(q('#gear .ring'));
  if (!help) return {ok: false, fails: ['в шапке нет кнопки правил #help'], m};
  for (const [n, e] of [['семя дня', seed], ['правила', help], ['гербарий', herb], ['настройки', gear]]) { near(e.h, 36, `высота: ${n}`); near(e.y, 204, `верх: ${n}`); }
  near(seed.x, L.x, '«семя дня» по левому краю колонки'); near(seed.x + seed.w, L.x + L.w, '«семя дня» по правому краю колонки');
  near(gear.x + gear.w, R.x + R.w, 'настройки по правому краю правой колонки');
  near(gear.x - (herb.x + herb.w), 8, 'зазор гербарий → настройки');
  near(herb.x - (help.x + help.w), 8, 'зазор правила → гербарий');
  if (q('#theme-picker') || q('#snd')) fails.push('в шапке остались кружки времени суток или звук');

  /* левая панель: в нижнем ряду плашки отмены, «закончить» и «выйти» (вне обучения) */
  const pills = m.pills = qa('#label .btn > .ring').map(U).filter(e => Math.abs(e.h - 36) <= T);
  if (!game.classList.contains('tut-active')) {
    if (!pills.length) fails.push('в нижнем ряду левой панели нет плашки отмены');
    pills.forEach((e, i) => near(e.y + e.h, L.y + L.h - 16, `низ плашки ${i + 1} = низ панели − 16`));
    if (pills.length) { near(pills[0].x, L.x + 16, 'отмена от левого края панели'); near(pills[pills.length - 1].x + pills[pills.length - 1].w, L.x + L.w - 16, 'нижний ряд до правого края панели'); }
    if (pills.length === 2) near(pills[1].x - (pills[0].x + pills[0].w), 8, 'зазор между плашками нижнего ряда');
  }
  const goals = qa('#goals .ring').map(U);
  if (goals.length === 3) goals.forEach((g, i) => { near(g.h, 28, `высота цели ${i + 1}`); near(g.x, L.x + 16, `цель ${i + 1} от края`); near(g.w, 152, `ширина цели ${i + 1}`); if (i) near(g.y - (goals[i - 1].y + goals[i - 1].h), 8, `шаг между целями ${i}`); });
  const score = m.score = U(q('#score'));
  if (score.x < L.x || score.x + score.w > L.x + L.w || score.y < L.y) fails.push('счёт не внутри левой панели');
  near(score.x + score.w / 2, L.x + L.w / 2, 'счёт по центру левой панели', 2);

  /* правая панель: лейка и три ячейки до низа */
  /* инструменты: лейка и лопатка по 72 с зазором 8; включённый инструмент (или лейка в обучении) занимает все 152 */
  const tool = m.can = U(q('#can .ring')) || U(q('#shovel .ring')) || (fails.push('нет инструментов в правой панели'), {x: R.x + 16, y: R.y + 16, w: 152, h: 36});
  const can = tool, sh = m.shovel = q('#can .ring') ? U(q('#shovel .ring')) : null;
  near(can.h, 36, 'высота плашки инструмента'); near(can.y, R.y + 16, 'инструменты от верха панели'); near(can.x, R.x + 16, 'инструменты от края');
  if (sh) {
    near(can.w, 72, 'ширина лейки'); near(sh.w, 72, 'ширина лопатки'); near(sh.h, 36, 'высота лопатки'); near(sh.y, can.y, 'лопатка на линии лейки');
    near(sh.x - (can.x + can.w), 8, 'зазор лейка → лопатка'); near(sh.x + sh.w, R.x + R.w - 16, 'лопатка до края панели − 16');
    for (const id of ['can', 'shovel']) { const plate = U(q('#' + id + ' .ring')); qa('#' + id + ' path, #' + id + ' text').forEach(e => { const b = U(e); if (b && b.w && (b.x < plate.x - .5 || b.x + b.w > plate.x + plate.w + .5)) fails.push(`рисунок выходит за плашку «${id}»`); }); }
  } else near(can.w, 152, 'ширина включённого инструмента');
  if (document.querySelector('#digg rect') && !/выкопать/.test(qa('#shovel text').map(t => t.textContent).join(' '))) fails.push('в режиме лопатки вопрос не у лопатки');
  const slots = m.slots = qa('#tray > rect:not(.made)').map(U).filter(s => s.w > 100);
  if (slots.length !== 3) fails.push(`ячеек лотка ${slots.length} вместо 3`);
  else {
    slots.forEach((s, i) => { near(s.x, R.x + 16, `ячейка ${i + 1} от края`); near(s.w, 152, `ширина ячейки ${i + 1}`); near(s.h, slots[0].h, `высота ячейки ${i + 1}`); });
    near(slots[0].y - (can.y + can.h), 12, 'зазор лейка → ячейки');
    near(slots[1].y - (slots[0].y + slots[0].h), 8, 'шаг ячеек 1→2'); near(slots[2].y - (slots[1].y + slots[1].h), 8, 'шаг ячеек 2→3');
    near(slots[2].y + slots[2].h, R.y + R.h - 16, 'последняя ячейка до низа панели − 16');
    qa('#tray .piece').forEach((p, i) => {
      const k = +p.dataset.slot, s = slots[k], fig = U(p.querySelector(':scope > g'));
      if (!fig) return;
      const pad = Math.min(fig.x - s.x, s.x + s.w - fig.x - fig.w, fig.y - s.y, s.y + s.h - fig.y - fig.h);
      if (pad < 6 - T) fails.push(`фигура в ячейке ${k + 1}: отступ ${pad.toFixed(1)} меньше 6`);
    });
  }

  /* вывеска: по центру над грядкой, ничего не задевает, в окне */
  const sign = m.sign = U(q('#desk-sign'));
  if (!sign) fails.push('нет вывески #desk-sign');
  else {
    near(sign.x + sign.w / 2, B.x + B.w / 2, 'вывеска по центру над грядкой', 1.5);
    if (sign.y + sign.h > B.y - 8) fails.push(`вывеска ближе 8 единиц к грядке: низ ${(sign.y + sign.h).toFixed(1)}, грядка ${B.y.toFixed(1)}`);
    for (const [n, e] of [['семя дня', seed], ['гербарий', herb]]) if (hit(sign, e)) fails.push(`вывеска задевает «${n}»`);
  }

  /* одинаковая обводка у всех элементов шапки (на экране, с учётом масштаба) */
  const sw = sel => { const el = q(sel); if (!el) return 0; const k = el.getScreenCTM().a / C.a; return parseFloat(getComputedStyle(el).strokeWidth) * k; };
  const strokes = m.strokes = {seed: sw('#seed-c .ring'), herb: sw('#herb .ring'), gear: sw('#gear .ring')};
  if (!q('#seed-c .ring').style.strokeWidth.startsWith('2')) for (const [n, v] of Object.entries(strokes)) near(v, strokes.seed, `обводка шапки: ${n}`, 0.1);

  const fs = el => parseFloat(getComputedStyle(el).fontSize) * (el.getScreenCTM().a / C.a);
  near(fs(q('#best')), 13, 'размер шрифта рекорда', 0.2);

  /* текст не вылезает из своих плашек */
  const inside = (t, box, what) => { const a = U(t), b = U(box); if (a && b && (a.x < b.x + 4 - T || a.x + a.w > b.x + b.w - 4 + T)) fails.push(`текст вылезает: ${what}`); };
  inside(q('#seed-c text'), q('#seed-c .ring'), 'семя дня');
  qa('#label .btn').forEach(g => { const t = g.querySelector('text'), r = g.querySelector('.ring'); if (t && r && U(r).h > 30) inside(t, r, 'нижний ряд: ' + t.textContent); });
  qa('#goals [data-goal]').forEach((g, i) => inside(g.querySelector('text'), g.querySelector('.ring'), `цель ${i + 1}`));
  const sc = U(q('#score')); if (sc.w > L.w - 32 + T) fails.push(`счёт шире панели: ${sc.w.toFixed(0)}`);
  if (q('#score').textContent.length <= 7) near(fs(q('#score')), 39.6, 'размер цифр счёта', 0.3);

  /* первые строки колонок на одной линии: верх подписи «очки» = верх лейки */
  const lab = U(q('#score-group text')), labTop = lab.y + lab.h * 0.22;
  near(labTop, can.y, 'верх «очки» = верх лейки', 2.5);

  /* обучение: подсказка низом на линии шапки, лейка на месте, ссылка «пропустить» в левой панели */
  if (document.getElementById('game').classList.contains('tut-active')) {
    const bub = m.bubble = U(q('#tutg > g > rect'));
    if (bub) near(bub.y + bub.h, 240, 'низ подсказки обучения = низ шапки', 1);
    if (!q('#can')) fails.push('в обучении нет лейки: дыра в правой панели');
    const sk = U(q('#skip')); if (!sk || sk.x < L.x || sk.x + sk.w > L.x + L.w) fails.push('«пропустить обучение» не в левой панели');
  }
  /* выбор замены: подсказка у лейки, а не в другой колонке */
  if (q('#can .ring') && q('#tray .made')) { const hint = qa('#can text').map(t => t.textContent).join(' '); if (!/заменить/.test(hint)) fails.push('при выборе замены подсказка не у лейки'); }

  /* всё в пределах окна */
  for (const [n, e] of [['левая панель', L], ['правая панель', R], ['семя дня', seed], ['настройки', gear], ['вывеска', sign]]) {
    if (!e) continue; const r = e.px;
    if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) fails.push(`${n} выходит за окно`);
  }
  return {ok: !fails.length, fails, m};
};
