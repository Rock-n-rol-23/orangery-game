import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const rec = o => Object.assign({v: 1, ts: 1, best: 0, herb: {c: {}, n: []}, daily: null, streak: null, run: null, mode: 'free', tut: true, seen: null, hist: []}, o);

test('подсказки: список известных', () => {
  assert.deepEqual(PURE.HINTS, ['goals', 'herb', 'shovel', 'daily']);
});

test('подсказки: нормализация — только известные, без повторов, в порядке списка', () => {
  assert.deepEqual(PURE.hintNorm(['zz', 'herb', 'herb', 'goals']), ['goals', 'herb']);
  assert.deepEqual(PURE.hintNorm(null), []);
  assert.deepEqual(PURE.hintNorm('herb'), []);
  assert.deepEqual(PURE.hintNorm({0: 'herb', length: 1}), []);
  assert.deepEqual(PURE.hintNorm([1, null, {}, ['herb'], 'toString', 'daily']), ['daily']);
});

test('подсказки: запись без поля получает пустой список', () => {
  assert.deepEqual(PURE.mergeSaves(rec({}), null).hints, []);
  assert.deepEqual(PURE.mergeSaves(rec({hints: ['shovel', 'мусор', 'shovel']}), null).hints, ['shovel']);
});

test('подсказки: слияние объединяет и не зависит от порядка', () => {
  const a = rec({hints: ['herb']}), b = rec({hints: ['daily'], ts: 5});
  assert.deepEqual(PURE.mergeSaves(a, b).hints, ['herb', 'daily']);
  assert.deepEqual(PURE.mergeSaves(b, a).hints, ['herb', 'daily']);
  assert.deepEqual(PURE.mergeSaves(a, rec({})).hints, ['herb']);
});

test('подсказки: мусор в поле не роняет слияние', () => {
  for (const bad of [7, 'x', {}, [[]], [null, undefined], {length: 3}]) {
    const r = PURE.mergeSaves(rec({hints: ['goals']}), rec({hints: bad}));
    assert.deepEqual(r.hints, ['goals']);
  }
});

test('подсказки: когда пора показывать', () => {
  const s = {seen: ['goals'], learning: false, mode: 'free'};
  assert.equal(PURE.hintDue('herb', s), true);
  assert.equal(PURE.hintDue('goals', s), false, 'уже показана');
  assert.equal(PURE.hintDue('zz', s), false, 'неизвестная');
  assert.equal(PURE.hintDue('toString', s), false, 'имя из прототипа');
  assert.equal(PURE.hintDue('herb', {...s, learning: true}), false, 'идёт обучение');
  assert.equal(PURE.hintDue('herb', {...s, mode: 'daily'}), false, 'задание дня');
  assert.equal(PURE.hintDue('herb', {seen: null, learning: false, mode: 'free'}), true, 'записи ещё нет');
  assert.equal(PURE.hintDue('herb', null), false);
});
