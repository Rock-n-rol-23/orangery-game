import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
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

  for (const p of ['dist/gamepix', 'dist/gamepix-dev', 'dist/orangery-gamepix.zip']) rmSync(root + p, {recursive: true, force: true});
  mkdirSync(root + 'dist/gamepix', {recursive: true});
  writeFileSync(root + 'dist/gamepix/index.html', out);
  execFileSync('zip', ['-j', '-X', '-q', root + 'dist/orangery-gamepix.zip', root + 'dist/gamepix/index.html']);

  if (dev) {
    mkdirSync(root + 'dist/gamepix-dev', {recursive: true});
    writeFileSync(root + 'dist/gamepix-dev/index.html', page('<script src="mock-gamepix.js"></script>\n<script src="sdk-gamepix.js"></script>'));
    for (const f of ['mock-gamepix.js', 'sdk-gamepix.js']) copyFileSync(root + 'tools/' + f, root + 'dist/gamepix-dev/' + f);
  }
  console.log('собрано: dist/gamepix/index.html, dist/orangery-gamepix.zip' + (dev ? ', dist/gamepix-dev/' : ''));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) build();
