/* Пакет до запуска: склонение, строки карточки конца забега, история задания дня (бывшего семени), напоминание, отсчёт. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

test('склонение очков', () => {
  const w = PURE.ptsWord;
  assert.deepEqual([1, 21, 101, 1001].map(w), ['очко', 'очко', 'очко', 'очко']);
  assert.deepEqual([2, 3, 4, 22, 23, 104].map(w), ['очка', 'очка', 'очка', 'очка', 'очка', 'очка']);
  assert.deepEqual([0, 5, 11, 12, 13, 14, 20, 111, 1240].map(w), Array(9).fill('очков'));
});

test('«поделиться»: число склоняется, даже когда записано с пробелом', () => {
  assert.equal(PURE.shareText({daily: false, score: '23', lotus: 0}), 'Мой сад в «Оранжерее»: 23 очка.');
  assert.equal(PURE.shareText({daily: false, score: '1', lotus: 0}), 'Мой сад в «Оранжерее»: 1 очко.');
  assert.equal(PURE.shareText({daily: false, score: '1 240', lotus: 0}), 'Мой сад в «Оранжерее»: 1 240 очков.');
});

test('медали: три названия, мусор в старой истории — ноль', () => {
  assert.deepEqual(PURE.MEDAL_NAMES, ['бронза', 'серебро', 'золото']);
  assert.equal(PURE.legacyMedal('мусор'), 0);
});

test('строка рекорда', () => {
  assert.deepEqual(PURE.recLine(250, 240), {kind: 'new', prev: 240});
  assert.deepEqual(PURE.recLine(23, 0), {kind: 'new', prev: 0});
  assert.deepEqual(PURE.recLine(0, 0), {kind: 'none'});
  assert.deepEqual(PURE.recLine(240, 240), {kind: 'tie', prev: 240});
  assert.deepEqual(PURE.recLine(203, 240), {kind: 'near', gap: 37, prev: 240});
  assert.deepEqual(PURE.recLine(180, 240), {kind: 'near', gap: 60, prev: 240}, 'ровно четверть ещё близко');
  assert.deepEqual(PURE.recLine(179, 240), {kind: 'plain', prev: 240});
});

test('строка «что дальше»: близкая ступень важнее гербария', () => {
  const S = PURE.STAGES;
  /* третья ступень длится от S[2] до S[3]; треть её длины до порога — близко */
  const span = S[3] - S[2], near = S[3] - Math.floor(span / 3);
  assert.deepEqual(PURE.nextLine(near, 'r3d'), {kind: 'stage', n: 4, gap: S[3] - near});
  assert.deepEqual(PURE.nextLine(near - 1, 'r3d'), {kind: 'herb', key: 'r3d'});
  assert.equal(PURE.nextLine(near - 1, null), null);
  assert.deepEqual(PURE.nextLine(S[S.length - 1] + 500, 'w4k'), {kind: 'herb', key: 'w4k'}, 'на последней ступени порога нет');
  assert.equal(PURE.nextLine(S[S.length - 1] + 500, null), null);
  assert.deepEqual(PURE.nextLine(S[1] - 1, null), {kind: 'stage', n: 2, gap: 1});
});

test('история задания: по дате, большая медаль, не больше 14 дней, мусор отброшен', () => {
  const h = PURE.histAdd([['2026-11-30', 2], ['2026-11-29', 1]], '2026-12-01', 3);
  assert.deepEqual(h, [['2026-11-29', 1], ['2026-11-30', 2], ['2026-12-01', 3]]);
  assert.deepEqual(PURE.histAdd(h, '2026-11-30', 1), h, 'меньшая медаль той же даты не затирает');
  assert.deepEqual(PURE.histAdd(h, '2026-11-30', 3)[1], ['2026-11-30', 3]);
  assert.deepEqual(PURE.histAdd('мусор', '2026-12-01', 2), [['2026-12-01', 2]]);
  assert.deepEqual(PURE.histAdd([['toString', 5], ['2026-13-99x', 1], 7, null, ['2026-12-01']], '2026-12-02', 3), [['2026-12-01', 0], ['2026-12-02', 3]]);
  assert.deepEqual(PURE.histAdd([['2026-19-99', 9], ['2026-02-30', 9], ['0000-00-00', 9]], '2026-12-02', 3), [['2026-12-02', 3]], 'даты, которых нет в календаре, отброшены');
  let long = [];
  for (let i = 1; i <= 20; i++) long = PURE.histAdd(long, '2026-11-' + String(i).padStart(2, '0'), i % 4);
  assert.equal(long.length, 14);
  assert.deepEqual(long[0], ['2026-11-07', 3]);
});

test('история задания сливается с облаком', () => {
  const base = o => Object.assign({v: 1, ts: 1, best: 0, herb: {c: {}, n: []}, daily: null, streak: null, run: null, mode: 'free', tut: false, seen: null, hist: []}, o);
  const m = PURE.mergeSaves(base({hist: [['2026-11-30', 1]]}), base({hist: [['2026-11-30', 2], ['2026-12-01', 0]]}));
  assert.deepEqual(m.hist, [['2026-11-30', 2], ['2026-12-01', 0]]);
  assert.deepEqual(PURE.mergeSaves(base({}), {v: 1, hist: {toString: 1}}).hist, []);
  /* запись старой сборки без истории читается как пустая история */
  const old = base({}); delete old.hist;
  assert.deepEqual(PURE.mergeSaves(old, null).hist, []);
});

test('неделя: семь дней до сегодняшнего, через границу месяца и года', () => {
  const w = PURE.week([['2026-11-29', 100], ['2026-12-01', 0]], '2026-12-01');
  assert.deepEqual(w.map(d => d.date), ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
  assert.deepEqual(w.map(d => d.medal), [null, null, null, null, 0, null, 0], 'старый счёт 100 — сыгранный день без медали');
  assert.equal(w[6].dow, 2, '1 декабря 2026 — вторник');
  assert.deepEqual(PURE.week([], '2027-01-02').map(d => d.date)[0], '2026-12-27');
  assert.equal(PURE.dayShift('2026-03-01', -1), '2026-02-28');
});

test('напоминание о семени дня', () => {
  const ok = {tut: true, played: true, done: false, shown: false, inDaily: false, hasRun: false};
  assert.equal(PURE.nudge(ok), 'card');
  assert.equal(PURE.nudge({...ok, hasRun: true}), 'toast', 'недоигранный забег не перебивается');
  for (const k of ['done', 'shown', 'inDaily']) assert.equal(PURE.nudge({...ok, [k]: true}), null, k);
  for (const k of ['tut', 'played']) assert.equal(PURE.nudge({...ok, [k]: false}), null, k);
});

test('отсчёт до нового семени', () => {
  assert.equal(PURE.leftText(15, 0), '9 ч');
  assert.equal(PURE.leftText(0, 0), '24 ч');
  assert.equal(PURE.leftText(22, 40), '1 ч');
  assert.equal(PURE.leftText(23, 1), '59 мин');
  assert.equal(PURE.leftText(23, 59), '1 мин');
});

test('ссылка на ярлык: площадка разрешает, ярлыка нет, после отказа прошла неделя', () => {
  const ok = {can: true, tut: false, done: false, days: null};
  assert.equal(PURE.shortcutOffer(ok), true);
  for (const o of [{can: false}, {tut: true}, {done: true}, {days: 0}, {days: PURE.SC_WAIT - 1}]) assert.equal(PURE.shortcutOffer({...ok, ...o}), false, JSON.stringify(o));
  assert.equal(PURE.shortcutOffer({...ok, days: PURE.SC_WAIT}), true);
});
