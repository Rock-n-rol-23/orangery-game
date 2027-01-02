import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {testOut} from './build-out.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = testOut('build-test-');

test('сборка добавляет SDK один раз и не трогает исходник', () => {
  execFileSync('node', ['tools/build-yandex.mjs', '--dev', '--out=' + OUT], {cwd: root});
  const out = readFileSync(root + OUT + 'yandex/index.html', 'utf8');
  assert.equal(out.split('<script src="/sdk.js"></script>').length - 1, 1);
  assert.ok(out.indexOf('/sdk.js') < out.indexOf('(function(){'));
  assert.ok(!readFileSync(root + 'index.html', 'utf8').includes('/sdk.js'));
  assert.ok(existsSync(root + OUT + 'yandex-dev/sdk.js'));
});

test('в архиве index.html лежит в корне и больше ничего', () => {
  const list = execFileSync('unzip', ['-Z1', root + OUT + 'orangery-yandex.zip']).toString().trim().split('\n');
  assert.deepEqual(list, ['index.html']);
});

test('опубликованная страница называется «Оранжерея»', () => {
  const out = readFileSync(root + OUT + 'yandex/index.html', 'utf8');
  assert.ok(out.includes('<title>Оранжерея</title>'));
});

test('служебные ручки для проверки не попадают в архив, но остаются в сборке с макетом', () => {
  assert.ok(!readFileSync(root + OUT + 'yandex/index.html', 'utf8').includes('__orangery'));
  assert.ok(readFileSync(root + OUT + 'yandex-dev/index.html', 'utf8').includes('window.__orangery='));
  assert.ok(readFileSync(root + 'index.html', 'utf8').includes('window.__orangery='));
});

test('строгий режим включён: директива стоит первой в скрипте игры', () => {
  const src = readFileSync(root + 'index.html', 'utf8');
  assert.match(src, /<script>\s*\(function\(\)\{\s*'use strict';/);
});

test('сборка для VK: библиотека и переходник встроены, внешних скриптов и служебных ручек нет', () => {
  execFileSync('node', ['tools/build-vk.mjs', '--dev', '--out=' + OUT], {cwd: root});
  const out = readFileSync(root + OUT + 'vk/index.html', 'utf8');
  assert.ok(out.includes('window.vkBridge=window.vkConnect='), 'библиотека VK Bridge на месте');
  assert.ok(out.includes("send('VKWebAppInit'"), 'переходник на месте');
  assert.ok(out.indexOf("send('VKWebAppInit'") < out.indexOf('const PF=(()=>{'), 'переходник стоит раньше игры');
  assert.ok(out.indexOf('window.vkBridge=window.vkConnect=') < out.indexOf("send('VKWebAppInit'"), 'библиотека стоит раньше переходника');
  assert.ok(!/<script[^>]+src=/.test(out), 'внешних скриптов нет');
  assert.ok(!out.includes('__orangery') && !out.includes('/sdk.js') && !out.includes('mock-vk'));
  assert.ok(out.includes('<title>Оранжерея</title>'));
  assert.deepEqual(execFileSync('unzip', ['-Z1', root + OUT + 'orangery-vk.zip']).toString().trim().split('\n'), ['index.html']);
  const devOut = readFileSync(root + OUT + 'vk-dev/index.html', 'utf8');
  assert.ok(devOut.includes('<script src="mock-vk.js"></script>\n<script src="sdk-vk.js"></script>') && devOut.includes('window.__orangery='));
  assert.ok(existsSync(root + OUT + 'vk-dev/mock-vk.js') && existsSync(root + OUT + 'vk-dev/sdk-vk.js'));
});

test('сборки для разных площадок не стирают друг друга', () => {
  execFileSync('node', ['tools/build-vk.mjs', '--out=' + OUT], {cwd: root});
  execFileSync('node', ['tools/build-yandex.mjs', '--out=' + OUT], {cwd: root});
  assert.ok(existsSync(root + OUT + 'vk/index.html') && existsSync(root + OUT + 'orangery-vk.zip'));
  execFileSync('node', ['tools/build-vk.mjs', '--dev', '--out=' + OUT], {cwd: root});
  assert.ok(existsSync(root + OUT + 'yandex/index.html') && existsSync(root + OUT + 'orangery-yandex.zip'));
  execFileSync('node', ['tools/build-yandex.mjs', '--dev', '--out=' + OUT], {cwd: root});
});

test('счётчик Метрики попадает в сборку только по флагу --ym и только числом', () => {
  const plain = readFileSync(root + OUT + 'yandex/index.html', 'utf8');
  assert.ok(!plain.includes('ORANGERY_YM_ID=') && plain.includes('window.ORANGERY_YM_ID'), 'без флага номера нет, а игра умеет его читать');
  assert.throws(() => execFileSync('node', ['tools/build-yandex.mjs', '--ym=abc<script>', '--out=' + OUT], {cwd: root, stdio: 'pipe'}));
  assert.throws(() => execFileSync('node', ['tools/build-yandex.mjs', '--ym=', '--out=' + OUT], {cwd: root, stdio: 'pipe'}));
  execFileSync('node', ['tools/build-yandex.mjs', '--dev', '--ym=12345678', '--out=' + OUT], {cwd: root});
  const out = readFileSync(root + OUT + 'yandex/index.html', 'utf8');
  assert.equal(out.split('<script>window.ORANGERY_YM_ID=12345678;</script>').length - 1, 1);
  assert.ok(out.indexOf('ORANGERY_YM_ID=12345678') < out.indexOf('(function(){'), 'номер задан раньше кода игры');
  /* следующая обычная сборка снова без номера */
  execFileSync('node', ['tools/build-yandex.mjs', '--dev', '--out=' + OUT], {cwd: root});
  assert.ok(!readFileSync(root + OUT + 'yandex/index.html', 'utf8').includes('ORANGERY_YM_ID='));
});
