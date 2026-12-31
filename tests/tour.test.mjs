import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PURE} from './pure.mjs';

/* телефон: колонка 390 единиц, подсказка 318×158 всегда по центру (область по ширине сужена до 28…362) */
const phone = {x0: 28, x1: 362, y0: 0, y1: 844};
const shortPhone = {x0: 28, x1: 362, y0: 118, y1: 810};
/* десктоп, окно уже 1,72 высоты: видно ровно 820 единиц по ширине */
const desk = {x0: -215, x1: 605, y0: 152, y1: 628};
const W = 318, H = 158;
const cover = (p, w, h, hole) => {
  const ox = Math.min(p.x + w, hole.x + hole.w) - Math.max(p.x, hole.x), oy = Math.min(p.y + h, hole.y + hole.h) - Math.max(p.y, hole.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
};
const inside = (p, w, h, v) => p.x >= v.x0 && p.x + w <= v.x1 && p.y >= v.y0 && p.y + h <= v.y1;

test('подсказка: под разделом, если там есть место', () => {
  const hole = {x: 13, y: 4, w: 120, h: 46};
  const p = PURE.tourPlace(hole, W, H, phone, false);
  assert.deepEqual(p, {x: 36, y: 62});
});

test('подсказка: над разделом, если под ним места нет', () => {
  const tray = {x: 13, y: 654, w: 364, h: 120};
  const p = PURE.tourPlace(tray, W, H, phone, false);
  assert.equal(p.y, 654 - 12 - H);
  assert.equal(cover(p, W, H, tray), 0);
});

test('подсказка: грядка на низком телефоне не закрыта и подсказка видна целиком', () => {
  const field = {x: 13, y: 248, w: 364, h: 364};
  const p = PURE.tourPlace(field, W, H, shortPhone, false);
  assert.equal(cover(p, W, H, field), 0);
  assert.ok(inside(p, W, H, shortPhone));
});

test('подсказка: на телефоне всегда по центру колонки', () => {
  for (const hole of [{x: 13, y: 4, w: 120, h: 46}, {x: 262, y: 5, w: 112, h: 44}, {x: 140, y: 40, w: 110, h: 64}])
    assert.equal(PURE.tourPlace(hole, W, H, phone, false).x, 36);
});

test('подсказка: на десктопе грядку не закрывает, встаёт сбоку', () => {
  const field = {x: 13, y: 248, w: 364, h: 364}, w = 204, h = 130;
  const p = PURE.tourPlace(field, w, h, desk, true);
  assert.equal(cover(p, w, h, field), 0);
  assert.ok(inside(p, w, h, desk));
});

test('подсказка: если раздел закрыт при любом положении, берётся наименьшее перекрытие и подсказка остаётся в окне', () => {
  const big = {x: -200, y: 160, w: 790, h: 460}, w = 204, h = 130;
  const p = PURE.tourPlace(big, w, h, desk, true);
  assert.ok(inside(p, w, h, desk));
});

test('подсказка: окно меньше подсказки не ломает расчёт', () => {
  const p = PURE.tourPlace({x: 0, y: 0, w: 50, h: 50}, 318, 158, {x0: 0, x1: 200, y0: 0, y1: 100}, true);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test('подсвеченный раздел: поле вокруг, но не дальше видимой области', () => {
  assert.deepEqual(PURE.tourHole({x: 21, y: 256, w: 348, h: 348}, 8, {x0: 0, x1: 390, y0: 0, y1: 844}), {x: 13, y: 248, w: 364, h: 364});
  assert.deepEqual(PURE.tourHole({x: 100, y: 300, w: 40, h: 40}, 8, desk), {x: 92, y: 292, w: 56, h: 56});
  const cut = PURE.tourHole({x: 21, y: 100, w: 104, h: 30}, 8, {x0: 0, x1: 390, y0: 118, y1: 810});
  assert.equal(cut.y, 120);
  assert.equal(cut.y + cut.h, 138);
});

test('перенос по словам: строки не шире предела, слова целые', () => {
  const m = s => s.length * 10;
  assert.deepEqual(PURE.wrap('раз два три четыре', 80, m), ['раз два', 'три', 'четыре']);
  assert.deepEqual(PURE.wrap('короткая', 200, m), ['короткая']);
  assert.deepEqual(PURE.wrap('оченьдлинноесловобезпробелов и ещё', 100, m), ['оченьдлинноесловобезпробелов', 'и ещё']);
  assert.deepEqual(PURE.wrap('', 100, m), []);
});

test('перенос по словам: неразрывный пробел не рвётся', () => {
  const m = s => s.length * 10;
  assert.deepEqual(PURE.wrap('слово и\u00A0ещё слово', 100, m), ['слово', 'и\u00A0ещё', 'слово']);
});


test('перенос по словам: перевод строки сохраняется, каждая часть переносится отдельно', () => {
  const m = s => s.length * 10;
  assert.deepEqual(PURE.wrap('раз два\nтри', 200, m), ['раз два', 'три']);
  assert.deepEqual(PURE.wrap('раз два три\nчетыре', 80, m), ['раз два', 'три', 'четыре']);
});

test('перенос по словам: строки выравниваются, последняя не остаётся одним словом', () => {
  const m = s => s.length * 10;
  /* жадный перенос дал бы «на каждой в игре появляется» и «новое» */
  assert.deepEqual(PURE.wrap('на каждой в игре появляется новое', 280, m), ['на каждой в игре', 'появляется новое']);
  for (const l of PURE.wrap('один два три четыре пять шесть семь', 150, m)) assert.ok(m(l) <= 150);
});
