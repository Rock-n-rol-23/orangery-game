/* Сборка «Оранжереи» для «VK Игр».
   node tools/build-vk.mjs         → dist/vk/index.html и dist/orangery-vk.zip
   node tools/build-vk.mjs --dev   → ещё dist/vk-dev/ с макетом VK Bridge для проверки в браузере
                                     и стендом dist/vk-dev/host.html, где настоящая сборка стоит в рамке, как на vk.com
   Исходный index.html не меняется. В собранный файл встраиваются библиотека VK Bridge (tools/vendor, пакет
   @vkontakte/vk-bridge из npm, лицензия MIT) и переходник tools/sdk-vk.js: внешних запросов у игры по-прежнему нет. */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const outArg = process.argv.find(a => a.startsWith('--out='));
const DIST = (outArg ? outArg.slice('--out='.length) : 'dist').replace(/\/+$/, '') + '/';
if (!/^dist\/([A-Za-z0-9._-]+\/)*$/.test(DIST) || DIST.includes('..')) throw new Error('--out: папка должна лежать внутри dist');
/* библиотека лежит в репозитории как есть; сумма не даёт незаметно подменить файл */
const BRIDGE = 'tools/vendor/vk-bridge-3.1.0.min.js', BRIDGE_SHA = '715c31f8794386a5701786e67a3d9d244890ac43e34e7a16a871b0eaf3d01f97';

const src = readFileSync(root + 'index.html', 'utf8');
const bridge = readFileSync(root + BRIDGE, 'utf8'), shim = readFileSync(root + 'tools/sdk-vk.js', 'utf8');
if (createHash('sha256').update(bridge).digest('hex') !== BRIDGE_SHA) throw new Error(BRIDGE + ': сумма файла не совпала');
for (const [name, text] of [[BRIDGE, bridge], ['tools/sdk-vk.js', shim]]) if (/<\/script/i.test(text)) throw new Error(name + ': внутри есть </script>, встраивать нельзя');

const viewport = /(<meta name="viewport"[^>]*>)/, title = /<title>[^<]*<\/title>/, debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//;
if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
if (!title.test(src)) throw new Error('в index.html нет title');
if (!debug.test(src)) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
/* вставка функцией: в коде библиотеки встречаются знаки «$», которые строка замены поняла бы по-своему */
const page = head => src.replace(viewport, m => m + '\n' + head).replace(title, '<title>Оранжерея</title>');
/* служебные ручки для проверки (window.__orangery) нужны только сборке с макетом */
const out = page('<script>' + bridge + '</script>\n<script>' + shim + '</script>').replace(debug, '');

for (const p of [DIST + 'vk', DIST + 'vk-dev', DIST + 'orangery-vk.zip']) rmSync(root + p, {recursive: true, force: true});
mkdirSync(root + DIST + 'vk', {recursive: true});
writeFileSync(root + DIST + 'vk/index.html', out);
/* -j: без каталогов, index.html в корне архива; -X: без служебных полей macOS */
execFileSync('zip', ['-j', '-X', '-q', root + DIST + 'orangery-vk.zip', root + DIST + 'vk/index.html']);

if (dev) {
  mkdirSync(root + DIST + 'vk-dev', {recursive: true});
  writeFileSync(root + DIST + 'vk-dev/index.html', page('<script src="mock-vk.js"></script>\n<script src="sdk-vk.js"></script>'));
  copyFileSync(root + 'tools/mock-vk.js', root + DIST + 'vk-dev/mock-vk.js');
  copyFileSync(root + 'tools/sdk-vk.js', root + DIST + 'vk-dev/sdk-vk.js');
  /* стенд: настоящая сборка dist/vk в рамке, страница отвечает ей вместо vk.com */
  copyFileSync(root + 'tools/vk-host.html', root + DIST + 'vk-dev/host.html');
}
console.log('собрано: ' + DIST + 'vk/index.html, ' + DIST + 'orangery-vk.zip' + (dev ? ', ' + DIST + 'vk-dev/' : ''));
