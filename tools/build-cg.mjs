/* Сборка «Оранжереи» для CrazyGames.
   node tools/build-cg.mjs         → dist/cg/index.html и dist/orangery-cg.zip
   node tools/build-cg.mjs --dev   → ещё dist/cg-dev/ с макетом SDK для проверки в браузере
   node tools/build-cg.mjs --basic → dist/cg-basic/index.html и dist/orangery-cg-basic.zip: сборка для первого этапа на площадке
                                     (Basic Launch). Реклама у игры на этом этапе выключена, поэтому в сборке нет кнопок за ролик
                                     и рекламы между забегами. Когда площадка включит рекламу, загружается обычная сборка
   Исходный index.html не меняется. В собранный файл вставляются тег SDK с адреса площадки (так требует CrazyGames) и переходник
   tools/sdk-cg.js. Сборку dist/cg можно открыть и на localhost: настоящий SDK там сам переходит в пробный режим
   (вместо рекламы надпись, вызовы видны в консоли). */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev'), basic = process.argv.includes('--basic');
const outArg = process.argv.find(a => a.startsWith('--out='));
const DIST = (outArg ? outArg.slice('--out='.length) : 'dist').replace(/\/+$/, '') + '/';
if (!/^dist\/([A-Za-z0-9._-]+\/)*$/.test(DIST) || DIST.includes('..')) throw new Error('--out: папка должна лежать внутри dist');
const name = basic ? 'cg-basic' : 'cg', zip = DIST + 'orangery-' + name + '.zip';
/* переходник читает это до запуска SDK: рекламы в игре нет */
const flag = basic ? '<script>window.ORANGERY_ADS=false;</script>\n' : '';
/* async: если сервер площадки не отвечает, страница не ждёт его, а рисует игру. onerror: переходник сразу узнаёт об отказе */
const SDK = '<script async src="https://sdk.crazygames.com/crazygames-sdk-v3.js" onerror="window.__cgFail=true"></script>';

const src = readFileSync(root + 'index.html', 'utf8'), shim = readFileSync(root + 'tools/sdk-cg.js', 'utf8');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-cg.js: внутри есть </script>, встраивать нельзя');

const viewport = /(<meta name="viewport"[^>]*>)/, title = /<title>[^<]*<\/title>/, debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g;
if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
if (!title.test(src)) throw new Error('в index.html нет title');
if (src.search(debug) < 0) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
/* вставка функцией: знаки «$» в коде строка замены поняла бы по-своему. Название английское: на площадке это основной язык */
const page = head => src.replace(viewport, m => m + '\n' + head).replace(title, '<title>Orangery</title>');
/* служебные ручки для проверки (window.__orangery) нужны только сборке с макетом */
const out = page(SDK + '\n' + flag + '<script>' + shim + '</script>').replace(debug, '');
/* отметка пробных страниц (tools/stamp.mjs) перезагружает игру по адресу ?build-check: на площадке ей не место */
for (const bad of ['build-check', 'orangery-build', '<debug>', '__orangery']) if (out.includes(bad)) throw new Error('в сборку попало лишнее: ' + bad);

/* убираются только свои прежние результаты: обычная сборка и сборка первого этапа лежат рядом и друг друга не трогают */
for (const p of [DIST + name, zip].concat(dev ? [DIST + 'cg-dev'] : [])) rmSync(root + p, {recursive: true, force: true});
mkdirSync(root + DIST + name, {recursive: true});
writeFileSync(root + DIST + name + '/index.html', out);
/* -j: без каталогов, index.html в корне архива; -X: без служебных полей macOS */
execFileSync('zip', ['-j', '-X', '-q', root + zip, root + DIST + name + '/index.html']);

if (dev) {
  mkdirSync(root + DIST + 'cg-dev', {recursive: true});
  writeFileSync(root + DIST + 'cg-dev/index.html', page('<script src="mock-cg.js"></script>\n' + flag + '<script src="sdk-cg.js"></script>'));
  copyFileSync(root + 'tools/mock-cg.js', root + DIST + 'cg-dev/mock-cg.js');
  copyFileSync(root + 'tools/sdk-cg.js', root + DIST + 'cg-dev/sdk-cg.js');
}
console.log('собрано: ' + DIST + name + '/index.html, ' + zip + (dev ? ', ' + DIST + 'cg-dev/' : ''));
