/* GamePush: https://docs.gamepush.com/docs/get-start/getting-started/
   GAMEPUSH_PROJECT_ID=… GAMEPUSH_PUBLIC_TOKEN=… node tools/build-gamepush.mjs → dist/gamepush/index.html, dist/orangery-gamepush.zip
   --project-id=… --public-token=…   то же ключами (ключ главнее переменной)
   --dev                             ещё dist/gamepush-dev/ с макетом SDK
   --out=dist/x                      результат в dist/x
   Без идентификаторов архив называется orangery-gamepush-NO-ID.zip: проверять можно, загружать нельзя. */
import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const MIRRORS = ['https://gs.eponesh.com/sdk/game-score.js', 'https://s3.gamepush.com/files/gs/sdk/game-score.js',
  'https://s3-eu.gamepush.com/sdk/game-score.js', 'https://gamepush.com/sdk/game-score.js'];
export const STUB = {projectId: 'GAMEPUSH_PROJECT_ID_NOT_SET', publicToken: 'GAMEPUSH_PUBLIC_TOKEN_NOT_SET'};
const ENCODED = 'aHR0cHM6Ly9ncy5lcG9uZXNoLmNvbS9zZGsvZ2FtZS1zY29yZS5qcyxodHRwczovL3MzLmdhbWVwdXNoLmNvbS9maWxlcy9ncy9zZGsvZ2FtZS1zY29yZS5qcyxodHRwczovL3MzLWV1LmdhbWVwdXNoLmNvbS9zZGsvZ2FtZS1zY29yZS5qcyxodHRwczovL2dhbWVwdXNoLmNvbS9zZGsvZ2FtZS1zY29yZS5qcw==';
const SAMPLES = ['2782', 'xT3RpsJMXpKWHPrTWkv3VBeHJKvCBccT'];

export const loader = ({projectId, publicToken}) => '<script>((s,c,o,r,e)=>{var f=0,t={},p=0,m=r.length,w=[],j=u=>{if(f||t[u])return;f=1;t[u]=1;var d=c.createElement(o);d.async=1;d.src=u+e;d.onerror=()=>{f=0;n()};var a=c.getElementsByTagName(o)[0];a.parentNode.insertBefore(d,a)},n=()=>{for(var k=0;k<w.length;k++)if(!t[w[k]])return j(w[k])},q=()=>{++p>=m&&!f&&n()};r.forEach(u=>s.fetch(u,{method:"HEAD"}).then(x=>{x&&x.ok?(w.push(u),j(u)):q()}).catch(q));s.setTimeout(()=>{f||n()},5000)})(window,document,"script",atob("' + ENCODED + '").split(","),"?projectId=' + projectId + '&publicToken=' + publicToken + '&callback=onGPInit");</script>';

export function ids(argv = process.argv, env = process.env) {
  const pick = (key, name) => { const a = argv.find(v => v.startsWith('--' + key + '=')); return (a ? a.slice(key.length + 3) : env[name] || '').trim(); };
  const projectId = pick('project-id', 'GAMEPUSH_PROJECT_ID'), publicToken = pick('public-token', 'GAMEPUSH_PUBLIC_TOKEN');
  if (!projectId && !publicToken) return {...STUB, real: false};
  if (!projectId || !publicToken) throw new Error('нужны оба значения: GAMEPUSH_PROJECT_ID и GAMEPUSH_PUBLIC_TOKEN');
  if (!/^\d{1,12}$/.test(projectId)) throw new Error('GAMEPUSH_PROJECT_ID не похож на настоящий: нужны только цифры');
  if (!/^[A-Za-z0-9]{16,64}$/.test(publicToken)) throw new Error('GAMEPUSH_PUBLIC_TOKEN не похож на настоящий: нужны 16–64 латинские буквы и цифры');
  if (SAMPLES.includes(projectId) || SAMPLES.includes(publicToken)) throw new Error('это значения из примера в документации GamePush, а не ваши');
  return {projectId, publicToken, real: true};
}

function build() {
  if (Buffer.from(ENCODED, 'base64').toString() !== MIRRORS.join(',')) throw new Error('список зеркал SDK не совпадает с загрузчиком');
  const dev = process.argv.includes('--dev'), found = ids();
  const outArg = process.argv.find(a => a.startsWith('--out='));
  const DIST = (outArg ? outArg.slice('--out='.length) : 'dist').replace(/\/+$/, '') + '/';
  if (!/^dist\/([A-Za-z0-9._-]+\/)*$/.test(DIST) || DIST.includes('..')) throw new Error('--out: папка должна лежать внутри dist');
  const ZIP = found.real ? 'orangery-gamepush.zip' : 'orangery-gamepush-NO-ID.zip';

  const src = readFileSync(root + 'index.html', 'utf8'), shim = readFileSync(root + 'tools/sdk-gamepush.js', 'utf8');
  if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gamepush.js: внутри есть </script>, встраивать нельзя');
  const viewport = /(<meta name="viewport"[^>]*>)/, debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g;
  if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить переходник');
  if (src.split('</body>').length !== 2) throw new Error('в index.html должен быть один </body>: перед ним встаёт загрузчик SDK');
  if (src.search(debug) < 0) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
  const page = (head, tail) => src.replace(viewport, m => m + '\n' + head).replace('</body>', () => tail + '\n</body>');
  const out = page('<script>' + shim + '</script>', loader(found)).replace(debug, '');
  for (const bad of ['<debug>', '__orangery', 'build-check', 'orangery-build', 'mock-gamepush']) if (out.includes(bad)) throw new Error('в сборку для GamePush попало лишнее: ' + bad);

  for (const p of ['gamepush', 'orangery-gamepush.zip', 'orangery-gamepush-NO-ID.zip'].concat(dev ? ['gamepush-dev'] : [])) rmSync(root + DIST + p, {recursive: true, force: true});
  mkdirSync(root + DIST + 'gamepush', {recursive: true});
  writeFileSync(root + DIST + 'gamepush/index.html', out);
  execFileSync('zip', ['-j', '-X', '-q', root + DIST + ZIP, root + DIST + 'gamepush/index.html']);

  if (dev) {
    mkdirSync(root + DIST + 'gamepush-dev', {recursive: true});
    writeFileSync(root + DIST + 'gamepush-dev/index.html', page('<script src="sdk-gamepush.js"></script>', '<script src="mock-gamepush.js"></script>'));
    for (const f of ['sdk-gamepush.js', 'mock-gamepush.js']) copyFileSync(root + 'tools/' + f, root + DIST + 'gamepush-dev/' + f);
  }
  console.log('собрано: ' + DIST + 'gamepush/index.html, ' + DIST + ZIP + (dev ? ', ' + DIST + 'gamepush-dev/' : ''));
  if (!found.real) console.warn('ВНИМАНИЕ: идентификаторы GamePush не заданы, в сборке заглушки. Этот архив на площадку загружать НЕЛЬЗЯ.\n'
    + 'Возьмите ID проекта и публичный токен в панели GamePush и соберите заново: GAMEPUSH_PROJECT_ID=… GAMEPUSH_PUBLIC_TOKEN=… npm run build:gamepush');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) build();
