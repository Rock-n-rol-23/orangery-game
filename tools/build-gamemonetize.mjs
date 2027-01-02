import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const SDK = 'https://api.gamemonetize.com/sdk.js', TAG = 'gamemonetize-sdk', STUB = 'GAMEMONETIZE_GAME_ID_NOT_SET', NAME = 'gamemonetize';

const arg = process.argv.find(a => a.startsWith('--game-id='));
const given = (arg ? arg.slice('--game-id='.length) : process.env.GAMEMONETIZE_GAME_ID || '').trim();
if (given && !/^[A-Za-z0-9_-]{1,64}$/.test(given)) throw new Error('идентификатор игры GameMonetize: только латинские буквы, цифры, дефис и подчёркивание, до 64 знаков');
const outArg = process.argv.find(a => a.startsWith('--out='));
const DIST = (outArg ? outArg.slice('--out='.length) : 'dist').replace(/\/+$/, '') + '/';
if (!/^dist\/([A-Za-z0-9._-]+\/)*$/.test(DIST) || DIST.includes('..')) throw new Error('--out: папка должна лежать внутри dist');
const ZIPS = ['orangery-' + NAME + '.zip', 'orangery-' + NAME + '-NO-ID.zip'], ZIP = ZIPS[given ? 0 : 1];

const src = readFileSync(root + 'index.html', 'utf8'), shim = readFileSync(root + 'tools/sdk-' + NAME + '.js', 'utf8');
if (/<\/script/i.test(shim)) throw new Error('tools/sdk-' + NAME + '.js: внутри есть </script>, встраивать нельзя');

const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
const loader = url => '<script>(function(d,s,id){var js,fjs=d.getElementsByTagName(s)[0];if(d.getElementById(id))return;js=d.createElement(s);js.id=id;js.src=' + json(url)
  + ';fjs.parentNode.insertBefore(js,fjs);}(document,"script",' + json(TAG) + '));</script>';
const options = '<script>window.SDK_OPTIONS=' + json({gameId: given || STUB, autoAd: false}) + ';</script>';
const EDITS = [
  [/(<meta name="viewport"[^>]*>)/, (shimTag, sdkSrc) => m => [m, options, shimTag, loader(sdkSrc)].join('\n')],
  [/<html lang="ru">/, () => () => '<html lang="en">'],
  [/<title>[^<]*<\/title>/, () => () => '<title>Orangery</title>'],
  [/try\{s\.nav=navigator\.language\|\|\(navigator\.languages\|\|\[\]\)\[0\]\|\|null;\}catch\(e\)\{\}/, () => () => "s.nav='en';"],
  [/q\.src='https:\/\/mc\.yandex\.ru\/metrika\/tag\.js';/, () => () => "q.src='';"],
  [/title:'Orangery: Garden Merge'/, () => () => "title:'Orangery'"]
];
const debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g;
for (const [re] of EDITS) if (!re.test(src)) throw new Error('index.html изменился: не найдено место ' + re.source);
if (src.search(debug) < 0) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
const page = (shimTag, sdkSrc) => EDITS.reduce((html, [re, by]) => html.replace(re, by(shimTag, sdkSrc)), src);

const out = page('<script>' + shim.replace(/^\/\*[\s\S]*?\*\/\s*/, '') + '</script>', SDK).replace(debug, '');
for (const bad of ['__orangery', '/*<debug>*/', 'build-check', 'orangery-build', 'mock-', 'GD_OPTIONS', 'gdsdk', 'PokiSDK', 'GamePix', 'CrazyGames', 'vkBridge', 'vk-bridge', 'src="/sdk.js"', 'ORANGERY_YM_ID=']) {
  if (out.includes(bad)) throw new Error('в сборку для GameMonetize попало лишнее: ' + bad);
}
const foreign = (out.match(/(?:https?:|wss?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`<>)]*/gi) || []).filter(u => u !== SDK && !u.startsWith('http://www.w3.org/'));
if (foreign.length) throw new Error('в сборке для GameMonetize чужой адрес: ' + foreign.join(', '));
if (out.split(SDK).length !== 2) throw new Error('адрес SDK должен встречаться в сборке один раз');

for (const p of [NAME, ...ZIPS].concat(dev ? [NAME + '-dev'] : [])) rmSync(root + DIST + p, {recursive: true, force: true});
mkdirSync(root + DIST + NAME, {recursive: true});
writeFileSync(root + DIST + NAME + '/index.html', out);
execFileSync('zip', ['-j', '-X', '-q', root + DIST + ZIP, root + DIST + NAME + '/index.html']);

if (dev) {
  mkdirSync(root + DIST + NAME + '-dev', {recursive: true});
  writeFileSync(root + DIST + NAME + '-dev/index.html', page('<script src="sdk-' + NAME + '.js"></script>', 'mock-' + NAME + '.js'));
  for (const f of ['sdk-' + NAME + '.js', 'mock-' + NAME + '.js']) copyFileSync(root + 'tools/' + f, root + DIST + NAME + '-dev/' + f);
}
console.log('собрано: ' + DIST + NAME + '/index.html, ' + DIST + ZIP + (dev ? ', ' + DIST + NAME + '-dev/' : ''));
if (!given) console.warn('ВНИМАНИЕ: идентификатор игры не задан, в сборке заглушка. Этот архив на площадку загружать НЕЛЬЗЯ.\n'
  + 'Возьмите Game ID в кабинете GameMonetize и соберите заново: GAMEMONETIZE_GAME_ID=… npm run build:gamemonetize');
