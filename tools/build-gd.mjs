/* Сборка «Оранжереи» для GameDistribution.
   GD_GAME_ID=… node tools/build-gd.mjs      → dist/gd/index.html и dist/orangery-gd.zip
   node tools/build-gd.mjs --game-id=…       то же, идентификатор ключом (ключ главнее переменной)
   node tools/build-gd.mjs --dev             → ещё dist/gd-dev/ с макетом gdsdk для проверки в браузере
   node tools/build-gd.mjs --out=dist/x      результат кладётся в dist/x (так собирают тесты, чтобы не подменить готовый архив)
   Идентификатор игры выдаёт кабинет площадки. Без него сборка проходит с заглушкой: проверять можно, загружать нельзя;
   архив такой сборки называется orangery-gd-NO-ID.zip, чтобы его нельзя было принять за готовый.
   Исходный index.html не меняется. Встраиваются настройки GD_OPTIONS и переходник tools/sdk-gd.js; сам SDK по правилам
   площадки грузится с её адреса. Отметка тестовой сборки (tools/stamp.mjs) сюда не попадает. */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const SDK = 'https://html5.api.gamedistribution.com/main.min.js', TAG = 'gamedistribution-jssdk', STUB = 'GD_GAME_ID_NOT_SET';

const arg = process.argv.find(a => a.startsWith('--game-id='));
const given = (arg ? arg.slice('--game-id='.length) : process.env.GD_GAME_ID || '').trim();
if (given && !/^[a-z0-9-]{16,64}$/i.test(given)) throw new Error('идентификатор игры не похож на настоящий: нужны 16–64 латинские буквы, цифры или дефисы');
const id = given || STUB;
const outArg = process.argv.find(a => a.startsWith('--out='));
const DIST = (outArg ? outArg.slice('--out='.length) : 'dist').replace(/\/+$/, '') + '/';
if (!/^dist\/([A-Za-z0-9._-]+\/)*$/.test(DIST) || DIST.includes('..')) throw new Error('--out: папка должна лежать внутри dist');
const ZIP = given ? 'orangery-gd.zip' : 'orangery-gd-NO-ID.zip';

const src = readFileSync(root + 'index.html', 'utf8'), shim = readFileSync(root + 'tools/sdk-gd.js', 'utf8');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gd.js: внутри есть </script>, встраивать нельзя');

const viewport = /(<meta name="viewport"[^>]*>)/, title = /<title>[^<]*<\/title>/, debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g;
if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
if (!title.test(src)) throw new Error('в index.html нет title');
if (src.search(debug) < 0) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');

/* порядок: настройки, переходник (он дописывает в них onEvent), затем SDK. async: недоступный адрес площадки не задержит игру */
const options = '<script>window.GD_OPTIONS=' + JSON.stringify({gameId: id, advertisementSettings: {autoplay: false}}) + ';</script>';
const page = (shimTag, sdkSrc) => src
  .replace(viewport, m => [m, options, shimTag, `<script async id="${TAG}" src="${sdkSrc}"></script>`].join('\n'))
  .replace(title, '<title>Orangery</title>');
const out = page('<script>' + shim + '</script>', SDK).replace(debug, '');
for (const bad of ['__orangery', '/*<debug>*/', 'build-check', 'orangery-build']) if (out.includes(bad)) throw new Error('в сборку попало служебное: ' + bad);

/* убираются только свои прежние результаты, оба имени архива: рядом с dist/gd лежит архив именно этой сборки */
for (const p of ['gd', 'orangery-gd.zip', 'orangery-gd-NO-ID.zip'].concat(dev ? ['gd-dev'] : [])) rmSync(root + DIST + p, {recursive: true, force: true});
mkdirSync(root + DIST + 'gd', {recursive: true});
writeFileSync(root + DIST + 'gd/index.html', out);
/* -j: без каталогов, index.html в корне архива; -X: без служебных полей macOS */
execFileSync('zip', ['-j', '-X', '-q', root + DIST + ZIP, root + DIST + 'gd/index.html']);

if (dev) {
  mkdirSync(root + DIST + 'gd-dev', {recursive: true});
  writeFileSync(root + DIST + 'gd-dev/index.html', page('<script src="sdk-gd.js"></script>', 'mock-gd.js'));
  for (const f of ['sdk-gd.js', 'mock-gd.js']) copyFileSync(root + 'tools/' + f, root + DIST + 'gd-dev/' + f);
}
console.log('собрано: ' + DIST + 'gd/index.html, ' + DIST + ZIP + (dev ? ', ' + DIST + 'gd-dev/' : ''));
if (!given) console.warn('ВНИМАНИЕ: идентификатор игры не задан, в сборке заглушка. Этот архив на площадку загружать НЕЛЬЗЯ.\n'
  + 'Возьмите идентификатор в кабинете GameDistribution и соберите заново: GD_GAME_ID=… npm run build:gd');
