import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {PURE as P} from './pure.mjs';
import {MIRRORS, STUB, ids, loader} from '../tools/build-gamepush.mjs';
import {testOut} from './build-out.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-gamepush.js');
await import('../tools/mock-gamepush.js');
const make = globalThis.__gamepushShim, fake = globalThis.__gamepushMock;
const root = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const read = f => readFileSync(root + f, 'utf8');
const zipList = f => execFileSync('unzip', ['-Z1', root + f], {encoding: 'utf8'}).trim().split('\n');
const FULL = 'showFullscreenAdv', REW = 'showRewardedVideo';
const OUT = testOut('gamepush-test-');
const build = (args = [], env = {}) => spawnSync('node', ['tools/build-gamepush.mjs', '--out=' + OUT, ...args],
  {cwd: root, encoding: 'utf8', env: {...process.env, GAMEPUSH_PROJECT_ID: '', GAMEPUSH_PUBLIC_TOKEN: '', ...env}});

function page(o = {}) {
  const win = Object.assign(new EventTarget(), {location: {hostname: o.host || 'games.example', ancestorOrigins: o.ancestors || []}});
  const doc = Object.assign(new EventTarget(), {hidden: false, referrer: o.referrer || ''});
  return {win, doc};
}
async function boot(o = {}, opt = {}) {
  const mock = fake({time: 30, ...o}), {win, doc} = page(o), ev = [], sounds = [];
  win.addEventListener('orangery:mute', e => { sounds.push(e.detail); ev.push(e.detail.on ? 'mute' : 'unmute'); });
  const shim = make({win, doc, init: 200, ready: 100, sync: 40, wait: 200, limit: 300, hang: 30, after: 0, tail: 60, ...opt});
  shim.arrive(mock.gp);
  const sdk = await shim.init();
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  return {mock, win, doc, sdk, shim, ev, sounds, log: mock.log, gp: mock.gp, fields: mock.fields, play: sdk.features.GameplayAPI};
}
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError() { ev.push('error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});
const shows = g => g.log.filter(x => x.startsWith('show:'));

test('GamePush: SDK принят, gameStart после загрузки, gameplayStart и gameplayStop без повторов', async () => {
  const g = await boot();
  assert.deepEqual(g.log, []);
  g.sdk.features.LoadingAPI.ready();
  g.play.start(); g.play.start(); g.play.stop(); g.play.stop(); g.play.start();
  assert.deepEqual(g.log, ['gameStart', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
  assert.equal(g.sdk.orangery.adGap, undefined);
  assert.equal(g.sdk.orangery.either, true);
  const real = make(page());
  real.arrive(fake().gp);
  assert.deepEqual((await real.init()).orangery.wait, {full: 20000, rew: 30000}, 'игра ждёт открытия рекламы дольше обычного');
});

test('GamePush: SDK пришёл раньше или позже init, второй вызов onGPInit ничего не меняет', async () => {
  const mock = fake(), {win, doc} = page(), shim = make({win, doc, init: 200});
  const p = shim.init();
  await sleep(50);
  shim.arrive(mock.gp); shim.arrive(fake().gp);
  const sdk = await p;
  assert.equal(await shim.init(), sdk);
  sdk.features.LoadingAPI.ready();
  assert.deepEqual(mock.log, ['gameStart']);
});

test('GamePush: SDK заблокирован или молчит, запуск получает отказ по сроку и игра идёт без площадки', async () => {
  const {win, doc} = page(), shim = make({win, doc, init: 60});
  const t = Date.now();
  await assert.rejects(shim.init(), /timeout/);
  assert.ok(Date.now() - t < 500);
  shim.arrive(fake().gp);
  await assert.rejects(shim.init());
  const empty = make({win, doc, init: 60});
  empty.arrive(null);
  await assert.rejects(empty.init(), /timeout/);
});

test('GamePush: реклама между забегами показана, пауза на время показа, следующий показ возможен', async () => {
  const g = await boot();
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(g.ev, ['pause', 'mute', 'unmute', 'resume']);
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(shows(g), ['show:fullscreen', 'show:fullscreen']);
});

test('GamePush: showFullscreen без значения считается показом только после события начала', async () => {
  const g = await boot({result: undefined});
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  const quiet = await boot();
  quiet.gp.ads.showFullscreen = async () => undefined;
  assert.deepEqual(await show(quiet.sdk, FULL), ['error', 'close:false']);
});

test('GamePush: реклама пропущена, отклонена или недоступна: отказ без паузы, игра продолжается', async () => {
  for (const ads of ['nofill', 'reject']) {
    const g = await boot({ads});
    assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false'], ads);
    assert.deepEqual(g.ev, [], ads);
  }
  const none = await boot({ads: 'none'});
  assert.deepEqual(await show(none.sdk, FULL), ['error', 'close:false']);
  assert.deepEqual(await show(none.sdk, REW), ['error', 'close:false']);
  assert.deepEqual(shows(none), [], 'без isFullscreenAvailable и isRewardedAvailable показ не запрашивается');
  const thrown = await boot();
  thrown.gp.ads.showFullscreen = () => { throw new Error('x'); };
  assert.deepEqual(await show(thrown.sdk, FULL), ['error', 'close:false']);
  const closed = await boot({ads: 'closed'});
  assert.deepEqual(await show(closed.sdk, FULL), ['open', 'close:true'], 'закрытая раньше времени реклама между забегами всё равно была показана');
});

test('GamePush: площадка молчит: показ закрывается по сроку, поздний ответ ничего не даёт', async () => {
  const g = await boot({ads: 'hang'});
  const t = Date.now();
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
  assert.ok(Date.now() - t >= 190 && Date.now() - t < 1000);
  assert.deepEqual(g.ev, []);
  let late;
  g.gp.ads.showRewardedVideo = () => new Promise(res => { late = res; });
  const ev = [], p = show(g.sdk, REW, ev);
  await p;
  late(true);
  await sleep(20);
  assert.deepEqual(ev, ['error', 'close:false'], 'награды за опоздавший ответ нет');
});

test('GamePush: ролик досмотрен: награда один раз и только при true', async () => {
  const g = await boot();
  assert.deepEqual(await show(g.sdk, REW), ['open', 'rewarded', 'close:true']);
  for (const result of [false, undefined, 1, 'true', {success: true}]) {
    const x = await boot({result});
    assert.deepEqual(await show(x.sdk, REW), ['open', 'close:false'], String(result));
  }
  const closed = await boot({ads: 'closed'});
  assert.deepEqual(await show(closed.sdk, REW), ['open', 'close:false'], 'закрыт раньше времени: открывался, награды нет');
  for (const ads of ['nofill', 'reject']) assert.deepEqual(await show((await boot({ads})).sdk, REW), ['error', 'close:false'], ads);
});

test('GamePush: повторные события и ответы не дают второй награды', async () => {
  const g = await boot();
  let done;
  g.gp.ads.showRewardedVideo = () => new Promise(res => { done = res; });
  const ev = [], p = show(g.sdk, REW, ev);
  g.mock.ad('rewarded:start'); g.mock.ad('start'); g.mock.ad('rewarded:start');
  done(true); done(true);
  await p;
  g.mock.ad('rewarded:close', true); g.mock.ad('close', true);
  await sleep(20);
  assert.deepEqual(ev, ['open', 'rewarded', 'close:true']);
});

test('GamePush: показ закрылся, а ответа нет: игра отпускается, награды нет, следующий показ возможен', async () => {
  const g = await boot();
  g.gp.ads.showRewardedVideo = () => new Promise(() => {});
  const ev = [], p = show(g.sdk, REW, ev);
  g.mock.ad('rewarded:start'); g.mock.ad('rewarded:close', true); g.mock.ad('close', true);
  assert.deepEqual(await p, ['open', 'close:false']);
  g.gp.ads.showFullscreen = () => new Promise(() => {});
  const full = show(g.sdk, FULL);
  g.mock.ad('fullscreen:start');
  assert.deepEqual(await full, ['open', 'close:true'], 'событие закрытия потерялось: показ закрывается по пределу');
  assert.deepEqual(g.ev.filter(x => x === 'pause').length, g.ev.filter(x => x === 'resume').length);
  const rest = await boot();
  assert.deepEqual(await show(rest.sdk, REW), ['open', 'rewarded', 'close:true']);
});

test('GamePush: второй показ поверх первого получает отказ, первый не страдает', async () => {
  const g = await boot({time: 80});
  const first = show(g.sdk, REW);
  await sleep(40);
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  assert.deepEqual(await show(g.sdk, REW), ['error', 'close:false']);
  assert.deepEqual(await first, ['open', 'rewarded', 'close:true']);
  assert.deepEqual(shows(g), ['show:rewarded']);
});

test('GamePush: сразу после ролика или другой рекламы реклама между забегами не запрашивается', async () => {
  const g = await boot({}, {after: 150});
  assert.deepEqual(await show(g.sdk, REW), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(await show(g.sdk, FULL), ['error', 'close:false']);
  assert.deepEqual(shows(g), ['show:rewarded']);
  await sleep(160);
  assert.deepEqual(await show(g.sdk, FULL), ['open', 'close:true']);
  assert.deepEqual(await show(g.sdk, REW), ['open', 'rewarded', 'close:true'], 'ролик по кнопке игрока доступен всегда');
  const early = await boot({ads: 'closed'}, {after: 150});
  assert.deepEqual(await show(early.sdk, REW), ['open', 'close:false']);
  assert.deepEqual(await show(early.sdk, FULL), ['error', 'close:false'], 'и после ролика, закрытого раньше времени');
});

test('GamePush: частоту показов держит игра: раз в 180 с (правило OK), не в обучении', () => {
  const T = 10 * P.AD_GAP, s = {on: true, tut: false, noAds: false, lastAdAt: 0, gap: undefined};
  assert.equal(P.AD_GAP, 180000);
  assert.equal(P.adGate({...s, lastAdAt: T - P.AD_GAP + 1}, T), false);
  assert.equal(P.adGate({...s, lastAdAt: T - P.AD_GAP}, T), true);
  assert.equal(P.adGate({...s, tut: true}, T), false);
});

test('GamePush: пауза и продолжение площадки не зависят от повторов', async () => {
  const g = await boot();
  g.mock.emit('pause'); g.mock.emit('pause');
  g.mock.emit('resume'); g.mock.emit('resume');
  assert.deepEqual(g.ev, ['pause', 'resume']);
});

test('GamePush: реклама самой площадки ставит паузу; потерянное закрытие не оставляет её навсегда', async () => {
  const g = await boot();
  g.mock.ad('fullscreen:start'); g.mock.emit('pause'); g.mock.ad('fullscreen:start');
  assert.deepEqual(g.ev, ['pause']);
  g.mock.ad('fullscreen:close', true);
  assert.deepEqual(g.ev, ['pause'], 'пауза площадки ещё не снята');
  g.mock.emit('resume'); g.mock.ad('close', true);
  assert.deepEqual(g.ev, ['pause', 'resume']);
  g.mock.ad('start');
  assert.deepEqual(g.ev, ['pause', 'resume'], 'start без своего запроса относится к другому формату');
  g.mock.ad('rewarded:start');
  await sleep(250);
  assert.deepEqual(g.ev, ['pause', 'resume', 'pause']);
  await sleep(120);
  assert.deepEqual(g.ev, ['pause', 'resume', 'pause', 'resume']);
});

test('GamePush: resume не пришёл, а SDK паузу уже не показывает: игра отпускается; скрытая вкладка остаётся на паузе', async () => {
  const g = await boot();
  g.gp.isPaused = true;
  g.gp.on.call(null, 'x', () => {});
  g.mock.emit('pause');
  g.doc.hidden = true;
  g.mock.ad('close', false);
  await sleep(80);
  assert.deepEqual(g.ev, ['pause']);
  g.doc.hidden = false; g.gp.isPaused = true;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  await sleep(80);
  assert.deepEqual(g.ev, ['pause'], 'SDK ещё держит паузу');
  g.gp.isPaused = false;
  g.doc.dispatchEvent(new Event('visibilitychange'));
  await sleep(80);
  assert.deepEqual(g.ev, ['pause', 'resume']);
});

test('GamePush: SDK держит паузу дольше секунды после рекламы и снимает её без события: игра всё равно отпускается', async () => {
  const g = await boot();
  g.mock.emit('pause');
  g.mock.ad('close', false);
  await sleep(100);
  assert.deepEqual(g.ev, ['pause']);
  g.gp.isPaused = false;
  await sleep(80);
  assert.deepEqual(g.ev, ['pause', 'resume']);
});

test('GamePush: потерянное событие звука исправляется по состоянию gp.sounds после рекламы', async () => {
  const g = await boot();
  g.mock.sound('mute');
  g.gp.sounds.isMuted = false;
  g.mock.ad('close', true);
  await sleep(80);
  assert.deepEqual(g.sounds.at(-1), {on: false, sfx: false, music: false});
});

test('GamePush: пауза началась до подписки игры: игра узнаёт о ней', async () => {
  const mock = fake(), {win, doc} = page(), shim = make({win, doc, hang: 5000});
  mock.gp.isPaused = true;
  shim.arrive(mock.gp);
  const sdk = await shim.init(), ev = [];
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  await sleep(20);
  assert.deepEqual(ev, ['pause']);
  mock.emit('resume');
  assert.deepEqual(ev, ['pause', 'resume']);
});

test('GamePush: звук площадки: начальное состояние и шесть событий, настройки игрока не трогаются', async () => {
  const g = await boot({musicMuted: true});
  assert.deepEqual(g.sounds, [{on: false, sfx: false, music: true}]);
  g.mock.sound('mute');
  assert.deepEqual(g.sounds.at(-1), {on: true, sfx: false, music: true});
  g.mock.sound('unmute'); g.mock.sound('unmute:music'); g.mock.sound('mute:sfx');
  assert.deepEqual(g.sounds.at(-1), {on: false, sfx: true, music: false});
  g.mock.sound('mute:music');
  assert.deepEqual(g.sounds.at(-1), {on: true, sfx: true, music: true});
  g.mock.sound('unmute:sfx'); g.mock.sound('unmute:music');
  assert.deepEqual(g.sounds.at(-1), {on: false, sfx: false, music: false});
  const src = read('index.html');
  assert.ok(src.includes("SND.ext(d.sfx,d.music)") && !/orangery:mute[^\n]*LS\.set/.test(src));
});

test('GamePush: язык: русские площадки и Пикабу по-русски, остальные по gp.language, незнакомый язык даёт английский', async () => {
  const lang = async o => { const g = await boot(o); return P.pickLang({pf: g.sdk.environment.i18n.lang, nav: 'de-DE', lock: g.sdk.orangery.langLock}); };
  for (const type of ['VK', 'OK', 'VK_PLAY', 'MOI_MIR', 'SMARTMARKET']) assert.equal(await lang({type, lang: 'en'}), 'ru', type);
  assert.equal(await lang({type: 'PARTNER', tag: 'pikabu', lang: 'en'}), 'ru');
  assert.equal(await lang({type: 'PIKABU', lang: 'en'}), 'ru');
  assert.equal(await lang({type: 'CUSTOM', lang: 'en', referrer: 'https://games.pikabu.ru/game/orangery'}), 'ru');
  assert.equal(await lang({type: 'CUSTOM', lang: 'en', ancestors: ['https://pikabu.ru']}), 'ru');
  assert.equal(await lang({type: 'YANDEX', lang: 'ru'}), 'ru');
  assert.equal(await lang({type: 'YANDEX', lang: 'tr'}), 'en');
  assert.equal(await lang({type: 'CRAZY_GAMES', lang: 'pt'}), 'pt');
  assert.equal(await lang({type: 'CUSTOM', lang: 'fr'}), 'en');
  assert.equal(await lang({type: 'CUSTOM', lang: ''}), 'en');
});

test('GamePush: выбор игрока главнее площадки везде, кроме OK; на OK язык закреплён', async () => {
  const vk = await boot({type: 'VK'}), ok = await boot({type: 'OK', lang: 'en'});
  assert.equal(vk.sdk.orangery.langLock, undefined);
  assert.equal(ok.sdk.orangery.langLock, 'ru');
  assert.equal(P.pickLang({saved: 'en', pf: vk.sdk.environment.i18n.lang, lock: vk.sdk.orangery.langLock}), 'en');
  assert.equal(P.pickLang({saved: 'en', url: 'pt', pf: ok.sdk.environment.i18n.lang, lock: ok.sdk.orangery.langLock}), 'ru');
  const src = read('index.html');
  assert.ok(src.includes("if(o.langLock)api.langLock=String(o.langLock)") && src.includes("langSrc(PF.lang,PF.langLock)"));
  assert.ok(src.includes("if(!PF.langLock&&v!==PURE.lang())") && src.includes("(PF.langLock?line("), 'переключателя языка при закреплённом языке нет');
});

test('GamePush: облако читается после player.ready из поля progress; пустое поле — пустое облако', async () => {
  const rec = {v: 1, best: 42};
  const g = await boot({progress: JSON.stringify(rec)});
  const player = await g.sdk.getPlayer();
  assert.deepEqual(await player.getData(), rec);
  assert.deepEqual(g.log, ['get:progress']);
  for (const progress of ['', null, undefined, 0, false]) {
    const e = await boot({progress});
    e.fields.progress = progress;
    assert.equal(await (await e.sdk.getPlayer()).getData(), null, String(progress));
  }
  const obj = await boot();
  obj.fields.progress = rec;
  assert.deepEqual(await (await obj.sdk.getPlayer()).getData(), rec);
});

test('GamePush: облако не готово, сломано или нечитаемо: чтение отклоняется, игра не пишет поверх', async () => {
  for (const o of [{player: 'hang'}, {player: 'fail'}, {player: 'broken'}, {progress: '{broken'}, {progress: '42'}, {progress: 'text'}]) {
    const g = await boot(o), t = Date.now();
    await assert.rejects((await g.sdk.getPlayer()).getData(), JSON.stringify(o));
    assert.ok(Date.now() - t < 400);
  }
  const src = read('index.html');
  assert.ok(src.includes('if(!dirty||!cloudOk||locked||!player||!src)return;'), 'без успешного чтения слой площадки в облако не пишет');
  const slow = await boot({player: 'slow', slow: 150, progress: '{"v":1}'});
  const player = await slow.sdk.getPlayer();
  await assert.rejects(player.getData());
  await sleep(100);
  assert.deepEqual(await player.getData(), {v: 1}, 'повторное чтение после готовности отдаёт запись');
});

test('GamePush: запись: JSON в поле progress, sync не чаще заданного, отказ sync доходит до игры', async () => {
  const g = await boot({}, {sync: 80});
  const player = await g.sdk.getPlayer();
  await player.setData({n: 1}, true);
  assert.deepEqual(g.log, ['set:progress', 'sync']);
  const a = player.setData({n: 2}, true), b = player.setData({n: 3}, true);
  await sleep(30);
  assert.deepEqual(g.log, ['set:progress', 'sync', 'set:progress', 'set:progress']);
  await Promise.all([a, b]);
  assert.deepEqual(g.log.filter(x => x === 'sync').length, 2);
  assert.equal(g.fields.progress, '{"n":3}');
  const nosync = await boot({player: 'nosync'});
  await assert.rejects((await nosync.sdk.getPlayer()).setData({n: 1}, true), /sync failed/, 'событие sync с отказом — запись не принята');
  const unloaded = await boot({progress: ''});
  unloaded.mock.player('load', false);
  await assert.rejects((await unloaded.sdk.getPlayer()).getData(), /not loaded/, 'профиль не загрузился: пустое поле не считается пустым облаком');
  const off = await boot({player: 'offline'});
  await assert.rejects((await off.sdk.getPlayer()).setData({n: 1}, true));
  const broken = await boot({player: 'broken'});
  await assert.rejects((await broken.sdk.getPlayer()).setData({n: 1}, true));
});

test('GamePush: пустое или опоздавшее облако не стирает прогресс: записи сливаются, а не заменяются', () => {
  const local = {v: 1, best: 500, games: 7};
  assert.deepEqual(P.mergeSaves(local, null), P.mergeSaves(local, null, true));
  const merged = P.mergeSaves(local, {v: 1, best: 120, games: 2});
  assert.ok(merged.best >= 500, 'лучший счёт с устройства не теряется');
  const grown = P.mergeSaves({v: 1, best: 10}, {v: 1, best: 900});
  assert.ok(grown.best >= 900, 'и облачный тоже');
});

const SRC = read('index.html'), FROM = SRC.indexOf('const PF=(()=>{'), TO = SRC.indexOf('\n})();\n', FROM);
const PF_CODE = SRC.slice(FROM, TO + 6);
async function layer(o = {}, opt = {}) {
  const mock = fake({time: 30, ...o}), {win, doc} = page(o);
  const shim = make({win, doc, init: 200, ready: 100, sync: 20, wait: 200, limit: 300, hang: 30, after: 0, ...opt});
  shim.arrive(mock.gp);
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 3000) t.unref(); return t; };
  const PF = new Function('window', 'navigator', 'PURE', 'setTimeout', PF_CODE + ';return PF;')({YaGames: {init: shim.init}}, {onLine: true}, P, timer);
  const pauses = [];
  PF.onPause((on, why) => pauses.push((on ? 'pause:' : 'resume:') + why));
  const env = await PF.init();
  return {PF, pauses, env, mock, log: mock.log, fields: mock.fields};
}

test('GamePush + PF: SDK заблокирован, игра стартует меньше чем за 5 секунд', async () => {
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 3000) t.unref(); return t; };
  const PF = new Function('window', 'navigator', 'PURE', 'setTimeout', PF_CODE + ';return PF;')({YaGames: {init: () => new Promise(() => {})}}, {onLine: true}, P, timer);
  const t = Date.now();
  await PF.init();
  const took = Date.now() - t;
  assert.ok(took < 5000, 'запуск занял ' + took + ' мс');
  assert.equal(PF.on, false);
});

test('GamePush + PF: показ, награда, ранний выход, отсутствие рекламы; игра на время показа стоит и потом идёт', async () => {
  const g = await layer();
  assert.equal(g.PF.on, true);
  assert.deepEqual([g.PF.gap, g.PF.either, g.PF.langLock], [undefined, true, '']);
  assert.equal(await g.PF.fullscreen(), true);
  assert.equal(await g.PF.rewarded(), 'rewarded');
  await sleep(60);
  assert.equal(g.pauses.filter(x => x.startsWith('pause')).length, g.pauses.filter(x => x.startsWith('resume')).length, 'ни одна причина паузы не осталась');
  assert.ok(g.pauses.includes('pause:ad') && g.pauses.includes('pause:pf'));
  assert.equal(await (await layer({ads: 'closed'})).PF.rewarded(), 'closed');
  for (const ads of ['nofill', 'reject', 'none']) {
    const x = await layer({ads});
    assert.equal(await x.PF.rewarded(), 'error', ads);
    assert.equal(await x.PF.fullscreen(), false, ads);
    assert.deepEqual(x.pauses, [], ads);
  }
});

test('GamePush + PF: облако читается при запуске, запись идёт в поле progress; нечитаемое облако игра не трогает', async () => {
  const rec = {v: 1, best: 42};
  const g = await layer({progress: JSON.stringify(rec)});
  assert.deepEqual(g.env.cloud, rec);
  assert.equal(await g.PF.sync(() => ({v: 1, best: 50})), true);
  assert.equal(g.fields.progress, '{"v":1,"best":50}');
  const empty = await layer();
  assert.equal(empty.env.cloud, null);
  assert.equal(await empty.PF.sync(() => ({v: 1, best: 7})), true, 'в пустое облако запись идёт');
  for (const o of [{progress: '{broken'}, {player: 'fail'}, {player: 'broken'}]) {
    const x = await layer(o), before = x.fields.progress;
    assert.equal(x.env.cloud, null);
    assert.equal(await x.PF.sync(() => ({v: 1, best: 1})), false, JSON.stringify(o));
    assert.equal(x.fields.progress, before);
    assert.ok(!x.log.includes('sync'));
  }
  const ok = await layer({type: 'OK'});
  assert.equal(ok.PF.langLock, 'ru');
  assert.equal(ok.PF.lang, 'ru');
});

test('сборка GamePush: переходник раньше игры, загрузчик перед </body>, чужих SDK нет, в архиве один index.html, исходник цел', () => {
  const before = read('index.html'), r = build(['--dev']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /загружать НЕЛЬЗЯ/);
  try {
    const out = read(OUT + 'gamepush/index.html'), at = s => { const i = out.indexOf(s); assert.ok(i >= 0, 'нет ' + s); return i; };
    const order = [at('root.onGPInit = shim.arrive'), at('const PF=(()=>{'), at(loader(STUB))];
    assert.deepEqual(order, order.slice().sort((a, b) => a - b));
    assert.ok(out.trimEnd().endsWith(loader(STUB) + '\n</body>\n</html>'), 'загрузчик стоит перед </body>');
    assert.equal(out.split('callback=onGPInit').length, 2, 'загрузчик один');
    const own = s => (s.match(/(?:https?|wss?):\/\/[^\s'"`)<,]+/g) || []).sort();
    assert.deepEqual(own(out).filter(u => !own(before).includes(u) && !u.startsWith('https://docs.gamepush.com/')), [], 'новых адресов нет: зеркала SDK записаны внутри загрузчика');
    for (const s of ['__orangery', 'build-check', 'orangery-build', '<debug>', 'mock-gamepush', 'vkBridge', '/sdk.js', 'PokiSDK', 'poki-sdk', 'crazygames-sdk', 'GD_OPTIONS', 'gamedistribution', 'gamepix', 'GamePix', 'gamemonetize', 'SDK_OPTIONS', 'ORANGERY_YM_ID=', 'showPreloader', 'showSticky'])
      assert.ok(!out.includes(s), 'лишнее: ' + s);
    assert.equal(read('index.html'), before, 'исходник не изменён');
    assert.ok(!existsSync(root + OUT + 'orangery-gamepush.zip'));
    assert.deepEqual(zipList(OUT + 'orangery-gamepush-NO-ID.zip'), ['index.html']);
    const d = read(OUT + 'gamepush-dev/index.html');
    assert.ok(d.includes('<script src="sdk-gamepush.js"></script>') && d.includes('<script src="mock-gamepush.js"></script>\n</body>') && !d.includes('callback=onGPInit'));
    assert.ok(existsSync(root + OUT + 'gamepush-dev/sdk-gamepush.js') && existsSync(root + OUT + 'gamepush-dev/mock-gamepush.js'));
  } finally { rmSync(root + OUT, {recursive: true, force: true}); }
});

test('сборка GamePush: идентификаторы из переменных и ключей, ключ главнее; пример из документации и странные значения не принимаются', () => {
  const ID = '12345', TOKEN = 'TestPublicToken0123456789';
  try {
    let r = build([], {GAMEPUSH_PROJECT_ID: ID, GAMEPUSH_PUBLIC_TOKEN: TOKEN});
    assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
    assert.ok(read(OUT + 'gamepush/index.html').includes('"?projectId=' + ID + '&publicToken=' + TOKEN + '&callback=onGPInit"'));
    assert.ok(existsSync(root + OUT + 'orangery-gamepush.zip') && !existsSync(root + OUT + 'orangery-gamepush-NO-ID.zip'));
    r = build();
    assert.ok(!existsSync(root + OUT + 'orangery-gamepush.zip') && existsSync(root + OUT + 'orangery-gamepush-NO-ID.zip'), 'прежний архив убран');
    r = build(['--project-id=777', '--public-token=' + 'k'.repeat(32)], {GAMEPUSH_PROJECT_ID: ID, GAMEPUSH_PUBLIC_TOKEN: TOKEN});
    assert.ok(read(OUT + 'gamepush/index.html').includes('projectId=777&publicToken=' + 'k'.repeat(32)));
    assert.notEqual(build([], {GAMEPUSH_PROJECT_ID: ID}).status, 0, 'нужны оба значения');
    assert.notEqual(build([], {GAMEPUSH_PROJECT_ID: '2782', GAMEPUSH_PUBLIC_TOKEN: 'xT3RpsJMXpKWHPrTWkv3VBeHJKvCBccT'}).status, 0, 'пример из документации');
    assert.notEqual(build(['--project-id="><script>', '--public-token=' + TOKEN]).status, 0);
    assert.notEqual(build(['--project-id=1', '--public-token=a&b=c']).status, 0);
    assert.notEqual(spawnSync('node', ['tools/build-gamepush.mjs', '--out=../x'], {cwd: root, encoding: 'utf8'}).status, 0, 'папка вне dist не принимается');
    assert.deepEqual(ids(['--project-id=5', '--public-token=' + 'a'.repeat(16)], {}), {projectId: '5', publicToken: 'a'.repeat(16), real: true});
    assert.deepEqual(ids([], {}), {...STUB, real: false});
  } finally { rmSync(root + OUT, {recursive: true, force: true}); }
});

test('загрузчик GamePush: четыре официальных зеркала, идентификаторы в адресе, закрытого ключа нет', () => {
  const html = loader({projectId: '5', publicToken: 'abc'}), b64 = html.match(/atob\("([^"]+)"\)/)[1];
  assert.deepEqual(Buffer.from(b64, 'base64').toString().split(','), MIRRORS);
  assert.deepEqual(MIRRORS.map(u => new URL(u).host), ['gs.eponesh.com', 's3.gamepush.com', 's3-eu.gamepush.com', 'gamepush.com']);
  assert.ok(html.endsWith('"?projectId=5&publicToken=abc&callback=onGPInit");</script>'));
  assert.ok(!/secret|private/i.test(html + read('tools/build-gamepush.mjs') + read('tools/sdk-gamepush.js')));
});

test('переходник GamePush можно встроить: нет закрывающего тега скрипта, есть строгий режим', () => {
  const s = read('tools/sdk-gamepush.js');
  assert.ok(!/<\/script/i.test(s) && s.includes("'use strict'"));
});

test('обычная сборка и сборки других площадок о GamePush не знают', () => {
  const word = /gamepush|onGPInit|eponesh|game-score/i;
  assert.ok(!word.test(read('index.html')));
  for (const name of ['yandex', 'vk', 'cg', 'poki', 'gd', 'gamepix', 'gamemonetize']) assert.ok(!word.test(read('tools/build-' + name + '.mjs')), name);
  for (const name of ['vk', 'cg', 'poki', 'gd', 'gamepix', 'gamemonetize']) assert.ok(!word.test(read('tools/sdk-' + name + '.js')), name);
  assert.ok(!/platform/.test(read('index.html').match(/const urlLang=[^\n]+/)[0]), 'параметр ?platform= игра не читает');
  assert.ok(!/[?&]platform=|get\('platform'\)/.test(read('index.html')));
});
