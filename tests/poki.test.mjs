import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PURE} from './pure.mjs';
import {testOut} from './build-out.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-poki.js');
const make = globalThis.__pokiShim;
const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = testOut('poki-test-');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const never = () => new Promise(() => {});

/* поддельный PokiSDK: журнал вызовов и настраиваемые ответы.
   ad(onStart): что делает реклама; по умолчанию открывается и заканчивается успехом */
function fake(o = {}) {
  const log = [];
  const put = name => (...a) => { log.push(a.length ? [name, ...a].join(':') : name); };
  const ad = name => async onStart => { log.push(name); return (o.ad || (async s => { s(); await sleep(5); return name === 'rewardedBreak' ? true : undefined; }))(onStart); };
  return {
    log, init: () => { log.push('init'); return (o.init || (() => Promise.resolve()))(); },
    getLanguage: () => o.lang || 'en', gameLoadingFinished: put('loaded'), gameplayStart: put('start'), gameplayStop: put('stop'), measure: put('measure'),
    commercialBreak: ad('commercialBreak'), rewardedBreak: ad('rewardedBreak')
  };
}
const FAST = {init: 60, softFull: 40, softRew: 40, hard: 100, limit: 200, flip: 0};
/* страница: win ловит события игры и звука, doc — первый ввод */
function rig(o, opt) {
  const p = fake(o), win = new EventTarget(), doc = new EventTarget(), mutes = [];
  win.addEventListener('orangery:mute', e => { mutes.push(e.detail.on); p.log.push(e.detail.on ? 'mute' : 'unmute'); });
  const shim = make(p, Object.assign({win, doc}, FAST, opt));
  return {p, win, doc, mutes, shim, log: p.log,
    touch: () => doc.dispatchEvent(new Event('pointerdown')),
    game: (name, d) => win.dispatchEvent(new CustomEvent('orangery:event', {detail: {name, ...d}}))};
}
async function boot(o, opt) { const r = rig(o, opt); r.sdk = await r.shim.init(); r.gp = r.sdk.features.GameplayAPI; return r; }
/* показ рекламы → события в порядке прихода */
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError() { ev.push('error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});
const FULL = 'showFullscreenAdv', REW = 'showRewardedVideo';

test('запуск: init один раз, язык от площадки, готовность один раз', async () => {
  const r = await boot({lang: 'pt'});
  assert.equal(await r.shim.init(), r.sdk);
  assert.equal(r.sdk.environment.i18n.lang, 'pt');
  r.sdk.features.LoadingAPI.ready(); r.sdk.features.LoadingAPI.ready();
  assert.deepEqual(r.log, ['init', 'loaded']);
});

test('запуск отклонён, сорвался или молчит: игра пойдёт без площадки', async () => {
  await assert.rejects(rig({init: () => Promise.reject(new Error('x'))}).shim.init());
  await assert.rejects(rig({init: () => { throw new Error('x'); }}).shim.init());
  const t = Date.now();
  await assert.rejects(rig({init: never}).shim.init());
  assert.ok(Date.now() - t >= 50 && Date.now() - t < 1000);
});

test('блокировщик не пустил основную часть SDK: отказ сразу, а не по сроку', async () => {
  const fail = (win, src) => { const e = new Event('error'); Object.defineProperty(e, 'target', {value: {src}}); win.dispatchEvent(e); };
  const core = 'https://game-cdn.poki.com/scripts/abc/poki-sdk-core-abc.js';
  const r = rig({init: never}, {init: 60000}), p = r.shim.init();
  fail(r.win, 'https://example.com/pic.png');
  fail(r.win, core);
  await assert.rejects(p, /не загрузился/);
  const early = rig({init: never}, {init: 60000});
  fail(early.win, core);
  await assert.rejects(early.shim.init(), /не загрузился/);
});

test('без площадки переходник молчит', async () => {
  const r = rig({init: () => Promise.reject(new Error('x'))});
  r.game('game_start');
  await assert.rejects(r.shim.init());
  r.touch(); r.game('lotus_made');
  assert.deepEqual(r.log, ['init']);
});

test('облако: запись пустая и сразу, местное сохранение после слияния то же', async () => {
  const r = await boot(), player = await r.sdk.getPlayer({scopes: false});
  const d = await player.getData();
  assert.equal(d, null);
  assert.equal(PURE.foreign(d), false);
  await player.setData({v: 1}, true);
  const rec = PURE.mergeSaves({v: 1, ts: 5, best: 900, herb: {c: {}, n: []}, daily: null, streak: null, hist: [], run: null, mode: 'free', tut: true, seen: [2], hints: []}, null);
  assert.equal(rec.best, 900);
  assert.deepEqual(PURE.mergeSaves(rec, d), rec);
  assert.deepEqual(r.log, ['init']);
});

test('gameplayStart ждёт первого ввода, одинаковые события подряд не уходят', async () => {
  const r = await boot();
  r.gp.stop(); r.gp.start(); r.gp.start();
  assert.deepEqual(r.log, ['init']);
  r.touch(); r.touch(); r.gp.start();
  assert.deepEqual(r.log, ['init', 'start']);
  r.gp.stop(); r.gp.stop();
  assert.deepEqual(r.log, ['init', 'start', 'stop']);
});

test('частое переключение: между gameplayStop и gameplayStart есть пауза, лишние пары не уходят', async () => {
  const r = await boot({}, {flip: 40});
  r.touch(); r.gp.start(); r.gp.stop(); r.gp.start();
  assert.deepEqual(r.log, ['init', 'start', 'stop']);
  r.gp.stop(); r.gp.start();
  await sleep(80);
  assert.deepEqual(r.log, ['init', 'start', 'stop', 'start']);
});

test('реклама между забегами показана', async () => {
  const r = await boot();
  assert.deepEqual(await show(r.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(r.log, ['init', 'mute', 'commercialBreak', 'unmute']);
});

test('реклама между забегами не показана или сорвалась: открытия нет', async () => {
  for (const ad of [async () => undefined, async () => { throw new Error('x'); }]) {
    const r = await boot({ad});
    assert.deepEqual(await show(r.sdk, FULL), ['error', 'close:false']);
    await sleep(5);
    assert.deepEqual(r.mutes, [true, false]);
  }
});

test('ролик за награду: награда раньше закрытия и только при true', async () => {
  assert.deepEqual(await show((await boot()).sdk, REW), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(await show((await boot({ad: async s => { s(); return false; }})).sdk, REW), ['open', 'close:false']);
  assert.deepEqual(await show((await boot({ad: async () => false})).sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await show((await boot({ad: async () => { throw new Error('x'); }})).sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await show((await boot({ad: async s => { s(); throw new Error('x'); }})).sdk, REW), ['open', 'close:false']);
});

test('во время рекламы события не уходят, после неё игра снова идёт', async () => {
  const r = await boot({ad: async s => { s(); await sleep(20); return true; }});
  r.touch(); r.gp.start();
  await new Promise(res => r.sdk.adv[REW]({callbacks: {
    onOpen() { r.gp.stop(); r.game('lotus_made'); r.gp.start(); r.gp.stop(); }, onClose() { r.gp.start(); res(); }
  }}));
  await sleep(10);
  assert.deepEqual(r.log, ['init', 'start', 'stop', 'mute', 'rewardedBreak', 'unmute', 'start', 'measure:plant:lotus:made']);
});

test('реклама молчит: звук и события возвращаются, отказ приходит позже, следующая реклама возможна', async () => {
  let n = 0;
  const r = await boot({ad: s => n++ ? (s(), Promise.resolve()) : never()});
  r.touch(); r.gp.start();
  const ev = [], done = show(r.sdk, FULL, ev);
  assert.deepEqual(await show(r.sdk, REW), ['error', 'close:false'], 'вторая реклама, пока первая в пути, не запрашивается');
  assert.equal(n, 1);
  await sleep(65);
  assert.deepEqual(ev, []);
  assert.deepEqual(r.log, ['init', 'start', 'stop', 'mute', 'commercialBreak', 'unmute', 'start']);
  assert.deepEqual(await done, ['error', 'close:false']);
  assert.deepEqual(await show(r.sdk, FULL), ['open', 'close:true']);
});

test('реклама открылась поздно, но до отказа: пауза и награда доходят до игры', async () => {
  const r = await boot({ad: async s => { await sleep(60); s(); await sleep(5); return true; }});
  assert.deepEqual(await show(r.sdk, REW), ['open', 'rewarded', 'close:true']);
  await sleep(5);
  assert.deepEqual(r.mutes, [true, false, true, false]);
});

test('реклама открылась после срока, когда игра уже идёт: площадка слышит gameplayStop до неё и gameplayStart после', async () => {
  /* площадка сообщает об открытии вызовом s(): gameplayStop уходит прямо в нём, до того как ролик пошёл */
  const r = await boot({ad: async s => { await sleep(70); s(); r.log.push('AD-PLAYS'); await sleep(10); r.log.push('AD-END'); return true; }});
  r.touch(); r.gp.start();
  const shown = show(r.sdk, REW);
  await sleep(55);
  assert.deepEqual(r.log.filter(x => /start|stop|Break|AD/.test(x)), ['start', 'stop', 'rewardedBreak', 'start'], 'срок вышел: игра отпущена и идёт');
  assert.deepEqual(await shown, ['open', 'rewarded', 'close:true']);
  await sleep(10);
  assert.deepEqual(r.log.filter(x => /start|stop|Break|AD/.test(x)), ['start', 'stop', 'rewardedBreak', 'start', 'stop', 'AD-PLAYS', 'AD-END', 'start']);
});

test('реклама открылась после отказа: игра встаёт на паузу и возвращается', async () => {
  const r = await boot({ad: async s => { await sleep(150); s(); await sleep(20); return true; }}), ev = [];
  r.sdk.on('game_api_pause', () => ev.push('pause')); r.sdk.on('game_api_resume', () => ev.push('resume'));
  assert.deepEqual(await show(r.sdk, REW, ev), ['error', 'close:false']);
  await sleep(120);
  assert.deepEqual(ev, ['error', 'close:false', 'pause', 'resume']);
  assert.equal(r.mutes.at(-1), false);
});

test('реклама открылась и не закончилась: игра отпускается по пределу', async () => {
  const r = await boot({ad: s => { s(); return never(); }}, {limit: 50});
  assert.deepEqual(await show(r.sdk, REW), ['open', 'close:false']);
  await sleep(5);
  assert.deepEqual(r.mutes, [true, false]);
});

test('воронка: события ждут запуска и уходят в measure, реклама не дублируется', async () => {
  const r = rig();
  r.game('game_start'); r.game('tut_step', {step: 1});
  assert.deepEqual(r.log, []);
  await r.shim.init();
  r.game('tut_step', {step: 2}); r.game('tut_done'); r.game('stage_up', {stage: 3}); r.game('daily_done', {medal: 2});
  r.game('ad_interstitial', {shown: true}); r.game('ad_rewarded', {tool: 'лейка/can', outcome: 'closed'}); r.game('toString'); r.game('run_over', {score: 1, moves: 2, stage: 4, record: true});
  const m = r.log.filter(x => x.startsWith('measure:')).map(x => x.slice(8));
  assert.deepEqual(m, ['game:run:started', 'tutorial:all:start', 'tutorial:step-1:reached', 'tutorial:step-2:reached', 'tutorial:all:complete', 'stage:3:reached',
    'daily:task:complete', 'daily:medal-2:earned', 'rewarded:------can:interact', 'game:run:over', 'run-over:stage-4:reached', 'game:record:new']);
  assert.ok(m.every(x => x.split(/\d+/).length - 1 <= 2));
});

test('стрелки, пробел и колесо не прокручивают страницу вокруг игры', () => {
  const r = rig();
  const key = k => { const e = new Event('keydown', {cancelable: true}); e.key = k; r.win.dispatchEvent(e); return e.defaultPrevented; };
  assert.deepEqual([' ', 'ArrowDown', 'ArrowUp', 'a', 'Tab'].map(key), [true, true, true, false, false]);
  const w = new Event('wheel', {cancelable: true}); r.win.dispatchEvent(w);
  assert.ok(w.defaultPrevented);
});

test('сборка для Poki: SDK и переходник на месте, лишнего нет, чужие папки целы', () => {
  const alien = root + OUT + 'poki-test-alien';
  mkdirSync(alien, {recursive: true}); writeFileSync(alien + '/keep.txt', '1');
  execFileSync('node', ['tools/build-poki.mjs', '--dev', '--out=' + OUT], {cwd: root});
  const out = readFileSync(root + OUT + 'poki/index.html', 'utf8'), src = readFileSync(root + 'index.html', 'utf8');
  const tag = '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>';
  assert.equal(out.split(tag).length - 1, 1);
  assert.equal(out.match(/<script[^>]+src=/g).length, 1, 'других внешних скриптов нет');
  const shim = out.indexOf("call('gameLoadingFinished')"), pf = out.indexOf('const PF=(()=>{');
  assert.ok(out.indexOf(tag) < shim && shim > 0 && shim < pf, 'порядок: SDK, переходник, игра');
  for (const bad of ['__orangery', 'build-check', 'orangery-build', '<debug>', 'mock-poki', '/sdk.js']) assert.ok(!out.includes(bad), bad);
  assert.match(out, /<title>Orangery<\/title>/);
  assert.deepEqual(execFileSync('unzip', ['-Z1', root + OUT + 'orangery-poki.zip']).toString().trim().split('\n'), ['index.html']);
  assert.ok(!src.includes('poki-sdk.js') && src.includes('window.__orangery='), 'исходник не изменён');
  assert.equal(readFileSync(root + 'index.html', 'utf8'), src, 'исходник тот же до и после сборки');
  const dev = readFileSync(root + OUT + 'poki-dev/index.html', 'utf8');
  assert.ok(dev.includes('<script src="mock-poki.js"></script>\n<script src="sdk-poki.js"></script>') && dev.includes('window.__orangery=') && !dev.includes('game-cdn.poki.com'));
  assert.ok(existsSync(root + OUT + 'poki-dev/mock-poki.js') && existsSync(root + OUT + 'poki-dev/sdk-poki.js') && existsSync(alien + '/keep.txt'));
  rmSync(alien, {recursive: true});
});
