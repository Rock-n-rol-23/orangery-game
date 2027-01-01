/* Сборка «Оранжереи» для Яндекс Игр.
   node tools/build-yandex.mjs         → dist/yandex/index.html и dist/orangery-yandex.zip
   node tools/build-yandex.mjs --dev   → ещё dist/yandex-dev/ с макетом SDK для проверки в браузере
   node tools/build-yandex.mjs --ym=12345678   → в сборку вписан номер счётчика Яндекс Метрики: события воронки уходят целями
                                                 (docs/analytics.md). Без флага игра никуда, кроме SDK площадки, не обращается
   Исходный index.html не меняется: подключение SDK есть только в собранной версии. */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const ymArg = process.argv.find(a => a.startsWith('--ym='));
const ym = ymArg ? ymArg.slice(5) : '';
if (ymArg && !/^[1-9]\d{4,11}$/.test(ym)) throw new Error('--ym: номер счётчика Метрики — только цифры, например --ym=12345678');
const SDK = '<script src="/sdk.js"></script>' + (ym ? '\n<script>window.ORANGERY_YM_ID=' + ym + ';</script>' : '');

const src = readFileSync(root + 'index.html', 'utf8');
const viewport = /(<meta name="viewport"[^>]*>)/;
if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
if (!/<title>[^<]*<\/title>/.test(src)) throw new Error('в index.html нет title');
const devOut = src.replace(viewport, m => m + '\n' + SDK).replace(/<title>[^<]*<\/title>/, '<title>Оранжерея</title>');
/* служебные ручки для проверки (window.__orangery) нужны только сборке с макетом: в архив для площадки они не идут */
const debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//;
if (!debug.test(devOut)) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
const out = devOut.replace(debug, '');

/* убираются только свои прежние результаты: рядом в dist лежат сборки для других площадок */
for (const p of ['dist/yandex', 'dist/yandex-dev', 'dist/orangery-yandex.zip']) rmSync(root + p, {recursive: true, force: true});
mkdirSync(root + 'dist/yandex', {recursive: true});
writeFileSync(root + 'dist/yandex/index.html', out);
/* -j: без каталогов, index.html в корне архива; -X: без служебных полей macOS */
execFileSync('zip', ['-j', '-X', '-q', root + 'dist/orangery-yandex.zip', root + 'dist/yandex/index.html']);

if (dev) {
  mkdirSync(root + 'dist/yandex-dev', {recursive: true});
  writeFileSync(root + 'dist/yandex-dev/index.html', devOut);
  copyFileSync(root + 'tools/mock-sdk.js', root + 'dist/yandex-dev/sdk.js');
}
console.log('собрано: dist/orangery-yandex.zip' + (dev ? ', dist/yandex-dev/' : ''));
