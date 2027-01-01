/* Расчёты вокруг забега: пауза между роликами, второй шанс, воронка событий, покупки и запас, вехи гербария, место подсказки. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

const P = (sp, st) => ({sp, st});
const full = () => Array.from({length: 25}, (_, i) => P('abc'[i % 3], 1 + (i % 2)));
const one = {cells: [[0, 0, 'a', 1]]}, duo = {cells: [[0, 0, 'a', 1], [1, 0, 'a', 1]]}, trio = {cells: [[0, 0, 'a', 1], [1, 0, 'b', 1], [2, 0, 'a', 1]]};
/* запись без облачной копии проходит через слияние как есть: так видна одна только проверка записи */
const clean = r => PURE.mergeSaves(r, null, true);
const rec = o => Object.assign({v: 1, ts: 1, best: 0, herb: {c: {}, n: []}, daily: null, streak: null, run: null, mode: 'free', tut: true, seen: null, hist: []}, o);

test('ролики за награду: четыре за забег, между ними пауза 90 секунд', () => {
  assert.equal(PURE.AD_CANS, 4);
  assert.equal(PURE.AD_COOL, 90000);
  const T = 1e12;
  assert.equal(PURE.adCoolLeft(0, T), 0, 'роликов ещё не было');
  assert.equal(PURE.adCoolLeft(undefined, T), 0);
  assert.equal(PURE.adCoolLeft(T, T), 90000);
  assert.equal(PURE.adCoolLeft(T, T + 30000), 60000);
  assert.equal(PURE.adCoolLeft(T, T + 90000), 0);
  assert.equal(PURE.adCoolLeft(T, T + 5e6), 0);
  /* часы перевели назад: пауза не длиннее положенной */
  assert.equal(PURE.adCoolLeft(T, T - 5e6), 90000);
});

test('реклама между забегами: покупка «без рекламы» и свой промежуток площадки', () => {
  const s = {on: true, tut: false, lastAdAt: 0};
  assert.equal(PURE.adGate(s, PURE.AD_GAP), true);
  assert.equal(PURE.adGate(s, PURE.AD_GAP - 1), false);
  assert.equal(PURE.adGate({...s, noAds: true}, 1e9), false, 'куплено отключение рекламы');
  assert.equal(PURE.adGate({...s, gap: 0}, 1), true, 'площадка сама решает, показывать ли');
  assert.equal(PURE.adGate({...s, gap: 60000}, 59999), false);
  assert.equal(PURE.adGate({...s, gap: 60000}, 60000), true);
  assert.equal(PURE.adGate({...s, gap: undefined}, PURE.AD_GAP - 1), false, 'без подсказки — свой промежуток');
  assert.equal(PURE.adGate({...s, on: false, gap: 0}, 1e9), false);
  assert.equal(PURE.adGate({...s, tut: true, gap: 0}, 1e9), false);
});

test('второй шанс: расчищаются ровно две клетки, после этого фигура встаёт', () => {
  const g = full();
  const r = PURE.revivePick(g, [duo, null, null], 2, -1);
  assert.equal(r.cells.length, 2);
  assert.equal(r.fits, true);
  const after = g.slice(); r.cells.forEach(i => { after[i] = null; });
  assert.ok(PURE.digsNeeded(after, [duo]) === 0, 'фигура из двух клеток встаёт');
  /* клетки соседние: под одной фигурой */
  const [a, b] = r.cells;
  assert.equal(Math.abs(a % 5 - b % 5) + Math.abs(((a / 5) | 0) - ((b / 5) | 0)), 1);
});

test('второй шанс: берёт место, где мешает меньше клеток, и самые дешёвые растения', () => {
  const g = full(); g[7] = null;
  /* под фигурой из двух клеток у пустой клетки мешает одна; вторая расчищенная — самая дешёвая из соседних с ней */
  const r = PURE.revivePick(g, [duo], 2, -1);
  assert.equal(r.fits, true);
  assert.equal(r.cells.length, 2);
  const nb = [2, 6, 8, 12];
  assert.ok(r.cells.some(i => nb.indexOf(i) >= 0), 'расчищена клетка рядом с пустой');
  const after = g.slice(); r.cells.forEach(i => { after[i] = null; });
  assert.equal(PURE.digsNeeded(after, [duo]), 0);
  /* сорняк дешевле ростка, лотос дороже цветка */
  const w = Array.from({length: 25}, () => P('a', 3));
  w[0] = P('x', 1); w[1] = P('x', 1); w[12] = P('a', 4);
  const q = PURE.revivePick(w, [duo], 2, -1);
  assert.deepEqual(q.cells, [0, 1]);
});

test('второй шанс: клетка с бабочкой уходит последней', () => {
  const g = Array.from({length: 25}, () => P('a', 2));
  const r = PURE.revivePick(g, [one], 2, 0);
  assert.ok(r.cells.indexOf(0) < 0, 'бабочку не трогаем, пока есть другие клетки');
  assert.equal(r.cells.length, 2);
});

test('второй шанс: фигуре мало двух клеток — расчистка честно говорит, что она не встанет', () => {
  const g = full();
  const r = PURE.revivePick(g, [trio], 2, -1);
  assert.equal(r.cells.length, 2);
  assert.equal(r.fits, false);
  /* с пустой клеткой лейка спасает всегда: игра добавит её сама */
  const after = g.slice(); r.cells.forEach(i => { after[i] = null; });
  assert.ok(after.some(t => !t));
});

test('второй шанс: пустой лоток, пустая грядка, мало растений', () => {
  assert.deepEqual(PURE.revivePick(full(), [null, null, null], 2, -1), {cells: [], fits: false});
  const g = Array(25).fill(null); g[3] = P('a', 1);
  const r = PURE.revivePick(g, [one], 2, -1);
  assert.deepEqual(r.cells, [3], 'на грядке одно растение: расчистить больше нечего');
  assert.equal(r.fits, true);
  /* расчёт ничего не меняет в грядке */
  const g2 = full(), copy = JSON.stringify(g2);
  PURE.revivePick(g2, [duo, trio, one], 2, 4);
  assert.equal(JSON.stringify(g2), copy);
});

test('второй шанс: случайные забитые грядки — после расчистки фигура из одной или двух клеток встаёт всегда', () => {
  let seed = 12345;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let k = 0; k < 300; k++) {
    const g = Array.from({length: 25}, () => rnd(9) ? P('abcx'[rnd(4)], 1 + rnd(4)) : null);
    const tray = [rnd(2) ? duo : one, rnd(2) ? trio : null, null];
    const need = PURE.digsNeeded(g, tray);
    const r = PURE.revivePick(g, tray, 2, rnd(25));
    assert.ok(r.cells.length <= 2);
    assert.equal(new Set(r.cells).size, r.cells.length, 'клетки не повторяются');
    r.cells.forEach(i => assert.ok(g[i], 'расчищается только занятая клетка'));
    assert.equal(r.fits, need <= 2);
    if (r.fits) { const a = g.slice(); r.cells.forEach(i => { a[i] = null; }); assert.equal(PURE.digsNeeded(a, tray), 0, 'набор ' + k); }
  }
});

test('воронка: события копятся списком, старые уходят первыми, мусор отбрасывается', () => {
  assert.equal(PURE.FUNNEL_MAX, 400);
  let list = PURE.funnelAdd(null, {e: 'game_start', t: 1});
  assert.deepEqual(list, [{e: 'game_start', t: 1}]);
  list = PURE.funnelAdd(list, {e: 'tut_step', t: 2, step: 1});
  assert.equal(list.length, 2);
  /* вход не меняется */
  const frozen = Object.freeze(list.slice());
  assert.equal(PURE.funnelAdd(frozen, {e: 'x', t: 3}).length, 3);
  assert.equal(frozen.length, 2);
  /* событие без имени не добавляется */
  assert.equal(PURE.funnelAdd(list, {t: 5}).length, 2);
  assert.equal(PURE.funnelAdd(list, null).length, 2);
  assert.equal(PURE.funnelAdd(list, {e: ''}).length, 2);
  /* мусор в сохранённом списке */
  assert.deepEqual(PURE.funnelAdd([1, 'x', null, {e: 5}, {e: 'ok', t: 1}, [1]], {e: 'b', t: 2}), [{e: 'ok', t: 1}, {e: 'b', t: 2}]);
  assert.deepEqual(PURE.funnelAdd('не список', {e: 'a', t: 1}), [{e: 'a', t: 1}]);
  /* предел */
  let big = [];
  for (let i = 0; i < 450; i++) big = PURE.funnelAdd(big, {e: 'run_over', t: i});
  assert.equal(big.length, 400);
  assert.equal(big[0].t, 50);
  assert.equal(big[399].t, 449);
  assert.equal(PURE.funnelAdd(big, {e: 'z', t: 0}, 3).length, 3);
});

test('воронка: сводка считает события по именам', () => {
  const list = [{e: 'game_start'}, {e: 'tut_step'}, {e: 'tut_step'}, {e: 'run_over'}, null, {e: ''}, {x: 1}, {e: 'tut_step'}];
  assert.deepEqual(PURE.funnelSum(list), {game_start: 1, tut_step: 3, run_over: 1});
  assert.deepEqual(PURE.funnelSum(null), {});
  /* имя события, совпавшее со служебным свойством объекта, считается как обычное */
  assert.deepEqual(PURE.funnelSum([{e: 'constructor'}, {e: 'constructor'}, {e: 'toString'}]), {constructor: 2, toString: 1});
});

test('покупки: товары и пустой запас', () => {
  assert.deepEqual(Object.keys(PURE.SHOP).sort(), ['cans5', 'noads', 'shovels3']);
  assert.equal(PURE.bankNorm(null), null);
  assert.equal(PURE.bankNorm({}), null);
  assert.equal(PURE.bankNorm({tk: [], cu: 3, su: 2}), null, 'пустой запас в запись не попадает');
  assert.deepEqual(PURE.bankLeft(null), {cans: 0, shovels: 0, noAds: false});
  assert.deepEqual(PURE.bankLeft('мусор'), {cans: 0, shovels: 0, noAds: false});
});

test('покупки: каждая покупка засчитывается один раз', () => {
  let r = PURE.bankBuy(null, 'cans5', 't1');
  assert.equal(r.added, true);
  assert.deepEqual(PURE.bankLeft(r.bank), {cans: 5, shovels: 0, noAds: false});
  const again = PURE.bankBuy(r.bank, 'cans5', 't1');
  assert.equal(again.added, false, 'та же покупка пришла от площадки второй раз');
  assert.deepEqual(PURE.bankLeft(again.bank), {cans: 5, shovels: 0, noAds: false});
  r = PURE.bankBuy(r.bank, 'cans5', 't2');
  assert.deepEqual(PURE.bankLeft(r.bank), {cans: 10, shovels: 0, noAds: false});
  r = PURE.bankBuy(r.bank, 'shovels3', 't3');
  r = PURE.bankBuy(r.bank, 'noads', 't4');
  assert.deepEqual(PURE.bankLeft(r.bank), {cans: 10, shovels: 3, noAds: true});
  /* неизвестный товар и пустая отметка ничего не дают */
  assert.equal(PURE.bankBuy(r.bank, 'gold1000', 't5').added, false);
  assert.equal(PURE.bankBuy(r.bank, 'cans5', '').added, false);
  assert.equal(PURE.bankBuy(r.bank, 'constructor', 't6').added, false);
  assert.equal(PURE.bankBuy(r.bank, '__proto__', 't7').added, false);
  assert.deepEqual(PURE.bankLeft(PURE.bankBuy(r.bank, 'toString', 't8').bank), {cans: 10, shovels: 3, noAds: true});
});

test('покупки: запас расходуется по одной штуке и не уходит в минус', () => {
  let b = PURE.bankBuy(null, 'shovels3', 'a').bank;
  assert.equal(PURE.bankTake(b, 'can'), null, 'леек в запасе нет');
  for (let i = 3; i > 0; i--) { b = PURE.bankTake(b, 'shovel'); assert.equal(PURE.bankLeft(b).shovels, i - 1); }
  assert.equal(PURE.bankTake(b, 'shovel'), null);
  assert.equal(PURE.bankTake(null, 'can'), null);
  /* запись с расходом больше купленного правится до купленного */
  assert.deepEqual(PURE.bankLeft({tk: ['cans5|x'], cu: 99, su: -4}), {cans: 0, shovels: 0, noAds: false});
  /* исходный запас не меняется */
  const src = PURE.bankBuy(null, 'cans5', 'k').bank, copy = JSON.stringify(src);
  PURE.bankTake(src, 'can');
  assert.equal(JSON.stringify(src), copy);
});

test('покупки: мусор в записи запаса', () => {
  const b = PURE.bankNorm({tk: ['cans5|a', 'cans5|a', 'evil|b', 5, null, 'cans5', '|x', 'shovels3|c', 'constructor|d'], cu: 2, su: 1, na: 0});
  assert.deepEqual(b.tk, ['cans5|a', 'shovels3|c']);
  assert.deepEqual(PURE.bankLeft(b), {cans: 3, shovels: 2, noAds: false});
  assert.deepEqual(PURE.bankLeft({tk: 'строка', na: true}), {cans: 0, shovels: 0, noAds: true});
});

test('покупки: два устройства — покупки складываются, расход берётся больший, ничто не удваивается', () => {
  const base = PURE.bankBuy(null, 'cans5', 'p1').bank;
  const phone = PURE.bankTake(PURE.bankTake(base, 'can'), 'can');
  const desk = PURE.bankBuy(PURE.bankTake(base, 'can'), 'noads', 'p2').bank;
  const m = PURE.bankMerge(phone, desk);
  assert.deepEqual(PURE.bankLeft(m), {cans: 3, shovels: 0, noAds: true});
  assert.deepEqual(PURE.bankMerge(desk, phone), m, 'порядок слияния не важен');
  assert.deepEqual(PURE.bankMerge(m, m), m, 'повторное слияние ничего не меняет');
  assert.deepEqual(PURE.bankMerge(null, phone), phone);
  assert.deepEqual(PURE.bankMerge(phone, undefined), phone);
  assert.equal(PURE.bankMerge(null, null), null);
});

test('запись игрока: запас и вехи проходят проверку и слияние, у старых записей полей нет', () => {
  const old = clean(rec({}));
  assert.ok(!('bank' in old) && !('miles' in old), 'старая запись остаётся как была');
  const bank = PURE.bankBuy(null, 'cans5', 't').bank;
  const c = clean(rec({bank, miles: 2}));
  assert.deepEqual(c.bank, bank);
  assert.equal(c.miles, 2);
  assert.equal(clean(rec({miles: 99})).miles, 3, 'вех не больше трёх');
  assert.ok(!('miles' in clean(rec({miles: 'много'}))));
  assert.ok(!('bank' in clean(rec({bank: {tk: ['evil|1']}}))));
  const a = rec({ts: 5, bank, miles: 1}), b = rec({ts: 9, bank: PURE.bankBuy(null, 'noads', 'n').bank, miles: 3});
  const m = PURE.mergeSaves(a, b, true);
  assert.deepEqual(PURE.bankLeft(m.bank), {cans: 5, shovels: 0, noAds: true});
  assert.equal(m.miles, 3);
  const m2 = PURE.mergeSaves(b, a, true);
  assert.deepEqual(PURE.bankLeft(m2.bank), {cans: 5, shovels: 0, noAds: true});
  assert.equal(m2.miles, 3);
  /* у одной стороны полей нет */
  const m3 = PURE.mergeSaves(rec({ts: 5}), a, true);
  assert.deepEqual(m3.bank, bank);
  assert.equal(m3.miles, 1);
  const m4 = PURE.mergeSaves(rec({ts: 5}), rec({ts: 6}), true);
  assert.ok(!('bank' in m4) && !('miles' in m4));
});

test('вехи гербария: 5, 10 и 17 растений', () => {
  assert.deepEqual(PURE.MILES, [5, 10, 17]);
  const at = n => PURE.milesOf(n);
  assert.deepEqual([0, 4, 5, 9, 10, 16, 17, 40].map(at), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.equal(at('мусор'), 0);
  assert.equal(at(-3), 0);
});

test('место подсказки: не закрывает счёт и цели; на высоком экране встаёт под счёт, на низком — под цели', () => {
  const W = 276, H = 84, inter = (p, a) => p.y < a.y + a.h && p.y + H > a.y && p.x < a.x + a.w && p.x + W > a.x;
  const inside = (p, v) => p.y >= v.y0 + 8 && p.y + H <= v.y1 - 8 && p.x >= v.x0 + 8 && p.x + W <= v.x1 - 8;
  /* низкий экран (375×667): панель опущена, счёт и цели стоят вплотную */
  const low = {x0: 28, x1: 362, y0: 33, y1: 811}, lowScore = {x: 140, y: 168, w: 110, h: 40}, lowGoals = {x: 28, y: 216, w: 334, h: 28};
  const herbLow = {x: 262, y: 122, w: 44, h: 44};
  let p = PURE.hintPlace(herbLow, W, H, low, [lowScore, lowGoals]);
  assert.ok(inside(p, low) && !inter(p, lowScore) && !inter(p, lowGoals));
  assert.equal(p.y, lowGoals.y + lowGoals.h + 12, 'кнопка гербария на низком экране: под целями');
  const pill = {x: 40, y: 216, w: 100, h: 26};
  p = PURE.hintPlace(pill, W, H, low, [lowScore, lowGoals]);
  assert.ok(inside(p, low) && !inter(p, lowScore) && !inter(p, lowGoals));
  assert.equal(p.y, pill.y + pill.h + 12, 'плашка цели на низком экране: под плашкой, над ней счёт');
  /* высокий экран (390×844): между счётом и целями свободное место под куполом */
  const tall = {x0: 28, x1: 362, y0: 0, y1: 844}, tallScore = {x: 140, y: 46, w: 110, h: 50}, tallGoals = {x: 28, y: 218, w: 334, h: 28};
  const herbTall = {x: 262, y: 8, w: 44, h: 44};
  p = PURE.hintPlace(herbTall, W, H, tall, [tallScore, tallGoals]);
  assert.ok(inside(p, tall) && !inter(p, tallScore) && !inter(p, tallGoals));
  assert.equal(p.y, tallScore.y + tallScore.h + 12, 'кнопка гербария на высоком экране: под счётом, над целями');
  p = PURE.hintPlace({x: 40, y: 218, w: 100, h: 26}, W, H, tall, [tallScore, tallGoals]);
  assert.equal(p.y, 218 - 12 - H, 'плашка цели на высоком экране: над плашкой');
  assert.ok(!inter(p, tallScore) && !inter(p, tallGoals));
  /* инструмент внизу экрана: над ним, блоки сверху не мешают */
  p = PURE.hintPlace({x: 120, y: 600, w: 60, h: 36}, W, H, tall, [tallScore, tallGoals]);
  assert.equal(p.y, 600 - 12 - H);
  /* один блок вместо списка, пустой список, мусор */
  assert.equal(PURE.hintPlace(pill, W, H, low, lowScore).y, pill.y + pill.h + 12);
  assert.equal(PURE.hintPlace(pill, W, H, low, null).y, pill.y - 12 - H);
  assert.equal(PURE.hintPlace(pill, W, H, low, []).y, pill.y - 12 - H);
  assert.equal(PURE.hintPlace(pill, W, H, low, [null, {x: 0, y: 0, w: 0, h: 0}, 7]).y, pill.y - 12 - H);
  /* по ширине подсказка не выходит за окно ни слева, ни справа */
  assert.equal(PURE.hintPlace({x: 30, y: 400, w: 20, h: 20}, W, H, low, null).x, low.x0 + 8);
  assert.equal(PURE.hintPlace({x: 340, y: 400, w: 20, h: 20}, W, H, low, null).x, low.x1 - 8 - W);
  /* места нет нигде: ответ всё равно в окне */
  const tiny = {x0: 0, x1: 300, y0: 0, y1: 200};
  p = PURE.hintPlace({x: 100, y: 60, w: 40, h: 40}, W, H, tiny, [{x: 0, y: 0, w: 300, h: 200}]);
  assert.ok(p.x >= 0 && p.y >= 0 && p.x + W <= 300 && p.y + H <= 200, JSON.stringify(p));
});

test('запас в тупике: берётся наименьший набор, который спасает', () => {
  const full = {cans: 0, shovels: 0, hasEmpty: false};
  /* пустая клетка есть: хватает одной лейки */
  assert.deepEqual(PURE.bankPlan({cans: 0, shovels: 0, hasEmpty: true, digs: 1}, {cans: 5, shovels: 3}), {cans: 1, shovels: 0});
  /* грядка забита, под фигурой одна клетка: одна лопатка */
  assert.deepEqual(PURE.bankPlan({...full, digs: 1}, {cans: 5, shovels: 3}), {cans: 0, shovels: 1});
  /* под фигурой две клетки: лейка и лопатка вместе (выкопать клетку, потом заменить фигуру) */
  assert.deepEqual(PURE.bankPlan({...full, digs: 2}, {cans: 5, shovels: 3}), {cans: 1, shovels: 1});
  /* леек в запасе нет: две лопатки */
  assert.deepEqual(PURE.bankPlan({...full, digs: 2}, {cans: 0, shovels: 3}), {cans: 0, shovels: 2});
  /* три клетки под фигурой: лейка и лопатка всё равно спасают */
  assert.deepEqual(PURE.bankPlan({...full, digs: 3}, {cans: 5, shovels: 3}), {cans: 1, shovels: 1});
  /* в запасе только одна лопатка, а нужно две: не спасёт */
  assert.equal(PURE.bankPlan({...full, digs: 2}, {cans: 0, shovels: 1}), null);
  /* одна лопатка в руках и одна в запасе: хватает */
  assert.deepEqual(PURE.bankPlan({cans: 0, shovels: 1, hasEmpty: false, digs: 2}, {cans: 0, shovels: 1}), {cans: 0, shovels: 1});
  /* запас пуст, запаса нет, мусор */
  assert.equal(PURE.bankPlan({...full, digs: 1}, {cans: 0, shovels: 0}), null);
  assert.equal(PURE.bankPlan({...full, digs: 1}, null), null);
  assert.equal(PURE.bankPlan({...full, digs: 1}, {cans: 'x', shovels: -2}), null);
  /* больше, чем помещается в руках, не берётся */
  assert.equal(PURE.bankPlan({cans: 0, shovels: PURE.SHOVEL_MAX, hasEmpty: false, digs: 9}, {cans: 0, shovels: 3}), null);
});

test('запас в тупике: копать больше клеток, чем помещается лопаток в руках — остальные приходят из запаса по мере раскопок', () => {
  const full = {cans: 0, shovels: 0, hasEmpty: false};
  /* в запасе три лопатки, копать три клетки: в руки две, третья придёт после первой раскопки */
  assert.deepEqual(PURE.bankPlan({...full, digs: 3}, {cans: 0, shovels: 3}), {cans: 0, shovels: 2, dig: true});
  /* одна в руке и две в запасе; две в руках и одна в запасе (брать нечего, но выход есть) */
  assert.deepEqual(PURE.bankPlan({...full, shovels: 1, digs: 3}, {cans: 0, shovels: 2}), {cans: 0, shovels: 1, dig: true});
  assert.deepEqual(PURE.bankPlan({...full, shovels: 2, digs: 3}, {cans: 0, shovels: 1}), {cans: 0, shovels: 0, dig: true});
  /* вместе не хватает: выхода нет */
  assert.equal(PURE.bankPlan({...full, digs: 4}, {cans: 0, shovels: 3}), null);
  assert.equal(PURE.bankPlan({...full, shovels: 2, digs: 4}, {cans: 0, shovels: 1}), null);
  assert.equal(PURE.bankPlan({...full, shovels: 2, digs: 3}, {cans: 0, shovels: 0}), null);
  /* раскопки целиком: после каждой выкопанной клетки расчёт повторяется, в руках никогда не больше двух, запас уходит ровно на нужное */
  for (const [hand0, bank0, digs0] of [[0, 3, 3], [1, 2, 3], [2, 1, 3], [0, 6, 5], [2, 2, 4]]) {
    let hand = hand0, bank = bank0, digs = digs0, steps = 0;
    while (digs > 0) {
      const s = {...full, shovels: hand, digs};
      if (!PURE.rescue(s)) {
        const plan = PURE.bankPlan(s, {cans: 0, shovels: bank});
        assert.ok(plan, JSON.stringify([hand0, bank0, digs0, s]));
        hand += plan.shovels; bank -= plan.shovels;
        if (!plan.dig) assert.ok(PURE.rescue({...s, shovels: hand}));
      }
      assert.ok(hand > 0 && hand <= PURE.SHOVEL_MAX && bank >= 0 && ++steps < 20, JSON.stringify([hand, bank, digs]));
      hand--; digs--;
    }
    assert.equal(hand + bank, hand0 + bank0 - digs0);
  }
});

test('запас в тупике: выбранный набор действительно даёт выход', () => {
  for (let digs = 1; digs <= 4; digs++) for (let c = 0; c <= 2; c++) for (let h = 0; h <= PURE.SHOVEL_MAX; h++) for (const hasEmpty of [true, false]) {
    const s = {cans: c, shovels: h, hasEmpty, digs}, p = PURE.bankPlan(s, {cans: 5, shovels: 3});
    if (p) assert.ok(PURE.rescue({...s, cans: c + p.cans, shovels: h + p.shovels}), JSON.stringify(s));
  }
});
