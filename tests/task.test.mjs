/* Задание дня: выбор задания по дате, медали за число ходов, подписи, перевод старой истории семени, слияние записей дня. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const TYPES = ['buds', 'flowers', 'lotus', 'combo', 'score', 'big', 'double'];

test('круг заданий: известные цели, пороги медалей по возрастанию, соседние задания разного вида', () => {
  const T = PURE.TASKS;
  assert.ok(T.length >= 5);
  assert.notEqual(T.length % 7, 0, 'длина круга не кратна неделе: задание не прирастает к дню недели');
  T.forEach((t, i) => {
    assert.ok(TYPES.includes(t.type), t.type);
    assert.ok(t.n > 0 && Number.isInteger(t.n));
    assert.ok(0 < t.gold && t.gold < t.silver, `${t.type} ${t.n}: золото ${t.gold}, серебро ${t.silver}`);
    assert.notEqual(t.type, T[(i + 1) % T.length].type, `задания ${i} и ${(i + 1) % T.length} одного вида`);
  });
});

test('задание зависит только от даты и идёт по кругу', () => {
  assert.deepEqual(PURE.taskOf('2026-12-02'), PURE.taskOf('2026-12-02'));
  const L = PURE.TASKS.length;
  assert.equal(PURE.dayNum('2026-12-03') - PURE.dayNum('2026-12-02'), 1);
  assert.equal(PURE.dayNum('2027-01-01') - PURE.dayNum('2026-12-31'), 1);
  assert.deepEqual(PURE.taskOf(PURE.dayShift('2026-12-02', L)), PURE.taskOf('2026-12-02'));
  for (let k = 0; k < 40; k++) {
    const a = PURE.taskOf(PURE.dayShift('2026-12-02', k)), b = PURE.taskOf(PURE.dayShift('2026-12-02', k + 1));
    assert.notEqual(a.type, b.type, 'завтра задание другого вида');
  }
  const t = PURE.taskOf('2026-12-02');t.n = 999;
  assert.notEqual(PURE.taskOf('2026-12-02').n, 999, 'отдаётся копия: правка не портит круг');
});

test('медаль за ходы: граница входит в медаль', () => {
  const t = {type: 'lotus', n: 2, gold: 30, silver: 42};
  assert.deepEqual([1, 29, 30, 31, 42, 43, 200].map(m => PURE.taskMedal(t, m)), [3, 3, 3, 2, 2, 1, 1]);
});

test('темп: сколько ходов осталось до лучшей ещё возможной медали', () => {
  const t = {type: 'lotus', n: 2, gold: 30, silver: 42};
  assert.deepEqual(PURE.taskPace(t, 0), {m: 3, left: 30});
  assert.deepEqual(PURE.taskPace(t, 29), {m: 3, left: 1}, 'последний ход на золото');
  assert.deepEqual(PURE.taskPace(t, 30), {m: 2, left: 12}, 'после 30 ходов золото уже не взять');
  assert.deepEqual(PURE.taskPace(t, 41), {m: 2, left: 1});
  assert.deepEqual(PURE.taskPace(t, 42), {m: 1, left: 0});
});

test('короткая подпись задания склоняется', () => {
  const L = (type, n) => PURE.taskLabel({type, n});
  assert.equal(L('lotus', 1), '1 лотос');
  assert.equal(L('lotus', 2), '2 лотоса');
  assert.equal(L('flowers', 5), '5 цветков');
  assert.equal(L('buds', 12), '12 бутонов');
  assert.equal(L('combo', 3), 'цепочка ×3');
  assert.equal(L('score', 800), '800 очков');
  assert.equal(L('score', 1000), '1 000 очков');
  assert.equal(L('big', 2), '2 слияния по четыре');
  assert.equal(L('double', 3), '3 двойных хода');
  PURE.TASKS.forEach(t => assert.ok(PURE.taskLabel(t).length <= 22, PURE.taskLabel(t)));
});

test('«поделиться» заданием', () => {
  assert.equal(PURE.shareText({daily: true, date: '2 декабря', label: '2 лотоса', moves: 38, medal: 2}),
    'Оранжерея, задание дня 2 декабря: 2 лотоса за 38 ходов, серебро.');
  assert.equal(PURE.shareText({daily: true, date: '3 декабря', label: 'цепочка ×3', moves: 21, medal: 3}),
    'Оранжерея, задание дня 3 декабря: цепочка ×3 за 21 ход, золото.');
});

test('история: медаль дня, старый счёт семени переводится по порогам 300, 600, 1 000', () => {
  assert.deepEqual([0, 3, 299, 300, 599, 600, 999, 1000, 5000].map(PURE.legacyMedal), [0, 0, 0, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual(PURE.histNorm([['2026-11-29', 120], ['2026-11-30', 640], ['2026-12-01', 1500], ['2026-12-02', 2]]),
    [['2026-11-29', 0], ['2026-11-30', 2], ['2026-12-01', 3], ['2026-12-02', 2]]);
  assert.deepEqual(PURE.histAdd([['2026-12-02', 1]], '2026-12-02', 3), [['2026-12-02', 3]], 'лучшая медаль дня остаётся');
  assert.deepEqual(PURE.histAdd([['2026-12-02', 3]], '2026-12-02', 1), [['2026-12-02', 3]], 'худшая попытка не затирает');
  /* старая сборка на другом устройстве записала счёт, новая — медаль: сравниваются медали */
  assert.deepEqual(PURE.histNorm([['2026-12-02', 1], ['2026-12-02', 640]]), [['2026-12-02', 2]]);
});

const base = o => Object.assign({v: 1, ts: 1, best: 0, herb: {c: {}, n: []}, daily: null, streak: null, run: null, mode: 'free', tut: false, seen: null, hist: []}, o);

test('запись дня: отметка v:2 сохраняется, у старой записи её нет', () => {
  const d = {date: '2026-12-02', done: false, run: null, result: null, v: 2};
  assert.equal(PURE.mergeSaves(base({daily: d}), null).daily.v, 2);
  const old = PURE.mergeSaves(base({daily: {date: '2026-12-02', done: true, run: null, result: {score: 640}}}), null).daily;
  assert.equal('v' in old, false);
});

test('слияние записей одного дня: запись задания побеждает запись семени', () => {
  const task = {date: '2026-12-02', done: false, run: null, result: null, v: 2};
  const seed = {date: '2026-12-02', done: true, run: null, result: {score: 640, lotus: 0, moves: 30, combo: 1}};
  assert.equal(PURE.mergeSaves(base({daily: task}), base({daily: seed, ts: 9})).daily.v, 2);
  assert.equal(PURE.mergeSaves(base({daily: seed, ts: 9}), base({daily: task})).daily.v, 2);
  /* обе записи задания: выполненная побеждает, как раньше */
  const done = {...task, done: true, result: {moves: 38, medal: 2, score: 400, lotus: 2, combo: 2}};
  assert.equal(PURE.mergeSaves(base({daily: task, ts: 9}), base({daily: done})).daily.done, true);
  /* разные даты: побеждает более новая, отметка не важна */
  assert.equal(PURE.mergeSaves(base({daily: task}), base({daily: {...seed, date: '2026-12-03'}})).daily.date, '2026-12-03');
});

test('неделя: медаль дня или null', () => {
  const w = PURE.week([['2026-11-29', 2], ['2026-12-01', 0]], '2026-12-01');
  assert.deepEqual(w.map(d => d.medal), [null, null, null, null, 2, null, 0]);
});

test('«до N ходов»: после «до» родительный падеж', () => {
  assert.deepEqual([1, 2, 5, 11, 14, 21, 22, 101, 111].map(PURE.movesUpTo),
    ['1 хода', '2 ходов', '5 ходов', '11 ходов', '14 ходов', '21 хода', '22 ходов', '101 хода', '111 ходов']);
});

test('лучшая попытка дня: меньше ходов побеждает, равная и худшая не затирают', () => {
  const a = {moves: 16, medal: 2}, b = {moves: 9, medal: 3}, c = {moves: 16, medal: 2, score: 999};
  assert.equal(PURE.taskKeep(null, a), a, 'первая попытка засчитывается');
  assert.equal(PURE.taskKeep(a, b), b);
  assert.equal(PURE.taskKeep(b, a), b, 'худшая не затирает');
  assert.equal(PURE.taskKeep(a, c), a, 'равная не затирает');
});

test('слияние: оба устройства выполнили задание — остаётся попытка с меньшим числом ходов, а не последняя', () => {
  const gold = {date: '2026-12-02', done: true, run: null, result: {moves: 9, medal: 3, score: 300, lotus: 0, combo: 1}, v: 2};
  const bronze = {date: '2026-12-02', done: true, run: null, result: {moves: 20, medal: 1, score: 310, lotus: 0, combo: 1}, v: 2};
  assert.equal(PURE.mergeSaves(base({daily: gold, ts: 5}), base({daily: bronze, ts: 9})).daily.result.moves, 9);
  assert.equal(PURE.mergeSaves(base({daily: bronze, ts: 9}), base({daily: gold, ts: 5})).daily.result.moves, 9);
});

test('карточка: рецепт есть у каждого задания круга, подпись в одну строку', () => {
  for (const t of PURE.TASKS) {
    const r = PURE.taskRecipe(t);
    assert.ok(r, t.type);
    assert.ok(r.n >= 3 && r.n <= 4, 'слева три или четыре растения');
    assert.ok(r.out === 'pts' || r.out === r.st + 1, 'справа следующая ступень или очки');
    assert.ok(r.cap.length <= 36, 'подпись в одну строку: ' + r.cap);
  }
  assert.deepEqual(PURE.taskRecipe({type: 'buds', n: 6}), {n: 3, st: 1, out: 2, cap: 'три одинаковых ростка — один бутон'});
  assert.equal(PURE.taskRecipe({type: 'big', n: 1}).n, 4);
  assert.equal(PURE.taskRecipe({type: 'score', n: 300}).out, 'pts');
  assert.equal(PURE.taskRecipe({type: 'double', n: 1}), null, 'незнакомая цель остаётся без картинки, карточка не падает');
});

test('карточка: три медали по возрастанию, бронза за само выполнение', () => {
  const m = PURE.taskMedals({type: 'buds', n: 6, gold: 15, silver: 20});
  assert.deepEqual(m, [{m: 1, cap: 'за выполнение'}, {m: 2, cap: 'до 20 ходов'}, {m: 3, cap: 'до 15 ходов'}]);
  assert.equal(PURE.taskMedals({gold: 11, silver: 21})[1].cap, 'до 21 хода');
});

test('карточка: неделя показывается, только когда в ней есть сыгранный день или идёт серия', () => {
  const empty = PURE.week([], '2026-12-07');
  assert.equal(PURE.weekShown(empty, 0), false, 'новичку семь пустых кружков не показываем');
  assert.equal(PURE.weekShown(empty, 2), true, 'серия держится на прощённом дне');
  assert.equal(PURE.weekShown(PURE.week([['2026-12-05', 2]], '2026-12-07'), 0), true);
  assert.equal(PURE.weekShown(PURE.week([['2026-12-05', 0]], '2026-12-07'), 0), true, 'сыгранный без медали день тоже история');
  assert.equal(PURE.weekShown(PURE.week([['2026-11-20', 3]], '2026-12-07'), 0), false, 'медаль старше недели в полосу не попадает');
});

test('лейка за задание: приходит в свободную игру, когда есть место; иначе ждёт', () => {
  const ok = {pending: 1, mode: 'free', tut: false, over: false, cans: 1};
  assert.equal(PURE.taskGiftCount(ok), 1);
  assert.equal(PURE.taskGiftCount({...ok, cans: 2}), 1);
  assert.equal(PURE.taskGiftCount({...ok, cans: 3}), 0, 'лейки полны: подарок ждёт следующего забега');
  assert.equal(PURE.taskGiftCount({...ok, pending: 0}), 0);
  assert.equal(PURE.taskGiftCount({...ok, pending: null}), 0);
  assert.equal(PURE.taskGiftCount({...ok, mode: 'daily'}), 0, 'в самом задании подарок не выдаётся: раздача у всех одна');
  assert.equal(PURE.taskGiftCount({...ok, tut: true}), 0);
  assert.equal(PURE.taskGiftCount({...ok, over: true}), 0, 'в оконченный забег лейку класть некуда');
});

test('лейка за задание: лейки за два дня не сливаются в одну', () => {
  assert.equal(PURE.taskGiftAdd(null), 1);
  assert.equal(PURE.taskGiftAdd('1'), 2, 'вчерашняя ждала места, сегодняшняя встаёт рядом');
  assert.equal(PURE.taskGiftAdd('3'), 3, 'больше трёх не копится, как и самих леек');
  const s = {pending: 2, mode: 'free', tut: false, over: false, cans: 2};
  assert.equal(PURE.taskGiftCount(s), 1, 'выдаётся сколько помещается, остальное ждёт');
  assert.equal(PURE.taskGiftCount({...s, cans: 1}), 2);
});

test('плашка у счёта: темп («ещё N ходов») и итог попытки («за N ходов») записаны по-разному', () => {
  const t = {type: 'buds', n: 6, gold: 15, silver: 20};
  assert.equal(PURE.paceText(t, 6), 'золото: ещё 9 ходов');
  assert.equal(PURE.paceText(t, 14), 'золото: ещё 1 ход');
  assert.equal(PURE.paceText(t, 15), 'серебро: ещё 5 ходов');
  assert.equal(PURE.paceText(t, 18), 'серебро: ещё 2 хода');
  assert.equal(PURE.paceText(t, 20), 'ходов: 20');
  assert.equal(PURE.tryText(true, 3, 12), 'золото за 12 ходов');
  assert.equal(PURE.tryText(true, 1, 21), 'бронза за 21 ход');
  assert.equal(PURE.tryText(false, 0, 31), 'ходов: 31');
  for (let m = 0; m < 20; m++) assert.notEqual(PURE.paceText(t, m), PURE.tryText(true, PURE.taskMedal(t, m), 20 - m), 'остаток и итог не путаются: ' + m);
});
