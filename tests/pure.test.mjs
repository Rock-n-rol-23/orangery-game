import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const base = o => Object.assign({v: 1, ts: 1000, best: 0, herb: {c: {}, n: []}, daily: null, streak: null, run: null, mode: 'free', tut: false, seen: null, hist: [], hints: []}, o);
const M = PURE.mergeSaves;

test('рекорд: больший', () => assert.equal(M(base({best: 120}), base({best: 900})).best, 900));

test('гербарий: объединение, счётчики по максимуму', () => {
  const r = M(base({herb: {c: {r3: 2}, n: []}}), base({herb: {c: {r3: 1, w4: 5}, n: ['w4', 'zz']}}));
  assert.deepEqual(r.herb.c, {r3: 2, w4: 5});
  assert.deepEqual(r.herb.n, ['w4']);
});

test('серия: более поздняя дата, при равной большая', () => {
  assert.deepEqual(M(base({streak: {last: '2026-11-20', n: 3}}), base({streak: {last: '2026-11-21', n: 4}})).streak, {last: '2026-11-21', n: 4});
  assert.equal(M(base({streak: {last: '2026-11-21', n: 2}}), base({streak: {last: '2026-11-21', n: 5}})).streak.n, 5);
});

test('семя дня: поздняя дата; при равной сыгранное', () => {
  const a = base({daily: {date: '2026-11-21', done: false, run: {v: 1}, result: null}});
  const b = base({daily: {date: '2026-11-21', done: true, run: null, result: {score: 500, lotus: 1, moves: 30, combo: 2}}});
  assert.equal(M(a, b).daily.done, true);
  assert.equal(M(b, a).daily.done, true);
  assert.equal(M(base({daily: {date: '2026-11-20', done: true, run: null, result: null}}), a).daily.date, '2026-11-21');
});

test('семя дня: при равной дате и двух недоигранных попытках берётся более свежая', () => {
  const a = base({ts: 2000, daily: {date: '2026-11-21', done: false, run: {v: 1, score: 7}, result: null}});
  const b = base({ts: 1000, daily: {date: '2026-11-21', done: false, run: {v: 1, score: 99}, result: null}});
  assert.equal(M(a, b).daily.run.score, 7);
  assert.equal(M(b, a).daily.run.score, 7);
});

test('забег и режим: от более свежей копии', () => {
  const r = M(base({ts: 2000, run: {v: 1, score: 7}, mode: 'free'}), base({ts: 1000, run: {v: 1, score: 99}, mode: 'daily'}));
  assert.equal(r.run.score, 7);
  assert.equal(r.mode, 'free');
  assert.equal(r.ts, 2000);
});

test('обучение: пройдено, если пройдено хоть где-то', () => assert.equal(M(base({tut: false}), base({tut: true})).tut, true));

test('испорченное облако не трогает местные данные', () => {
  const a = base({best: 300, tut: true});
  for (const bad of [null, undefined, 'x', 42, [], {v: 2, best: 9999}]) assert.deepEqual(M(a, bad), a);
  const r = M(a, {v: 1, ts: 'нет', best: 'много', herb: 7, streak: {last: 'вчера', n: 3}, daily: {date: 5}, run: 'x', mode: 'zzz', tut: 1});
  assert.equal(r.best, 300);
  assert.deepEqual(r.herb, a.herb);
  assert.equal(r.streak, null);
  assert.equal(r.daily, null);
  assert.equal(r.run, null);
  assert.equal(r.mode, 'free');
});

test('числа из облака обезвреживаются', () => {
  const r = M(base({best: 10}), base({best: 1e400, herb: {c: {r3: -4, w4: 2.9, y2: 'много'}, n: 'w4'}, streak: {last: '2026-11-21', n: -7}}));
  assert.equal(r.best, 10);
  assert.deepEqual(r.herb.c, {w4: 2});
  assert.deepEqual(r.herb.n, []);
  assert.equal(r.streak.n, 0);
});

test('вход не меняется', () => {
  const a = base({herb: {c: {r3: 1}, n: []}}), b = base({herb: {c: {w4: 2}, n: ['w4']}});
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  M(a, b);
  assert.equal(JSON.stringify(a), sa);
  assert.equal(JSON.stringify(b), sb);
});

test('реклама между забегами: не чаще раза в три минуты, не в обучении, только с площадкой', () => {
  const g = PURE.adGate, t = 10_000_000;
  assert.equal(PURE.AD_GAP, 180000);
  assert.equal(g({on: true, tut: false, lastAdAt: t - 180000}, t), true);
  assert.equal(g({on: true, tut: false, lastAdAt: t - 179999}, t), false);
  assert.equal(g({on: false, tut: false, lastAdAt: 0}, t), false);
  assert.equal(g({on: true, tut: true, lastAdAt: 0}, t), false);
});

test('лейка за ролик: свободная игра, четыре за забег, два отказа подряд, есть пустая клетка', () => {
  const ok = {on: true, mode: 'free', tut: false, adCans: 0, fails: 0, hasEmpty: true}, c = PURE.canOffer;
  assert.equal(PURE.AD_CANS, 4);
  assert.equal(PURE.AD_FAILS, 2);
  assert.equal(c(ok), true);
  assert.equal(c({...ok, adCans: 1, fails: 1}), true);
  for (const off of [{on: false}, {mode: 'daily'}, {tut: true}, {adCans: 4}, {fails: 2}, {hasEmpty: false}]) assert.equal(c({...ok, ...off}), false, JSON.stringify(off));
});

/* раскладка: поле 390×844 встаёт по ширине окна; если окно ниже, сверху и снизу срезается пустое место (не больше 118 и 34 единиц) */
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);

test('раскладка: окно в пропорциях поля показывает поле целиком', () => {
  const f = PURE.fit(390, 844);
  near(f.s, 1); near(f.top, 0); near(f.bot, 0); near(f.left, 0); near(f.y, 0);
  near(f.x0, 0); near(f.x1, 390); near(f.y0, 0); near(f.y1, 844);
});

test('раскладка: на десктопе поле крупнее, сверху и снизу срезано пустое место', () => {
  const f = PURE.fit(1920, 1080), s = 1080 / 692;
  near(f.s, s); near(f.top, 118); near(f.bot, 34); near(f.y, -118 * s);
  near(f.left, (1920 - 390 * s) / 2); near(f.y0, 118); near(f.y1, 810);
  near(f.x0, -f.left / s); near(f.x1, 390 + f.left / s);
  assert.ok(f.s > 1080 / 844 * 1.2, 'поле заметно крупнее, чем при вписывании всей колонки');
});

test('раскладка: на коротком телефоне поле во всю ширину, боков нет', () => {
  const f = PURE.fit(360, 640), vis = 640 * 390 / 360;
  near(f.s, 360 / 390); near(f.left, 0); near(f.x0, 0); near(f.x1, 390);
  near(f.top + f.bot, 844 - vis); near(f.y1 - f.y0, vis); near(f.top / f.bot, 118 / 34);
});

test('раскладка: на высоком телефоне ничего не срезано, запас сверху и снизу поровну', () => {
  const f = PURE.fit(360, 800), s = 360 / 390;
  near(f.top, 0); near(f.bot, 0); near(f.gap, (800 / s - 844) / 2);
  near(f.y, (800 - 844 * s) / 2); near(f.y0, -f.gap); near(f.y1, 844 + f.gap);
});

test('раскладка: вырожденное окно не даёт бесконечностей', () => {
  for (const [w, h] of [[0, 0], [300, 0], [0, 200], [NaN, NaN]]) {
    const f = PURE.fit(w, h);
    for (const k of ['s', 'top', 'bot', 'left', 'y', 'gap', 'x0', 'x1', 'y0', 'y1']) assert.ok(Number.isFinite(f[k]), `${k} при ${w}×${h}`);
    assert.ok(f.s > 0);
  }
});

test('поделиться: текст результата без адреса страницы', () => {
  const daily = PURE.shareText({daily: true, date: '21 ноября', label: '2 лотоса', moves: 31, medal: 1});
  assert.equal(daily, 'Оранжерея, задание дня 21 ноября: 2 лотоса за 31 ход, бронза.');
  assert.equal(PURE.shareText({daily: false, score: '310', lotus: 0}), 'Мой сад в «Оранжерее»: 310 очков.');
  assert.equal(PURE.shareText({daily: false, score: '310', lotus: 1}), 'Мой сад в «Оранжерее»: 310 очков, лотосов 1.');
  for (const t of [daily, PURE.shareText({daily: false, score: '5', lotus: 0})]) assert.ok(!/https?:|\/\/|www\./.test(t), t);
});

test('забег: негодный забег более свежей копии не заменяет рабочий', () => {
  const okRun = r => r && r.v === 1 && Array.isArray(r.grid);
  const a = base({ts: 1000, run: {v: 1, grid: [], score: 7}, mode: 'free'});
  const b = base({ts: 2000, run: {v: 1, grid: 'мусор', score: 99}, mode: 'daily'});
  const r = M(a, b, okRun);
  assert.equal(r.run.score, 7);
  assert.equal(r.mode, 'free');
  /* у свежей копии забега нет вовсе (он окончен): это не мусор, пустота берётся как есть */
  assert.equal(M(a, base({ts: 2000, run: null}), okRun).run, null);
});

test('запись более новой версии формата узнаётся, чтобы старая сборка её не затёрла', () => {
  assert.equal(PURE.foreign({v: 2, best: 10}), true);
  assert.equal(PURE.foreign({v: 1}), false);
  for (const x of [null, undefined, {}, 'x', [], {v: 'два'}]) assert.equal(PURE.foreign(x), false);
});

/* ---------- лопатка ---------- */
const full = () => Array(25).fill(1), free = (...ix) => { const g = full(); ix.forEach(i => { g[i] = null; }); return g; };
const one = {cells: [[0, 0, 'r', 1]]}, two = {cells: [[0, 0, 'r', 1], [1, 0, 'y', 1]]}, three = {cells: [[0, 0, 'r', 1], [1, 0, 'y', 1], [2, 0, 'r', 2]]};

test('лопатка: запас не больше двух, цепочка — два слияния подряд в одной клетке', () => {
  assert.equal(PURE.SHOVEL_MAX, 2);
  assert.equal(PURE.SHOVEL_CHAIN, 2);
});

test('лопатка: сколько выкапываний нужно, чтобы фигура встала', () => {
  const d = PURE.digsNeeded;
  assert.equal(d(Array(25).fill(null), [one, null, null]), 0);
  assert.equal(d(full(), [one, null, null]), 1);
  assert.equal(d(full(), [three, null, null]), 3);
  assert.equal(d(full(), [three, null, one]), 1, 'берётся лучшая фигура лотка');
  assert.equal(d(free(0, 5), [two, null, null]), 0, 'столбик из двух пустых клеток: фигура встаёт после поворота');
  assert.equal(d(free(0), [two, null, null]), 1);
  assert.equal(d(free(24), [three, null, null]), 2, 'пустой угол: две клетки из трёх заняты');
  assert.equal(d(full(), [null, null, null]), Infinity);
});

test('лопатка: её даёт цепочка, а не два отдельных слияния одним ходом', () => {
  const e = PURE.earnsShovel;
  assert.equal(e([]), false);
  assert.equal(e([{combo: 1}, {combo: 1}]), false);
  assert.equal(e([{combo: 1}, {combo: 2}]), true);
  assert.equal(e([{combo: 1}, {combo: 2}, {combo: 3}]), true);
});

test('тупик: что из инструментов в руках спасает', () => {
  const r = PURE.rescue;
  assert.equal(r({cans: 1, shovels: 0, hasEmpty: true, digs: 2}), 'can');
  assert.equal(r({cans: 0, shovels: 1, hasEmpty: false, digs: 1}), 'shovel');
  assert.equal(r({cans: 0, shovels: 2, hasEmpty: true, digs: 2}), 'shovel');
  assert.equal(r({cans: 2, shovels: 1, hasEmpty: true, digs: 1}), 'either');
  assert.equal(r({cans: 1, shovels: 1, hasEmpty: false, digs: 3}), 'both', 'выкопать клетку, потом заменить фигуру');
  assert.equal(r({cans: 0, shovels: 0, hasEmpty: true, digs: 1}), null);
  assert.equal(r({cans: 0, shovels: 1, hasEmpty: true, digs: 2}), null, 'одной лопатки мало, лейки нет');
  assert.equal(r({cans: 1, shovels: 0, hasEmpty: false, digs: 1}), null, 'лейке некуда ставить, лопаток нет');
  assert.equal(r({cans: 1, shovels: 1, hasEmpty: true, digs: 2}), 'can', 'лопатки одной мало, но лейка спасает');
});

test('ролик за инструмент: общий предел и условия, как у лейки, но без требования пустой клетки', () => {
  const ok = {on: true, mode: 'free', tut: false, adCans: 0, fails: 0}, o = PURE.adOpen;
  assert.equal(o(ok), true);
  assert.equal(o({...ok, adCans: 1, fails: 1}), true);
  for (const off of [{on: false}, {mode: 'daily'}, {tut: true}, {adCans: 4}, {fails: 2}]) assert.equal(o({...ok, ...off}), false, JSON.stringify(off));
});

test('ролик за инструмент: какой предложить, когда то, что в руках, не спасает', () => {
  const ok = {on: true, mode: 'free', tut: false, adCans: 0, fails: 0, cans: 0, shovels: 0, hasEmpty: true, digs: 1}, t = PURE.adTool;
  assert.equal(t(ok), 'can', 'пустая клетка есть: лейка, как сейчас');
  assert.equal(t({...ok, shovels: 1, digs: 2}), 'can', 'лишняя лопатка не отменяет лейку за ролик');
  assert.equal(t({...ok, hasEmpty: false, digs: 1}), 'shovel', 'грядка забита, одно выкапывание спасёт');
  assert.equal(t({...ok, hasEmpty: false, cans: 1, digs: 3}), 'shovel', 'лопатка за ролик вместе с лейкой в руках');
  assert.equal(t({...ok, hasEmpty: false, shovels: 1, digs: 2}), 'shovel', 'вторая лопатка спасёт');
  assert.equal(t({...ok, hasEmpty: false, digs: 2}), null, 'спасли бы только два ролика подряд: не предлагаем');
  assert.equal(t({...ok, hasEmpty: false, shovels: 1, digs: 3}), 'can', 'лопатка в руках, грядка забита: лейка за ролик спасёт вместе с ней');
  assert.equal(t({...ok, hasEmpty: false, shovels: 2, digs: 3}), 'can', 'третью лопатку держать нельзя: предлагается лейка, а не лопатка');
  for (let shovels = 0; shovels <= 2; shovels++) for (let cans = 0; cans <= 3; cans++) for (let digs = 0; digs <= 3; digs++) for (const hasEmpty of [true, false]) {
    const s = {...ok, shovels, cans, digs, hasEmpty}, tool = t(s);
    if (tool === 'shovel') assert.ok(shovels < PURE.SHOVEL_MAX, 'лопатку не предлагают, когда их уже две: ' + JSON.stringify(s));
    if (tool) assert.ok(PURE.rescue({...s, cans: cans + (tool === 'can'), shovels: shovels + (tool === 'shovel')}), 'предложенный инструмент должен спасать: ' + JSON.stringify(s));
  }
  assert.equal(t({...ok, cans: 1}), null, 'лейка в руках уже спасает');
  assert.equal(t({...ok, hasEmpty: false, shovels: 1, digs: 1}), null, 'лопатка в руках уже спасает');
  for (const off of [{on: false}, {mode: 'daily'}, {tut: true}, {adCans: 4}, {fails: 2}]) assert.equal(t({...ok, ...off}), null, JSON.stringify(off));
});

test('лопатка: число из сохранения приводится к 0…2, старая запись без поля даёт ноль', () => {
  const n = PURE.shovelsOf;
  assert.equal(n(undefined), 0);
  assert.equal(n(null), 0);
  assert.equal(n('x'), 0);
  assert.equal(n(-1), 0);
  assert.equal(n(1), 1);
  assert.equal(n(1.9), 1);
  assert.equal(n(99), 2);
  assert.equal(n(Infinity), 0);
});

test('отмена: доступна, только когда есть что отменять и идёт игра', () => {
  const ok = {has: true, busy: false, over: false, modal: null, drag: null, tut: null, paused: false};
  assert.equal(PURE.canUndo(ok), true);
  assert.equal(PURE.canUndo({...ok, has: false}), false);
  ['busy', 'over', 'paused'].forEach(k => assert.equal(PURE.canUndo({...ok, [k]: true}), false, k));
  assert.equal(PURE.canUndo({...ok, modal: 'swap'}), false);
  assert.equal(PURE.canUndo({...ok, drag: {k: 0}}), false);
  assert.equal(PURE.canUndo({...ok, tut: {n: 0}}), false);
});

test('ступени: номер по счёту', () => {
  const s = PURE.stageOf;
  assert.deepEqual(PURE.STAGES, [0, 100, 300, 650, 1000, 1600]);
  assert.deepEqual([0, 99, 100, 299, 300, 649, 650, 999, 1000, 1599, 1600, 99999].map(s), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  assert.equal(s(-5), 1);
  assert.equal(s(undefined), 1);
});

test('ступени: отрезок до следующего порога', () => {
  assert.deepEqual(PURE.stageSpan(0), {from: 0, to: 100});
  assert.deepEqual(PURE.stageSpan(420), {from: 300, to: 650});
  assert.deepEqual(PURE.stageSpan(1200), {from: 1000, to: 1600});
  assert.deepEqual(PURE.stageSpan(1600), {from: 1600, to: null});
});

test('ступени: что открыто на каждой', () => {
  const N = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(N.map(PURE.stageEvents), [[], ['b'], ['b', 'g'], ['b', 'g', 'w'], ['b', 'g', 'w'], ['b', 'g', 'w']]);
  assert.deepEqual(N.map(PURE.stageNew), [null, 'b', 'g', 'w', null, null]);
  assert.deepEqual(N.map(PURE.stageWeeds), [0, 0, 0, 1, 1, 2]);
  assert.deepEqual(N.map(PURE.stageThird), [false, false, false, false, true, true]);
  assert.deepEqual(N.map(PURE.stageGoals), [1, 2, 3, 3, 3, 3]);
  assert.deepEqual(N.map(PURE.stageBig), [false, false, true, true, true, true]);
  assert.deepEqual(PURE.goalPool(1), ['buds', 'flowers']);
  assert.deepEqual(PURE.goalPool(2), ['buds', 'flowers', 'score', 'lotus']);
  assert.equal(PURE.goalPool(3).length, 7);
  assert.equal(PURE.goalPool(6).length, 7);
});

test('ступени: синие ростки и второй сорняк открываются на разных порогах', () => {
  for (let n = 2; n <= PURE.STAGES.length; n++) {
    const blue = PURE.stageThird(n) && !PURE.stageThird(n - 1), weed2 = PURE.stageWeeds(n) === 2 && PURE.stageWeeds(n - 1) < 2;
    assert.ok(!(blue && weed2), 'ступень ' + n);
  }
});

test('ступени: новинка каждой ступени входит в её события', () => {
  [2, 3, 4].forEach(n => assert.ok(PURE.stageEvents(n).includes(PURE.stageNew(n)), 'ступень ' + n));
});

test('увиденные карточки: чистка и слияние', () => {
  assert.equal(M(base({}), base({})).seen, null);
  assert.deepEqual(M(base({seen: [2, 3]}), base({})).seen, [2, 3]);
  assert.deepEqual(M(base({seen: [3, 2]}), base({seen: [4, 2]})).seen, [2, 3, 4]);
  assert.deepEqual(M(base({seen: [2, 2, 9, 'x', 1, 5.5, 5, 7, 6]}), null).seen, [2, 5, 6]);
  assert.deepEqual(M(base({seen: [6]}), base({seen: [5]})).seen, [5, 6]);
  assert.deepEqual(M(base({seen: []}), base({})).seen, []);
});

test('лейка: до трёх копится, лишняя даёт 75 очков', () => {
  assert.equal(PURE.CAN_MAX, 3);
  assert.equal(PURE.CAN_OVER, 75);
  assert.deepEqual([0, 1, 2].map(PURE.canGain), [{cans: 1, bonus: 0}, {cans: 2, bonus: 0}, {cans: 3, bonus: 0}]);
  assert.deepEqual(PURE.canGain(3), {cans: 3, bonus: 75});
  assert.deepEqual(PURE.canGain(7), {cans: 3, bonus: 75});
  assert.deepEqual(PURE.canGain('мусор'), {cans: 1, bonus: 0});
});

test('лейка: ни одна не пропадает — либо запас вырос, либо пришли очки', () => {
  for (let cans = 0; cans <= 9; cans++) {
    const r = PURE.canGain(cans), was = Math.min(cans, PURE.CAN_MAX);
    assert.ok(r.cans <= PURE.CAN_MAX && r.cans >= was, 'запас ' + cans);
    assert.equal(r.bonus > 0, cans >= PURE.CAN_MAX, 'бонус ' + cans);
    assert.ok(r.cans > was || r.bonus > 0, 'сгорела ' + cans);
  }
});

test('бабочка: шесть точек на дуге, горит столько, сколько ходов осталось', () => {
  assert.equal(PURE.BFLY_MOVES, 6);
  for (let n = 6; n >= 1; n--) {
    const d = PURE.bflyDots(n);
    assert.equal(d.length, 6, 'всего ' + n);
    assert.equal(d.filter(p => p.on).length, n, 'горит ' + n);
    assert.ok(d.slice(0, n).every(p => p.on) && d.slice(n).every(p => !p.on), 'гаснут справа налево ' + n);
  }
  assert.equal(PURE.bflyDots(0).filter(p => p.on).length, 0);
  assert.equal(PURE.bflyDots(-3).filter(p => p.on).length, 0);
  assert.equal(PURE.bflyDots(99).filter(p => p.on).length, 6);
  assert.equal(PURE.bflyDots('мусор').filter(p => p.on).length, 0);
});

test('бабочка: дуга над ней, симметрична, координаты с одним знаком', () => {
  const d = PURE.bflyDots(6);
  d.forEach((p, k) => {
    assert.ok(p.y < 0, 'над бабочкой ' + k);
    assert.equal(p.x, -d[5 - k].x, 'симметрия x ' + k);
    assert.equal(p.y, d[5 - k].y, 'симметрия y ' + k);
    assert.equal(p.x, Math.round(p.x * 10) / 10);
    assert.equal(p.y, Math.round(p.y * 10) / 10);
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - 16) < 0.1, 'радиус ' + k);
  });
  assert.ok(d[0].x < d[5].x);
});

test('колесо: один поворот на жест прокрутки', () => {
  assert.equal(PURE.WHEEL_GAP, 120);
  assert.equal(PURE.wheelTurn(-Infinity, 0), true);
  assert.equal(PURE.wheelTurn(1000, 1119), false);
  assert.equal(PURE.wheelTurn(1000, 1120), true);
  let last = -Infinity, turns = 0, t = 5000;
  for (let i = 0; i < 20; i++, t += 16) { if (PURE.wheelTurn(last, t)) turns++; last = t; }
  assert.equal(turns, 1, 'непрерывная прокрутка');
  t += 200;
  assert.equal(PURE.wheelTurn(last, t), true, 'после паузы');
});
