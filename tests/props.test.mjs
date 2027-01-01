import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const {mergeSaves, digsNeeded, rescue, adTool, adOpen, SHOVEL_MAX} = PURE;

/* ---------- генератор случайных чисел с зерном ---------- */
function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const mk = seed => {
  const f = mulberry32(seed);
  const ri = n => Math.floor(f() * n);
  return {f, ri, pick: a => a[ri(a.length)], chance: p => f() < p};
};

/* ---------- генерация поля и лотка ---------- */
const FULL = (1 << 25) - 1;
const SHAPES = [[[0, 0]], [[0, 0], [1, 0]], [[0, 0], [1, 0], [0, 1]]];
const SP = ['r', 'y', 'b'];

function genCell(R) {
  const k = R.f();
  if (k < 0.12) return {sp: 'x', st: 0};
  if (k < 0.22) return {sp: 'w', st: 4, v: R.pick(['w', 'r', 'y', 'b', 'k'])};
  return {sp: R.pick(SP), st: 1 + R.ri(3)};
}
function genGrid(R, lo, hi) {
  const fill = lo + R.f() * (hi - lo);
  const g = [];
  for (let i = 0; i < 25; i++) g.push(R.f() < fill ? genCell(R) : null);
  return g;
}
function genPiece(R, weights) {
  let k = R.f(), s = 0;
  while (s < 2 && k >= weights[s]) { k -= weights[s]; s++; }
  let cells = SHAPES[s].map(q => [q[0], q[1]]);
  let w = Math.max(...cells.map(q => q[0])) + 1, h = Math.max(...cells.map(q => q[1])) + 1;
  for (let r = R.ri(4); r > 0; r--) {
    cells = cells.map(q => [h - 1 - q[1], q[0]]);
    [w, h] = [h, w];
  }
  return {cells: cells.map(q => [q[0], q[1], R.pick(SP), 1 + R.ri(3)]), w, h};
}
function genTray(R, weights, pNull) {
  const t = [];
  for (let i = 0; i < 3; i++) t.push(R.f() < pNull ? null : genPiece(R, weights));
  return t;
}

/* ---------- независимый оракул ---------- */
const rot = cells => {
  const h = Math.max(...cells.map(q => q[1])) + 1;
  return cells.map(q => [h - 1 - q[1], q[0]]);
};
/* все размещения фигуры (все повороты, все места) в виде масок занятых клеток */
function placements(piece) {
  const out = new Set();
  let cells = piece.cells.map(q => [q[0], q[1]]);
  for (let o = 0; o < 4; o++) {
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      let m = 0, ok = true;
      for (const [x, y] of cells) {
        const cc = c + x, rr = r + y;
        if (cc < 0 || cc > 4 || rr < 0 || rr > 4) { ok = false; break; }
        m |= 1 << (rr * 5 + cc);
      }
      if (ok) out.add(m);
    }
    cells = rot(cells);
  }
  return [...out];
}
const trayMasks = tray => tray.filter(Boolean).flatMap(placements);
const occOf = grid => grid.reduce((m, c, i) => c ? m | 1 << i : m, 0);
const popcount = m => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
const fitsNow = (masks, occ) => masks.some(m => (m & occ) === 0);
/* выкапываем реальные клетки: не больше k штук, потом смотрим, встала ли фигура */
function digSave(masks, occ, k, from = 0) {
  if (fitsNow(masks, occ)) return true;
  if (k === 0) return false;
  for (let b = from; b < 25; b++) if (occ & 1 << b && digSave(masks, occ & ~(1 << b), k - 1, b + 1)) return true;
  return false;
}
/* спасён: выкопать до shovels клеток и фигура встала, либо (после выкапывания) есть пустая клетка и лейка в руках */
function saved(masks, occ, cans, shovels) {
  return digSave(masks, occ, shovels) || (cans > 0 && (occ !== FULL || shovels > 0));
}
function minOcc(tray, grid) {
  let best = Infinity;
  const occ = occOf(grid);
  for (const m of trayMasks(tray)) best = Math.min(best, popcount(m & occ));
  return best;
}

/* стеснённые позиции: плотная грядка, фигуры в основном из 2-3 клеток */
function genStuck(R) {
  for (let a = 0; a < 200; a++) {
    const grid = genGrid(R, 0.6, 1.0);
    const tray = genTray(R, [0.1, 0.4, 0.5], 0.06);
    const masks = trayMasks(tray);
    if (!fitsNow(masks, occOf(grid))) return {grid, tray, masks, occ: occOf(grid)};
  }
  return null;
}
function collect(R, n, gen, cap = 40000) {
  const out = [];
  for (let i = 0; i < cap && out.length < n; i++) {
    const x = gen(R);
    if (x) out.push(x);
  }
  assert.equal(out.length, n, 'не набралось нужное число случаев');
  return out;
}

/* ---------- 1. digsNeeded ---------- */
test('digsNeeded: равна полному перебору', () => {
  const SEED = 101, R = mk(SEED);
  for (let i = 0; i < 600; i++) {
    const grid = genGrid(R, 0, 1);
    const tray = genTray(R, [0.3, 0.35, 0.35], i % 10 === 0 ? 0.6 : 0.1);
    const want = minOcc(tray, grid), got = digsNeeded(grid, tray);
    assert.equal(got, want, `seed=${SEED} case=${i}`);
  }
});

test('digsNeeded: пустой лоток даёт бесконечность', () => {
  const R = mk(102);
  for (let i = 0; i < 500; i++) {
    assert.equal(digsNeeded(genGrid(R, 0, 1), [null, null, null]), Infinity, `seed=102 case=${i}`);
  }
});

/* ---------- 2. rescue ---------- */
test('rescue: спасает ровно когда спасает оракул', () => {
  const SEED = 201, R = mk(SEED);
  const cases = collect(R, 800, genStuck);
  let nonNull = 0;
  cases.forEach((c, i) => {
    const cans = R.ri(3), shovels = R.ri(3);
    const hasEmpty = c.grid.some(x => !x), digs = digsNeeded(c.grid, c.tray);
    const r = rescue({cans, shovels, hasEmpty, digs});
    const msg = `seed=${SEED} case=${i} cans=${cans} shovels=${shovels} hasEmpty=${hasEmpty} digs=${digs} r=${r}`;
    assert.equal(r !== null, saved(c.masks, c.occ, cans, shovels), msg);
    if (r === 'can' || r === 'either') assert.ok(cans > 0 && hasEmpty, msg);
    if (r === 'shovel' || r === 'either') assert.ok(digs <= shovels, msg);
    if (r === 'both') assert.ok(cans > 0 && shovels > 0, msg);
    if (r) nonNull++;
  });
  assert.ok(nonNull > 50 && nonNull < cases.length - 50, 'выборка однобока');
});

/* ---------- 3. adTool ---------- */
test('adTool: предложенный инструмент спасает, отказ честен', () => {
  const SEED = 301, R = mk(SEED);
  const cases = collect(R, 800, rr => {
    const c = genStuck(rr);
    if (!c) return null;
    c.cans = rr.chance(0.5) ? 0 : 1 + rr.ri(2);
    c.shovels = rr.chance(0.4) ? 0 : 1 + rr.ri(2);
    c.hasEmpty = c.grid.some(x => !x);
    c.digs = digsNeeded(c.grid, c.tray);
    const s = {on: true, mode: 'free', tut: false, adCans: 0, fails: 0, cans: c.cans, shovels: c.shovels, hasEmpty: c.hasEmpty, digs: c.digs};
    if (rescue(s)) return null;
    c.s = s;
    return c;
  });
  const seen = {can: 0, shovel: 0, none: 0};
  cases.forEach((c, i) => {
    const t = adTool(c.s);
    const msg = `seed=${SEED} case=${i} s=${JSON.stringify(c.s)} t=${t}`;
    const withCan = saved(c.masks, c.occ, c.cans + 1, c.shovels);
    const withShovel = c.shovels < SHOVEL_MAX && saved(c.masks, c.occ, c.cans, c.shovels + 1);
    if (t === 'can') { assert.ok(withCan, msg); seen.can++; }
    else if (t === 'shovel') {
      assert.ok(c.shovels < SHOVEL_MAX, msg);
      assert.ok(withShovel, msg);
      seen.shovel++;
    } else {
      assert.equal(t, null, msg);
      assert.ok(!withCan && !withShovel, msg);
      seen.none++;
    }
  });
  assert.ok(seen.can > 20 && seen.shovel > 20 && seen.none > 20, 'выборка однобока ' + JSON.stringify(seen));
});

test('adTool: null, если спасает уже то, что в руках, или ролик закрыт', () => {
  const SEED = 302, R = mk(SEED);
  let checked = 0, closed = 0, rescued = 0;
  for (let i = 0; i < 2000; i++) {
    const s = {
      on: R.chance(0.8), mode: R.chance(0.7) ? 'free' : 'daily', tut: R.chance(0.2),
      adCans: R.ri(6), fails: R.ri(4), cans: R.ri(3), shovels: R.ri(3),
      hasEmpty: R.chance(0.5), digs: R.pick([0, 1, 2, 3, 4, Infinity]),
    };
    const msg = `seed=${SEED} case=${i} s=${JSON.stringify(s)}`;
    if (!adOpen(s)) { assert.equal(adTool(s), null, msg); closed++; checked++; }
    if (rescue(s)) { assert.equal(adTool(s), null, msg); rescued++; checked++; }
  }
  for (const over of [{mode: 'daily'}, {tut: true}, {adCans: 4}, {fails: 2}, {on: false}]) {
    const s = Object.assign({on: true, mode: 'free', tut: false, adCans: 0, fails: 0, cans: 0, shovels: 0, hasEmpty: true, digs: 5}, over);
    assert.equal(adOpen(s), false, JSON.stringify(over));
    assert.equal(adTool(s), null, JSON.stringify(over));
  }
  assert.ok(checked >= 500 && closed > 100 && rescued > 100, `мало случаев ${closed}/${rescued}`);
});

/* ---------- 4. mergeSaves ---------- */
const DATES = ['2026-11-19', '2026-11-20', '2026-11-21'];
const HKEYS = ['r1', 'r3', 'y2', 'b3', 'w4', 'k4', 'y4'];
const genRunObj = R => R.chance(0.3) ? null : {score: R.ri(900), id: R.ri(1e6), moves: R.ri(40)};
function genRecord(R) {
  const c = {};
  HKEYS.forEach(k => { if (R.chance(0.5)) c[k] = 1 + R.ri(9); });
  const keys = Object.keys(c).filter(() => R.chance(0.6));
  for (let i = keys.length - 1; i > 0; i--) { const j = R.ri(i + 1); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  return {
    v: 1, ts: R.ri(6), best: R.ri(2000), herb: {c, n: keys},
    daily: R.chance(0.3) ? null : {date: R.pick(DATES), done: R.chance(0.5), run: genRunObj(R), result: R.chance(0.5) ? null : {score: R.ri(900), lotus: R.ri(4)}},
    streak: R.chance(0.3) ? null : {last: R.pick(DATES), n: R.ri(6)},
    run: genRunObj(R), mode: R.pick(['free', 'daily']), tut: R.chance(0.5),
    seen: R.chance(0.3) ? null : [2, 3, 4, 5, 6].filter(() => R.chance(0.5)),
    hist: [...DATES].sort().filter(() => R.chance(0.4)).map(d => [d, R.ri(4)]),
    hints: ['goals', 'herb', 'shovel', 'daily'].filter(() => R.chance(0.5)),
  };
}
const setOf = a => [...a].sort();

test('mergeSaves: рекорд, гербарий и обучение по максимуму', () => {
  const SEED = 401, R = mk(SEED);
  for (let i = 0; i < 800; i++) {
    const a = genRecord(R), b = genRecord(R), m = mergeSaves(a, b);
    const msg = `seed=${SEED} case=${i}`;
    assert.equal(m.v, 1, msg);
    assert.equal(m.best, Math.max(a.best, b.best), msg);
    assert.equal(m.tut, a.tut || b.tut, msg);
    const keys = new Set([...Object.keys(a.herb.c), ...Object.keys(b.herb.c)]);
    assert.deepEqual(setOf(Object.keys(m.herb.c)), setOf(keys), msg);
    keys.forEach(k => assert.equal(m.herb.c[k], Math.max(a.herb.c[k] || 0, b.herb.c[k] || 0), msg + ' key=' + k));
    m.herb.n.forEach(k => assert.ok(m.herb.c[k] > 0, msg + ' n без счётчика ' + k));
    assert.equal(new Set(m.herb.n).size, m.herb.n.length, msg + ' повтор в n');
  }
});

test('mergeSaves: себя с собой и с пустым, устойчивость', () => {
  const SEED = 402, R = mk(SEED);
  for (let i = 0; i < 800; i++) {
    const a = genRecord(R), msg = `seed=${SEED} case=${i}`;
    const alone = mergeSaves(a, null);
    assert.deepEqual(mergeSaves(a, a), alone, msg + ' (a,a)');
    assert.deepEqual(alone, a, msg + ' устойчивость');
    assert.deepEqual(mergeSaves(null, a), a, msg + ' (null,a)');
    assert.deepEqual(mergeSaves(alone, null), alone, msg + ' идемпотентность');
  }
});

test('mergeSaves: от порядка аргументов не зависят рекорд, гербарий, серия, ступени, обучение', () => {
  const SEED = 403, R = mk(SEED);
  for (let i = 0; i < 800; i++) {
    const a = genRecord(R), b = genRecord(R), x = mergeSaves(a, b), y = mergeSaves(b, a), msg = `seed=${SEED} case=${i}`;
    assert.equal(x.best, y.best, msg + ' best');
    assert.deepEqual(x.herb.c, y.herb.c, msg + ' herb.c');
    assert.deepEqual(setOf(x.herb.n), setOf(y.herb.n), msg + ' herb.n');
    assert.deepEqual(x.streak, y.streak, msg + ' streak');
    assert.deepEqual(x.seen, y.seen, msg + ' seen');
    assert.deepEqual(x.hints, y.hints, msg + ' hints');
    assert.equal(x.tut, y.tut, msg + ' tut');
  }
});

/* мусор: значения, которые могли прийти из облака или правки руками */
const WEIRD_KEYS = ['v', 'ts', 'best', 'herb', 'c', 'n', 'daily', 'streak', 'run', 'mode', 'tut', 'seen', 'date', 'last', 'done', 'result', 'x'];
function genGarbage(R, d = 0) {
  const k = R.ri(d > 2 ? 8 : 11);
  switch (k) {
    case 0: return null;
    case 1: return R.pick([NaN, Infinity, -Infinity, -1, -7.5, 0, 1, 2, 1e21, 0.5, 3]);
    case 2: return R.pick(['', 'abc', '1', '2026-11-20', '2026-13-45', 'daily', 'free', '__proto__', 'toString']);
    case 3: return R.chance(0.5);
    case 4: return undefined;
    case 5: return R.chance(0.5) ? 1 : 2;
    case 6: return R.pick([[], {}, [1, 2, 3], {a: 1}]);
    case 7: return R.pick([2, 3, 4, 5, 6, '2']);
    case 8: return Array.from({length: R.ri(4)}, () => genGarbage(R, d + 1));
    default: {
      const o = {};
      for (let i = R.ri(5); i > 0; i--) o[R.pick(WEIRD_KEYS)] = genGarbage(R, d + 1);
      return o;
    }
  }
}
function mutate(R, rec, keysPool) {
  const r = JSON.parse(JSON.stringify(rec));
  for (let i = 1 + R.ri(4); i > 0; i--) {
    const roll = R.f();
    if (roll < 0.15) r.v = R.pick([2, 0, '1', null, 1.5, NaN]);
    else if (roll < 0.5) r[R.pick(['ts', 'best', 'tut', 'mode', 'seen', 'run'])] = genGarbage(R);
    else if (roll < 0.7) r.herb = R.chance(0.5) ? genGarbage(R) : {c: genGarbage(R), n: genGarbage(R)};
    else if (roll < 0.8) r.herb = {c: {[R.pick(keysPool)]: genGarbage(R), r1: R.pick([-3, NaN, 'x', 2.9, 4])}, n: [R.pick(keysPool), 3, null, 'r1', 'r1']};
    else if (roll < 0.9) r.streak = R.chance(0.3) ? genGarbage(R) : {last: genGarbage(R), n: genGarbage(R)};
    else r.daily = R.chance(0.3) ? genGarbage(R) : {date: genGarbage(R), done: genGarbage(R), run: genGarbage(R), result: genGarbage(R)};
  }
  return r;
}
function genAny(R, keysPool) {
  const k = R.f();
  if (k < 0.1) return genGarbage(R);
  if (k < 0.2) return R.pick([undefined, null, 0, 1, '', 'x', [], {}, true, NaN]);
  return mutate(R, genRecord(R), keysPool);
}

test('mergeSaves: на мусоре не падает, отдаёт null или запись v=1', () => {
  const SEED = 404, R = mk(SEED);
  const pool = HKEYS.concat(['__proto__', 'constructor', 'toString', 'hasOwnProperty', '']);
  for (let i = 0; i < 2500; i++) {
    const a = genAny(R, pool), b = genAny(R, pool);
    const okRun = R.chance(0.3) ? (() => R.chance(0.5)) : undefined;
    let m;
    assert.doesNotThrow(() => { m = mergeSaves(a, b, okRun); }, `seed=${SEED} case=${i} a=${JSON.stringify(a)} b=${JSON.stringify(b)}`);
    assert.ok(m === null || (m && m.v === 1), `seed=${SEED} case=${i} результат ${JSON.stringify(m)}`);
  }
});

test('mergeSaves: ключ гербария с именем свойства объекта не портит счётчик', () => {
  const rec = c => ({v: 1, ts: 1, best: 0, herb: {c, n: []}, daily: null, streak: null, run: null, mode: 'free', tut: false, seen: null});
  assert.deepEqual(mergeSaves(rec({toString: 3, r1: 2}), rec({r1: 5})).herb, {c: {toString: 3, r1: 5}, n: []});
  assert.deepEqual(mergeSaves(rec({r1: 1}), {...rec({hasOwnProperty: 4}), herb: {c: {hasOwnProperty: 4}, n: ['constructor', 'hasOwnProperty']}}).herb,
    {c: {r1: 1, hasOwnProperty: 4}, n: ['hasOwnProperty']});
});

test('mergeSaves: на мусоре счётчики остаются целыми неотрицательными', () => {
  const SEED = 405, R = mk(SEED);
  const pool = HKEYS.concat(['__proto__', 'constructor', 'toString', 'hasOwnProperty']);
  const isCount = v => Number.isInteger(v) && v >= 0;
  for (let i = 0; i < 2500; i++) {
    const a = genAny(R, pool), b = genAny(R, pool);
    const m = mergeSaves(a, b), msg = `seed=${SEED} case=${i} a=${JSON.stringify(a)} b=${JSON.stringify(b)}`;
    if (!m) continue;
    assert.ok(isCount(m.ts) && isCount(m.best), msg);
    Object.keys(m.herb.c).forEach(k => assert.ok(Number.isInteger(m.herb.c[k]) && m.herb.c[k] > 0, msg + ' key=' + k));
    if (m.streak) assert.ok(isCount(m.streak.n), msg);
  }
});
