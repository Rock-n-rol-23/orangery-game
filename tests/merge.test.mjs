/* Ядро слияний: группы, ход наперёд и золотое семя. Ожидания посчитаны вручную по правилам игры:
   группа из трёх и больше одинаковых растений стягивается в клетку, куда поставили фигуру;
   очки: бутон 20, цветок 60, лотос 200, уход лотосов 600, умножаются на номер шага цепочки. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

/* грядка из пяти строк по пять клеток: «.» пусто, x сорняк, r1 росток мака, y2 бутон подсолнуха,
   r3d махровый мак, w4b лунный лотос */
const G = rows => rows.join(' ').trim().split(/\s+/).map(t => {
  if (t === '.') return null;
  if (t === 'x') return {sp: 'x', st: 0};
  const c = {sp: t[0], st: +t[1]};
  if (t[2]) c.v = t[2];
  return c;
});
const sorted = a => [...a].sort((x, y) => x - y);
const norm = steps => steps.map(s => ({...s, others: sorted(s.others), weeds: sorted(s.weeds)}));
const occupied = g => g.map((t, i) => t ? i : -1).filter(i => i >= 0);

test('группа: соседи по сторонам того же вида и стадии, без диагоналей', () => {
  const g = G([
    'r1 r1 r2 . .',
    'y1 . r1 . .',
    '. . . . .',
    '. . . . .',
    '. . . . .']);
  assert.deepEqual(sorted(PURE.groupOf(g, 0)), [0, 1]);
});

test('слияние: три ростка дают бутон в клетке, куда поставили', () => {
  const g = G(['r1 r1 r1 . .', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  const steps = PURE.plan(g, [2], -1);
  assert.deepEqual(norm(steps), [{i: 2, others: [0, 1], res: {sp: 'r', st: 2}, combo: 1, weeds: [], bf: false, pts: 20}]);
  assert.deepEqual(occupied(g), [2]);
  assert.deepEqual(g[2], {sp: 'r', st: 2});
});

test('слияние: двух растений мало', () => {
  const g = G(['r1 r1 . . .', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(PURE.plan(g, [1], -1), []);
  assert.deepEqual(occupied(g), [0, 1]);
});

test('цепочка: выросший бутон сливается снова, очки шага умножаются на его номер', () => {
  const g = G(['r1 r1 r1 r2 r2', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [2], -1)), [
    {i: 2, others: [0, 1], res: {sp: 'r', st: 2}, combo: 1, weeds: [], bf: false, pts: 20},
    {i: 2, others: [3, 4], res: {sp: 'r', st: 3}, combo: 2, weeds: [], bf: false, pts: 120}]);
  assert.deepEqual(occupied(g), [2]);
});

test('редкое: четыре бутона за раз дают махровый цветок, очки в полтора раза больше', () => {
  const g = G(['r2 r2 . . .', 'r2 r2 . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [6], -1)), [
    {i: 6, others: [0, 1, 5], res: {sp: 'r', st: 3, v: 'd'}, combo: 1, weeds: [], bf: false, pts: 90}]);
});

test('редкое: три мака дают розовый лотос', () => {
  const g = G(['r3 r3 r3 . .', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [2], -1)), [
    {i: 2, others: [0, 1], res: {sp: 'w', st: 4, v: 'r'}, combo: 1, weeds: [], bf: false, pts: 200}]);
});

test('редкое: три цветка разных видов сливаются в жемчужный лотос', () => {
  const g = G(['r3 y3 b3 . .', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [2], -1)), [
    {i: 2, others: [0, 1], res: {sp: 'w', st: 4, v: 'w'}, combo: 1, weeds: [], bf: false, pts: 200}]);
});

test('редкое: четыре цветка за раз дают королевский лотос', () => {
  const g = G(['r3 y3 . . .', 'r3 r3 . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [6], -1)), [
    {i: 6, others: [0, 1, 5], res: {sp: 'w', st: 4, v: 'k'}, combo: 1, weeds: [], bf: false, pts: 300}]);
});

test('лотосы: выросший в цепочке лотос и два соседних уходят с грядки', () => {
  const g = G(['r3 r3 r3 w4y w4b', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [2], -1)), [
    {i: 2, others: [0, 1], res: {sp: 'w', st: 4, v: 'r'}, combo: 1, weeds: [], bf: false, pts: 200},
    {i: 2, others: [3, 4], res: null, combo: 2, weeds: [], bf: false, pts: 1200}]);
  assert.deepEqual(occupied(g), []);
});

test('бабочка на слившемся растении удваивает очки одного шага, на чужой клетке не действует', () => {
  const row = 'r1 r1 r1 r2 r2';
  const empty = ['. . . . .', '. . . . .', '. . . . .', '. . . . .'];
  const on = PURE.plan(G([row, ...empty]), [2], 0);
  assert.deepEqual(on.map(s => [s.bf, s.pts]), [[true, 40], [false, 120]]);
  const away = PURE.plan(G([row, ...empty]), [2], 10);
  assert.deepEqual(away.map(s => [s.bf, s.pts]), [[false, 20], [false, 120]]);
});

test('бабочка удваивает очки хода один раз, даже если её клетка сливается в цепочке дважды', () => {
  const g = G(['r1 r1 r1 r2 r2', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(PURE.plan(g, [2], 2).map(s => [s.bf, s.pts]), [[true, 40], [false, 120]]);
});

test('сорняк у точки слияния пропадает и даёт 15 очков, сорняк у другой клетки группы остаётся', () => {
  const g = G(['r1 r1 r1 . .', 'x . x . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [2], -1)), [
    {i: 2, others: [0, 1], res: {sp: 'r', st: 2}, combo: 1, weeds: [7], bf: false, pts: 35}]);
  assert.deepEqual(occupied(g), [2, 5]);
});

test('фигура из двух клеток: слияние идёт в первую, поглощённая вторая пропускается', () => {
  const g = G(['r1 r1 r1 . .', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [1, 2], -1)), [
    {i: 1, others: [0, 2], res: {sp: 'r', st: 2}, combo: 1, weeds: [], bf: false, pts: 20}]);
  assert.deepEqual(occupied(g), [1]);
});

test('фигура из двух клеток: два отдельных слияния, каждое первым шагом', () => {
  const g = G(['r1 r1 r1 y1 y1', '. . . y1 .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(norm(PURE.plan(g, [2, 3], -1)), [
    {i: 2, others: [0, 1], res: {sp: 'r', st: 2}, combo: 1, weeds: [], bf: false, pts: 20},
    {i: 3, others: [4, 8], res: {sp: 'y', st: 2}, combo: 1, weeds: [], bf: false, pts: 20}]);
});

test('слияние на случайных грядках: растений не прибавляется, шаги цепочки идут подряд, очки положительные', () => {
  let a = 20261126;
  const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const kinds = ['r1', 'y1', 'b1', 'r2', 'y2', 'r3', 'y3', 'b3', 'w4w', 'x'];
  for (let n = 0; n < 2000; n++) {
    const g = Array.from({length: 25}, () => rnd() < .6 ? G([kinds[(rnd() * kinds.length) | 0]])[0] : null);
    const i = (rnd() * 25) | 0;
    g[i] = G([kinds[(rnd() * 8) | 0]])[0];
    const before = occupied(g).length;
    const steps = PURE.plan(g, [i], -1);
    assert.ok(occupied(g).length <= before, `грядка ${n}: растений стало больше`);
    steps.forEach((s, k) => {
      assert.equal(s.combo, k + 1, `грядка ${n}: шаг ${k}`);
      assert.ok(s.pts > 0, `грядка ${n}: очки шага ${k}`);
    });
  }
});

test('золотое семя: становится растением, с которым выйдет самая большая группа', () => {
  const g = G([
    '. . r1 . .',
    '. . r1 . .',
    '. y1 . . .',
    '. . . . .',
    '. . . . .']);
  assert.deepEqual(PURE.wild(g, 12), {sp: 'r', st: 1});
  assert.equal(g[12], null);
});

test('золотое семя: при равных группах выбирает старшую стадию, у лотоса — жемчужный лотос', () => {
  const g = G(['. . . . .', '. . . . .', '. y1 . r2 .', '. . . . .', '. . . . .']);
  assert.deepEqual(PURE.wild(g, 12), {sp: 'r', st: 2});
  const h = G(['. . . . .', '. . . . .', '. r1 . w4b .', '. . . . .', '. . . . .']);
  assert.deepEqual(PURE.wild(h, 12), {sp: 'w', st: 4, v: 'w'});
});

test('золотое семя: среди сорняков и пустых клеток становится ростком мака', () => {
  const g = G(['. . . . .', '. . x . .', '. . . . .', '. . . . .', '. . . . .']);
  assert.deepEqual(PURE.wild(g, 12), {sp: 'r', st: 1});
});
