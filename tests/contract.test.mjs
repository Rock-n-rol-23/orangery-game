/* Переходники площадок вместе с настоящим слоем площадки игры (PF из index.html).
   Остальные тесты переходников проверяют, что переходник отдаёт; здесь проверяется, что из этого получает игра:
   показали ли рекламу, досмотрен ли ролик, встала ли игра на паузу, узнала ли она, что рекламы нет. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PURE} from './pure.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-cg.js');
await import('../tools/sdk-poki.js');
await import('../tools/sdk-gd.js');
const cg = globalThis.__cgShim, poki = globalThis.__pokiShim, gd = globalThis.__gdShim;
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* ждём условия, а не отмеренное время: под нагрузкой таймеры опаздывают */
const until = async (fn, text) => { for (let i = 0; i < 400; i++) { if (fn()) return; await sleep(5); } assert.fail('не дождались: ' + text); };

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const from = src.indexOf('const PF=(()=>{'), to = src.indexOf('\n})();\n', from);
assert.ok(from > 0 && to > from, 'слой площадки в index.html не найден');
const PF_CODE = src.slice(from, to + 6);
/* свой слой площадки на каждую проверку; YaGames для него — переходник */
async function layer(YaGames) {
  const PF = new Function('window', 'navigator', 'PURE', PF_CODE + ';return PF;')({YaGames}, {onLine: true}, PURE);
  const pauses = [];
  PF.onPause((on, why) => pauses.push((on ? 'pause:' : 'resume:') + why));
  await PF.init();
  assert.equal(PF.on, true, 'площадка подключилась');
  return {PF, pauses};
}

/* ---------- CrazyGames ---------- */
function cgSdk(o = {}) {
  const log = [];
  return {
    log, environment: 'crazygames', init: () => Promise.resolve(),
    ad: {requestAd(type, cb) {
      log.push(type);
      setTimeout(() => {
        if (o.ads) { cb.adError({code: o.ads, message: 'проверка'}); return; }
        cb.adStarted(); setTimeout(() => cb.adFinished(), 5);
      }, 5);
    }},
    game: {settings: {muteAudio: false}, happytime() {}, gameplayStart() { log.push('start'); }, gameplayStop() { log.push('stop'); }, loadingStart() {}, loadingStop() {}, addSettingsChangeListener() {}},
    user: {systemInfo: {locale: 'en-US'}},
    data: {getItem: () => null, setItem() {}}
  };
}

test('CrazyGames + PF: реклама между забегами показана, ролик досмотрен, игра на время показа стоит', async () => {
  const s = cgSdk(), {PF, pauses} = await layer(cg(s, {target: new EventTarget(), step: 0}));
  assert.equal(PF.gap, 0, 'паузу между показами держит площадка');
  assert.deepEqual([PF.either, PF.patience], [true, {full: 60000, rew: 60000}], 'правило «либо реклама, либо ролик» и ожидание ответа площадки дошли до игры');
  assert.equal(await PF.fullscreen(), true);
  assert.equal(await PF.rewarded(), 'rewarded');
  assert.deepEqual(pauses, ['pause:ad', 'resume:ad', 'pause:ad', 'resume:ad']);
  /* вслед за досмотренным роликом реклама между забегами не запрашивается: игра просто идёт дальше */
  assert.equal(await PF.fullscreen(), false);
  assert.deepEqual(s.log.filter(x => x === 'midgame' || x === 'rewarded'), ['midgame', 'rewarded']);
});

test('CrazyGames + PF: реклама у игры выключена — игра получает отказ и сразу узнаёт, что рекламы нет', async () => {
  const target = new EventTarget(), said = [];
  target.addEventListener('orangery:ads', e => said.push(e.detail.on));
  const {PF, pauses} = await layer(cg(cgSdk({ads: 'adsDisabled'}), {target, step: 0}));
  assert.equal(PF.ads, true);
  assert.equal(await PF.rewarded(), 'error');
  assert.deepEqual([said, pauses], [[false], []]);
  /* обычный отказ («сейчас рекламы нет») рекламу не выключает */
  const t2 = new EventTarget(), said2 = [];
  t2.addEventListener('orangery:ads', e => said2.push(e.detail.on));
  const b = await layer(cg(cgSdk({ads: 'unfilled'}), {target: t2, step: 0}));
  assert.equal(await b.PF.rewarded(), 'error');
  assert.deepEqual(said2, []);
});

test('CrazyGames + PF: сборка первого этапа — рекламы нет с запуска', async () => {
  const {PF} = await layer(cg(cgSdk(), {target: new EventTarget(), step: 0, ads: false}));
  assert.equal(PF.ads, false);
});

/* ---------- Poki ---------- */
function pokiSdk(o = {}) {
  const log = [];
  const ad = name => async onStart => {
    log.push(name);
    if (o.none) return undefined;
    onStart(); await sleep(5);
    return name === 'rewardedBreak' ? !o.early : undefined;
  };
  return {log, init: () => Promise.resolve(), getLanguage: () => 'en', gameLoadingFinished() { log.push('loaded'); }, gameplayStart() { log.push('start'); },
    gameplayStop() { log.push('stop'); }, measure() {}, commercialBreak: ad('commercialBreak'), rewardedBreak: ad('rewardedBreak')};
}
const pokiRig = o => { const p = pokiSdk(o), doc = new EventTarget(); return {p, doc, shim: poki(p, {win: new EventTarget(), doc, flip: 0})}; };

test('Poki + PF: показ, награда, ранний выход и отсутствие рекламы', async () => {
  const a = pokiRig(), {PF, pauses} = await layer(a.shim);
  assert.deepEqual([PF.either, PF.patience], [false, {full: 20000, rew: 30000}], 'игра ждёт открытия рекламы столько же, сколько переходник');
  assert.equal(await PF.fullscreen(), true);
  assert.equal(await PF.rewarded(), 'rewarded');
  assert.deepEqual(pauses, ['pause:ad', 'resume:ad', 'pause:ad', 'resume:ad']);
  assert.equal(await (await layer(pokiRig({early: true}).shim)).PF.rewarded(), 'closed');
  const none = await layer(pokiRig({none: true}).shim);
  assert.equal(await none.PF.fullscreen(), false);
  assert.equal(await none.PF.rewarded(), 'error');
  assert.deepEqual(none.pauses, []);
});

test('Poki + PF: площадка слышит загрузку, начало игры после первого нажатия и остановку на время рекламы', async () => {
  const a = pokiRig(), {PF} = await layer(a.shim);
  PF.ready(); PF.play(true);
  assert.deepEqual(a.p.log, ['loaded'], 'до первого нажатия игрока gameplayStart не уходит');
  a.doc.dispatchEvent(new Event('pointerdown'));
  await PF.fullscreen();
  await until(() => a.p.log.length >= 5, 'gameplayStart после рекламы');
  assert.deepEqual(a.p.log, ['loaded', 'start', 'stop', 'commercialBreak', 'start']);
});

/* ---------- GameDistribution ---------- */
function gdRig(script, opt) {
  const calls = [];
  let shim;
  const emit = name => shim.onEvent({name});
  const sdk = {showAd(type) { calls.push(type); return script ? script(emit, type) : Promise.resolve(); }};
  shim = gd(() => sdk, Object.assign({init: 300, err: 40, wait: 400, grace: 15, tail: 40, hang: 60, limit: 1000, touch: 0}, opt));
  const init = shim.init;
  /* SDK_READY приходит, когда игра уже ждёт запуска */
  return {calls, emit, shim, YaGames: {init() { const p = init(); emit('SDK_READY'); return p; }}};
}
const gdPlay = (...names) => async emit => { for (const n of names) { await sleep(5); emit(n); } };

test('GameDistribution + PF: показ, награда, закрытие без награды, рекламы нет', async () => {
  const a = gdRig(gdPlay('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START'), {preroll: false}), A = await layer(a.YaGames);
  assert.deepEqual([A.PF.either, A.PF.patience], [false, {full: 20000, rew: 30000}], 'игра ждёт открытия рекламы 20 и 30 секунд');
  assert.equal(await A.PF.fullscreen(), true);
  const b = gdRig(gdPlay('SDK_GAME_PAUSE', 'STARTED', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_GAME_START'), {preroll: false});
  assert.equal(await (await layer(b.YaGames)).PF.rewarded(), 'rewarded');
  const c = gdRig(gdPlay('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START'), {preroll: false});
  assert.equal(await (await layer(c.YaGames)).PF.rewarded(), 'closed');
  const d = gdRig(null, {preroll: false}), D = await layer(d.YaGames);
  assert.equal(await D.PF.fullscreen(), false);
  assert.equal(await D.PF.rewarded(), 'error');
});

test('GameDistribution + PF: ролик открылся после срока ожидания игры — игра встаёт на паузу и получает награду поздним путём', async () => {
  const late = [];
  const a = gdRig(async emit => { await sleep(150); emit('SDK_GAME_PAUSE'); emit('STARTED'); emit('SDK_REWARDED_WATCH_COMPLETE'); emit('SDK_GAME_START'); }, {preroll: false, askRew: 60, wait: 600});
  const A = await layer(a.YaGames);
  A.PF.onLateReward(() => late.push('reward'));
  assert.equal(await A.PF.rewarded(), 'error', 'игра дождалась своего срока и пошла дальше');
  await until(() => late.length > 0, 'поздняя награда');
  assert.deepEqual([late, A.pauses.filter(x => x.startsWith('pause')).length > 0], [['reward'], true]);
});

test('GameDistribution + PF: реклама перед игрой — только когда игрок сам начал игру, игра на это время стоит', async () => {
  /* вернувшийся игрок: игра открылась сразу в забеге, нажатия не было */
  const a = gdRig(gdPlay('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START')), A = await layer(a.YaGames);
  A.PF.ready(); A.PF.play(true);
  await sleep(40);
  assert.deepEqual([a.calls, A.pauses], [[], []]);
  /* новый игрок: заставка, нажатие «Начать», игра пошла */
  const b = gdRig(gdPlay('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START')), B = await layer(b.YaGames);
  B.PF.ready(); B.PF.play(false);
  await sleep(20);
  assert.deepEqual(b.calls, []);
  b.shim.tap(); B.PF.play(true);
  assert.deepEqual([b.calls, B.pauses], [['interstitial'], ['pause:pf']]);
  await until(() => B.pauses.length >= 2, 'игра отпущена после рекламы');
  assert.deepEqual(B.pauses, ['pause:pf', 'resume:pf']);
  await sleep(40);
  /* дальше реклама между забегами идёт своим чередом */
  assert.equal(await B.PF.fullscreen(), true);
});

test('игра слушает сообщение площадки «рекламы нет» и подсказки переходника', () => {
  /* само поведение проверяет tools/check-meta.py (сценарии adsoff, either, late): здесь — что связь не выпала из исходника */
  assert.ok(src.includes("window.addEventListener('orangery:ads'") && src.includes('function adsGone()'));
  for (const hint of ['o.either', 'w.full', 'w.rew', 'o.ads===false', 'o.adGap']) assert.ok(PF_CODE.includes(hint), hint);
});

await import('../tools/sdk-gamepix.js');
await import('../tools/mock-gamepix.js');
const gamepixRig = o => { const m = globalThis.__gamepixMock({time: 15, ...o}); return {m, shim: globalThis.__gamepixShim(m.sdk, {win: new EventTarget(), doc: new EventTarget(), wait: 300, tail: 40})}; };

test('GamePix + PF: показ, награда, ранний выход, отсутствие рекламы и порядок событий площадки', async () => {
  const a = gamepixRig(), {PF, pauses} = await layer(a.shim);
  assert.deepEqual([PF.gap, PF.either, PF.patience], [undefined, false, {full: 1300, rew: 1300}]);
  PF.ready(); PF.play(true);
  await until(() => a.m.log.includes('gameStart'), 'gameStart после loaded');
  assert.equal(await PF.fullscreen(), true);
  assert.equal(await PF.rewarded(), 'rewarded');
  assert.deepEqual(pauses, ['pause:ad', 'resume:ad', 'pause:ad', 'resume:ad']);
  assert.deepEqual(a.m.log, ['loading:10', 'loading:60', 'loading:100', 'loaded', 'gameStart', 'interstitial', 'pause', 'resume', 'reward', 'pause', 'resume']);
  assert.deepEqual(a.m.bad, []);
  const early = gamepixRig({ads: 'cancel'}), e = await layer(early.shim);
  e.PF.ready(); await until(() => early.m.log.includes('loaded'), 'loaded'); await sleep(40);
  assert.equal(await e.PF.rewarded(), 'closed');
  const none = gamepixRig({ads: 'nofill'}), n = await layer(none.shim);
  n.PF.ready(); await until(() => none.m.log.includes('loaded'), 'loaded'); await sleep(40);
  assert.equal(await n.PF.fullscreen(), false);
  assert.equal(await n.PF.rewarded(), 'error');
  assert.deepEqual(n.pauses, []);
});

test('GamePix + PF: пауза площадки вне показа ставит игру на паузу и снимает её', async () => {
  const a = gamepixRig(), {PF, pauses} = await layer(a.shim);
  PF.ready();
  a.m.emit('pause'); a.m.emit('resume');
  assert.deepEqual(pauses, ['pause:pf', 'resume:pf']);
});
