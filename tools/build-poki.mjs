/* Сборка «Оранжереи» для Poki.
   node tools/build-poki.mjs         → dist/poki/index.html и dist/orangery-poki.zip
   node tools/build-poki.mjs --dev   → ещё dist/poki-dev/ с макетом PokiSDK для проверки в браузере
   Исходный index.html не меняется. Скрипт SDK подключается тегом с адреса Poki, как требует площадка; переходник
   tools/sdk-poki.js встраивается в страницу. Других внешних запросов у игры нет: Poki их блокирует.
   Отметка тестовой сборки (tools/stamp.mjs) и служебные ручки сюда не попадают: если попали, сборка останавливается. */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const SDK = 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js', TITLE = 'Orangery';

const src = readFileSync(root + 'index.html', 'utf8'), shim = readFileSync(root + 'tools/sdk-poki.js', 'utf8');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-poki.js: внутри есть </script>, встраивать нельзя');

const viewport = /(<meta name="viewport"[^>]*>)/, title = /<title>[^<]*<\/title>/, debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g;
if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
if (!title.test(src)) throw new Error('в index.html нет title');
if (src.search(debug) < 0) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
/* вставка функцией: знаки «$» в коде переходника строка замены поняла бы по-своему */
const page = head => src.replace(viewport, m => m + '\n' + head).replace(title, () => '<title>' + TITLE + '</title>');
const out = page('<script src="' + SDK + '"></script>\n<script>' + shim + '</script>').replace(debug, '');
for (const bad of ['<debug>', '__orangery', 'build-check', 'orangery-build']) if (out.includes(bad)) throw new Error('в сборку для Poki попало лишнее: ' + bad);

for (const p of ['dist/poki', 'dist/poki-dev', 'dist/orangery-poki.zip']) rmSync(root + p, {recursive: true, force: true});
mkdirSync(root + 'dist/poki', {recursive: true});
writeFileSync(root + 'dist/poki/index.html', out);
/* -j: без каталогов, index.html в корне архива; -X: без служебных полей macOS */
execFileSync('zip', ['-j', '-X', '-q', root + 'dist/orangery-poki.zip', root + 'dist/poki/index.html']);

if (dev) {
  mkdirSync(root + 'dist/poki-dev', {recursive: true});
  writeFileSync(root + 'dist/poki-dev/index.html', page('<script src="mock-poki.js"></script>\n<script src="sdk-poki.js"></script>'));
  copyFileSync(root + 'tools/mock-poki.js', root + 'dist/poki-dev/mock-poki.js');
  copyFileSync(root + 'tools/sdk-poki.js', root + 'dist/poki-dev/sdk-poki.js');
}
console.log('собрано: dist/poki/index.html, dist/orangery-poki.zip' + (dev ? ', dist/poki-dev/' : ''));
