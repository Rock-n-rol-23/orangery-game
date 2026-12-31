import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stampPage} from '../tools/stamp.mjs';

const page = '<!DOCTYPE html><html><head><title>Оранжерея</title></head><body><p>игра</p></body></html>';

test('отметка сборки вписывается после title', () => {
  const out = stampPage(page, 'abc1234', '2026-11-22T19:39:13Z');
  assert.match(out, /<\/title>\n<meta name="orangery-build" content="abc1234 2026-11-22T19:39:13Z">/);
});

test('видимая метка и самообновление стоят перед </body>', () => {
  const out = stampPage(page, 'abc1234', '2026-11-22T19:39:13Z');
  const i = out.indexOf('id="orangery-build-label"'), j = out.indexOf('</body>');
  assert.ok(i > 0 && i < j, 'метка сборки перед </body>');
  assert.ok(out.includes("var cur='abc1234'"), 'самообновление знает свою сборку');
  assert.ok(out.includes("cache:'no-store'"), 'проверка идёт мимо кеша');
  assert.ok(out.includes('sessionStorage'), 'защита от бесконечной перезагрузки');
});

test('повторная отметка заменяет старую, а не добавляет вторую', () => {
  const once = stampPage(page, 'aaa1111', '2026-11-22T10:00:00Z');
  const twice = stampPage(once, 'bbb2222', '2026-11-22T11:00:00Z');
  assert.equal(twice.split('<meta name="orangery-build"').length - 1, 1);
  assert.equal(twice.split('id="orangery-build-label"').length - 1, 1);
  assert.equal(twice.split('/*orangery-update*/').length - 1, 1);
  assert.ok(twice.includes('bbb2222') && !twice.includes('aaa1111'));
});

test('без title или </body> выкладка останавливается', () => {
  assert.throws(() => stampPage('<html><body></body></html>', 'a', 'b'));
  assert.throws(() => stampPage('<html><head><title>x</title></head></html>', 'a', 'b'));
});
