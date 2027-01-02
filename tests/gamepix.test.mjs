import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PURE as P} from './pure.mjs';
import {SDK_URL, CONFIG} from '../tools/build-gamepix.mjs';
import {testOut} from './build-out.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-gamepix.js');
await import('../tools/mock-gamepix.js');
const make = globalThis.__gamepixShim, fake = globalThis.__gamepixMock;
const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = testOut('gamepix-test-');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const read = f => readFileSync(root + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', root + f], {encoding: 'utf8'}).trim().split('\n');
const FULL = 'showFullscreenAdv', REW = 'showRewardedVideo';

async function boot(o = {}, opt = {}) {
  const mock = fake({time: 30, ...o}), win = new EventTarget(), doc = new EventTarget(), ev = [];
  win.addEventListener('orangery:mute', e => ev.push(e.detail.on ? 'mute' : 'unmute'));
  const sdk = await make(o.blocked ? undefined : mock.sdk, {win, doc, wait: 200, tail: 40, ...opt}).init();
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  const ready = async () => { sdk.features.LoadingAPI.ready(); await sleep(40); };
  return {mock, win, doc, sdk, ev, ready, log: mock.log, play: sdk.features.GameplayAPI};
}
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError() { ev.push('error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});

test('GamePix: загрузка по возрастанию, loaded один раз, gameStart один раз и только после loaded', async () => {
  const g = await boot();
  g.play.start();
  assert.deepEqual(g.log, ['loading:10', 'loading:60']);
  await g.ready(); await g.ready();
  g.play.stop(); g.play.start(); g.play.start();
  assert.deepEqual(g.log, ['loading:10', 'loading:60', 'loading:100', 'loaded', 'gameStart']);
  assert.deepEqual(g.mock.bad, []);
});

test('GamePix: звук площадки глушит игру и не снимается концом паузы', async () => {
  const g = await boot();
  await g.ready();
  g.mock.emit('soundOff');
  assert.deepEqual(g.ev, ['mute']);
  g.mock.emit('pause'); g.mock.emit('resume');
  assert.deepEqual(g.ev, ['mute', 'mute', 'pause', 'mute', 'resume']);
  g.mock.emit('soundOn');
  assert.equal(g.ev.at(-1), 'unmute');
});

test('GamePix: обработчики pause, resume, soundOn и soundOff объявлены так, как их ищет SDK', async () => {
  const g = await boot();
  for (const name of ['pause', 'resume', 'soundOn', 'soundOff']) {
    assert.equal(typeof g.mock.sdk.on[name], 'function', 'GamePix.on.' + name);
    assert.equal(g.mock.sdk[name], g.mock.sdk.on[name], 'GamePix.' + name);
  }
  await g.ready();
  for (const name of ['soundOff', 'pause', 'resume', 'soundOn']) g.mock.emit(name);
  assert.deepEqual(g.mock.bad, []);
  assert.deepEqual(g.ev, ['mute', 'mute', 'pause', 'mute', 'resume', 'unmute']);
  const bare = fake();
  bare.emit('soundOff');
  assert.deepEqual(bare.bad, ['GamePix.soundOff has not been declared']);
});

test('GamePix: у SDK нет объекта on — обработчики всё равно объявлены', async () => {
  const mock = fake(), win = new EventTarget(), doc = new EventTarget(), ev = [];
  doc.getElementById = () => null;
  delete mock.sdk.on;
  win.addEventListener('orangery:mute', e => ev.push(e.detail.on ? 'mute' : 'unmute'));
  await make(mock.sdk, {win, doc}).init();
  assert.equal(typeof mock.sdk.on.soundOff, 'function');
  mock.sdk.soundOff(); mock.sdk.soundOn();
  assert.deepEqual(ev, ['mute', 'unmute']);
});

test('GamePix: пауза и продолжение не зависят от повторов', async () => {
  const g = await boot();
  await g.ready();
  g.mock.emit('resume');
  assert.deepEqual(g.ev, []);
  g.mock.emit('pause'); g.mock.emit('pause');
  assert.deepEqual(g.ev, ['mute', 'pause']);
  g.mock.emit('resume'); g.mock.emit('resume');
  assert.deepEqual(g.ev, ['mute', 'pause', 'unmute', 'resume']);
});

test('GamePix: пауза до готовности игры доходит до неё после запуска', async () => {
  const g = await boot();
  g.mock.emit('pause');
  assert.deepEqual(g.ev, []);
  await g.ready();
  assert.deepEqual(g.ev, ['mute', 'pause']);
});

test('GamePix: награда только при success === true', async () => {
  for (const [ads, want] of [['ok', ['open', 'rewarded', 'close:true']], ['cancel', ['open', 'close:false']], ['nofill', ['error', 'close:false']], ['reject', ['error', 'close:false']]]) {
    const g = await boot({ads});
    await g.ready();
    assert.deepEqual(await show(g.sdk, REW), want, ads);
  }
  const g = await boot();
  await g.ready();
  g.mock.sdk.ads.reward = () => Promise.resolve({success: 'yes'});
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
});

test('GamePix: показ не запрашивается до loaded, на паузе и поверх другого показа', async () => {
  const early = await boot({loaded: 'hang'});
  await early.ready();
  assert.deepEqual(await show(early.sdk, FULL), ['error', 'close:false']);
  const g = await boot();
  await g.ready();
  g.mock.emit('pause');
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  g.mock.emit('resume');
  const first = show(g.sdk, REW);
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await first, ['open', 'rewarded', 'close:true']);
  assert.equal(g.log.filter(x => x === 'reward').length, 1);
});

test('GamePix: показ молчит или не завершился, игра продолжается', async () => {
  const g = await boot({ads: 'hang'});
  await g.ready();
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  const ev = [], done = show(g.sdk, REW, ev);
  g.mock.emit('pause'); g.mock.emit('resume');
  assert.deepEqual(await done, ['open', 'close:false']);
  g.mock.emit('pause');
  assert.equal(g.ev.at(-1), 'pause');
});

test('GamePix: пауза площадки, начатая во время показа, остаётся после него', async () => {
  const g = await boot();
  await g.ready();
  g.mock.sdk.ads.interstitial = async () => { g.mock.emit('pause'); g.mock.emit('resume'); g.mock.emit('pause'); return {success: true}; };
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(g.ev, ['mute', 'pause']);
  g.mock.emit('resume');
  assert.deepEqual(g.ev, ['mute', 'pause', 'unmute', 'resume']);
});

test('GamePix: SDK не загрузился, игра запускается без рекламы', async () => {
  const g = await boot({blocked: true});
  await g.ready(); g.play.start();
  assert.equal(g.sdk.orangery.ads, false);
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
});


test('GamePix: язык площадки, неизвестный язык и молчание дают английский', async () => {
  for (const [lang, want] of [['ru', 'ru'], ['pt', 'pt'], ['en', 'en'], ['de', 'en'], ['', 'en'], [undefined, 'en']]) {
    const g = await boot({lang});
    assert.equal(P.pickLang({url: null, saved: null, pf: g.sdk.environment.i18n.lang, nav: 'ru-RU'}), want, String(lang));
  }
  const b = await boot({blocked: true});
  assert.equal(P.pickLang({url: null, saved: null, pf: b.sdk.environment.i18n.lang, nav: 'ru-RU'}), 'en');
});

test('GamePix: частоту показов держит игра: раз в 180 с, не в обучении', async () => {
  const g = await boot(), T = 10 * P.AD_GAP;
  assert.equal(g.sdk.orangery.adGap, undefined);
  assert.equal(g.sdk.orangery.either, undefined);
  const s = {on: true, tut: false, noAds: false, lastAdAt: 0, gap: undefined};
  assert.equal(P.AD_GAP, 180000);
  assert.equal(P.adGate(s, T), true);
  assert.equal(P.adGate({...s, lastAdAt: T - P.AD_GAP + 1}, T), false);
  assert.equal(P.adGate({...s, lastAdAt: T - P.AD_GAP}, T), true);
  assert.equal(P.adGate({...s, tut: true}, T), false);
});

test('сборка GamePix: настройки и SDK раньше игры, чужих адресов нет, в архиве один index.html, исходник цел', () => {
  const src = read('index.html');
  execFileSync('node', ['tools/build-gamepix.mjs', '--dev', '--out=' + OUT], {cwd: root});
  assert.equal(read('index.html'), src);
  const page = read(OUT + 'gamepix/index.html');
  const head = CONFIG + '\n<script src="' + SDK_URL + '"></script>\n<script>';
  assert.equal(page.split(head).length, 2);
  assert.equal(page.indexOf('<script'), page.indexOf(head));
  assert.ok(page.indexOf('root.YaGames = make(root.GamePix)') > page.indexOf(head));
  const own = s => (s.match(/(?:https?|wss?):\/\/[^\s'"`)<]+/g) || []).sort();
  assert.deepEqual(own(page).filter(u => !own(src).includes(u)), [SDK_URL]);
  assert.ok(!/__orangery|<debug>|build-check|orangery-build|mock-gamepix/.test(page));
  assert.ok(page.includes('<title>Orangery</title>'));
  assert.deepEqual(zipList(OUT + 'orangery-gamepix.zip'), ['index.html']);
  const dev = read(OUT + 'gamepix-dev/index.html');
  assert.ok(dev.includes('<script src="mock-gamepix.js"></script>\n<script src="sdk-gamepix.js"></script>') && existsSync(root + OUT + 'gamepix-dev/mock-gamepix.js'));
});

test('сборки других площадок о GamePix не знают', () => {
  assert.ok(!/gamepix/i.test(read('index.html')));
  for (const name of ['yandex', 'vk', 'cg', 'poki', 'gd', 'gamepush']) assert.ok(!/gamepix/i.test(read('tools/build-' + name + '.mjs')), name);
  for (const name of ['vk', 'cg', 'poki', 'gd', 'gamepush', 'gamemonetize']) assert.ok(!/gamepix/i.test(read('tools/sdk-' + name + '.js')), name);
});
