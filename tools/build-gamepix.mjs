import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const outArg = process.argv.find(a => a.startsWith('--out='));
const DIST = (outArg ? outArg.slice('--out='.length) : 'dist').replace(/\/+$/, '') + '/';
if (!/^dist\/([A-Za-z0-9._-]+\/)*$/.test(DIST) || DIST.includes('..')) throw new Error('--out: папка должна лежать внутри dist');
export const SDK_URL = 'https://integration.gamepix.com/sdk/v3/gamepix.sdk.js';
export const CONFIG = "<script>window.GamePixConfig = { lifecycle: 'manual' };</script>";
const TITLE = 'Orangery';

function build() {
  const src = readFileSync(root + 'index.html', 'utf8'), shim = readFileSync(root + 'tools/sdk-gamepix.js', 'utf8');
  if (/<\/script/i.test(shim)) throw new Error('tools/sdk-gamepix.js: внутри есть </script>, встраивать нельзя');

  const viewport = /(<meta name="viewport"[^>]*>)/, title = /<title>[^<]*<\/title>/, debug = /\/\*<debug>\*\/[\s\S]*?\/\*<\/debug>\*\//g;
  if (!viewport.test(src)) throw new Error('в index.html нет строки с meta viewport: некуда вставить SDK');
  if (!title.test(src)) throw new Error('в index.html нет title');
  if (src.search(debug) < 0) throw new Error('в index.html нет блока между /*<debug>*/ и /*</debug>*/');
  const page = head => src.replace(viewport, m => m + '\n' + CONFIG + '\n' + head).replace(title, () => '<title>' + TITLE + '</title>');
  const out = page('<script src="' + SDK_URL + '"></script>\n<script>' + shim + '</script>').replace(debug, '');
  for (const bad of ['<debug>', '__orangery', 'build-check', 'orangery-build']) if (out.includes(bad)) throw new Error('в сборку для GamePix попало лишнее: ' + bad);

  for (const p of [DIST + 'gamepix', DIST + 'gamepix-dev', DIST + 'orangery-gamepix.zip']) rmSync(root + p, {recursive: true, force: true});
  mkdirSync(root + DIST + 'gamepix', {recursive: true});
  writeFileSync(root + DIST + 'gamepix/index.html', out);
  execFileSync('zip', ['-j', '-X', '-q', root + DIST + 'orangery-gamepix.zip', root + DIST + 'gamepix/index.html']);

  if (dev) {
    mkdirSync(root + DIST + 'gamepix-dev', {recursive: true});
    writeFileSync(root + DIST + 'gamepix-dev/index.html', page('<script src="mock-gamepix.js"></script>\n<script src="sdk-gamepix.js"></script>'));
    for (const f of ['mock-gamepix.js', 'sdk-gamepix.js']) copyFileSync(root + 'tools/' + f, root + DIST + 'gamepix-dev/' + f);
  }
  console.log('собрано: ' + DIST + 'gamepix/index.html, ' + DIST + 'orangery-gamepix.zip' + (dev ? ', ' + DIST + 'gamepix-dev/' : ''));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) build();
