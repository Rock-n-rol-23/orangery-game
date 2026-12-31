/* Маленький статический сервер для проверки в браузере: node tools/serve.mjs <каталог> <порт> [--lan]
   Только для разработки, ничего не кэширует. По умолчанию слушает 127.0.0.1 (виден только с этого компьютера).
   С флагом --lan слушает все адреса: игру можно открыть с телефона в той же сети Wi-Fi по адресу, который сервер напечатает. */
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve, join, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {networkInterfaces} from 'node:os';

const here = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const lan = process.argv.includes('--lan');
const dir = resolve(here, args[0] || '.');
/* порт: сначала тот, что назначила среда запуска (PORT), затем аргумент */
const port = +process.env.PORT || +args[1] || 8767;
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.zip': 'application/zip'};

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(join(dir, path));
  if (file !== dir && !file.startsWith(dir + sep)) { res.writeHead(403).end('forbidden'); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store'}).end(body);
  } catch (e) {
    res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'}).end('not found');
  }
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`на этом компьютере: http://localhost:${port}`);
  if (lan) for (const list of Object.values(networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`с телефона в той же сети Wi-Fi: http://${a.address}:${port}`);
});
