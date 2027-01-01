import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, existsSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {PURE} from './pure.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
globalThis.__shimTest = true;
await import('../tools/sdk-gd.js');
const make = globalThis.__gdShim;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const within = (p, ms, text) => Promise.race([p, sleep(ms).then(() => { throw new Error(text); })]);

const FAST = {init: 300, err: 40, wait: 400, grace: 15, tail: 40, hang: 60, limit: 1000, touch: 0, preroll: false};
/* script(emit, type): что делает поддельный gdsdk при показе; его результат становится ответом showAd */
async function boot(script, opt) {
  const calls = [], ev = [], mutes = [];
  let shim;
  const emit = name => shim.onEvent({name});
  const gd = {showAd(type) { calls.push(type); return script ? script(emit, type) : Promise.resolve(); }};
  shim = make(() => gd, Object.assign({mute: on => mutes.push(on)}, FAST, opt));
  const p = shim.init();
  emit('SDK_READY');
  const sdk = await p;
  sdk.on('game_api_pause', () => ev.push('pause'));
  sdk.on('game_api_resume', () => ev.push('resume'));
  return {shim, sdk, emit, calls, ev, mutes};
}
/* показ → события в порядке прихода; ev общий с паузой игры */
const show = (b, kind) => within(new Promise(res => {
  const ev = b.ev;
  b.sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError(e) { ev.push(e && e.unopened ? 'error:unopened' : 'error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
}), 2000, 'показ не завершился');
const full = b => show(b, 'showFullscreenAdv'), rew = b => show(b, 'showRewardedVideo');
const play = (...names) => async emit => { for (const n of names) { await sleep(5); emit(n); } };

/* ---- запуск ---- */
test('запуск: готов по SDK_READY, повторный init отдаёт то же', async () => {
  const shim = make(() => null, FAST), p = shim.init();
  assert.equal(shim.init(), p);
  shim.onEvent({name: 'SDK_READY'});
  const sdk = await within(p, 100, 'не запустился');
  assert.equal(sdk.environment.i18n.lang, 'en');
  assert.equal(sdk.clipboard, undefined);
  assert.equal(sdk.shortcut, undefined);
  sdk.features.GameplayAPI.start(); sdk.features.GameplayAPI.stop();
});

test('SDK_READY пришла раньше init: запуск не ждёт', async () => {
  const shim = make(() => null, Object.assign({}, FAST, {lang: 'pt-BR'}));
  shim.onEvent({name: 'SDK_READY'});
  assert.equal((await within(shim.init(), 100, 'не запустился')).environment.i18n.lang, 'pt-BR');
});

test('скрипт заблокирован: отказ сразу; SDK молчит: отказ по сроку', async () => {
  const a = make(() => null, Object.assign({}, FAST, {init: 5000}));
  const p = a.init(); a.blocked();
  await within(assert.rejects(p, /blocked/), 100, 'отказ не пришёл');
  const t = Date.now();
  await assert.rejects(make(() => null, Object.assign({}, FAST, {init: 80})).init(), /timeout/);
  assert.ok(Date.now() - t >= 70);
});

test('SDK_ERROR до запуска: отказ после отсрочки, но SDK_READY её отменяет', async () => {
  const a = make(() => null, FAST), p = a.init();
  a.onEvent({name: 'SDK_ERROR'});
  await assert.rejects(p, /error/);
  const b = make(() => null, FAST), q = b.init();
  b.onEvent({name: 'SDK_ERROR'}); b.onEvent({name: 'SDK_READY'});
  await q;
});

/* ---- сохранения ---- */
test('облака нет: чтение сразу отдаёт null, запись соглашается, местная запись не меняется', async () => {
  const {sdk} = await boot();
  const player = await sdk.getPlayer({scopes: false}), d = await player.getData();
  assert.equal(d, null);
  await player.setData({v: 1}, true);
  assert.ok(!PURE.foreign(d));
  const cur = PURE.mergeSaves({v: 1, ts: 5, best: 777, herb: [], run: null}, null);
  assert.deepEqual(PURE.mergeSaves(cur, d), cur);
  assert.equal(cur.best, 777);
});

/* ---- реклама между забегами ---- */
test('реклама между забегами: пауза, показ, закрытие', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'COMPLETE', 'SDK_GAME_START'));
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
  assert.deepEqual(b.calls, ['interstitial']);
});

test('рекламы не было: отказ, пустой ответ и исключение не дают ни паузы, ни открытия', async () => {
  const refuse = async emit => { emit('AD_ERROR'); emit('SDK_GAME_START'); throw 'too soon'; };
  assert.deepEqual(await full(await boot(refuse)), ['error', 'close:false']);
  assert.deepEqual(await full(await boot(play('SDK_GAME_START'))), ['error', 'close:false']);
  assert.deepEqual(await full(await boot(() => { throw new Error('x'); })), ['error', 'close:false']);
});

test('gdsdk исчез или без showAd: отказ сразу', async () => {
  for (const g of [() => null, () => ({}), () => { throw new Error('x'); }]) {
    const shim = make(g, FAST); shim.onEvent({name: 'SDK_READY'});
    assert.deepEqual(await full({sdk: await shim.init(), ev: []}), ['error', 'close:false']);
  }
});

test('площадка молчит: показ закрывается по сроку, следующий возможен', async () => {
  let n = 0;
  const b = await boot(emit => n++ ? play('SDK_GAME_PAUSE', 'SDK_GAME_START')(emit) : new Promise(() => {}), {wait: 60});
  assert.deepEqual(await full(b), ['error', 'close:false']);
  b.ev.length = 0;
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
});

test('пауза была, а ролик не пошёл: открытия не случилось', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'AD_ERROR', 'SDK_GAME_START'));
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'error:unopened', 'close:false']);
});

test('первый источник рекламы сорвался, второй показал: реклама была', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'AD_ERROR', 'SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START'));
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
});

test('SDK_GAME_PAUSE пришла чуть позже ответа showAd: показ не потерян', async () => {
  const b = await boot(async emit => { setTimeout(() => emit('SDK_GAME_PAUSE'), 3); setTimeout(() => emit('SDK_GAME_START'), 40); });
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
});

test('SDK_GAME_START потерялась: пауза снимается после ответа showAd, по SDK_ERROR и по пределу', async () => {
  assert.deepEqual(await full(await boot(play('SDK_GAME_PAUSE', 'STARTED'))), ['pause', 'open', 'resume', 'close:true']);
  const hang = (...n) => emit => { play(...n)(emit); return new Promise(() => {}); };
  assert.deepEqual(await full(await boot(hang('SDK_GAME_PAUSE', 'SDK_ERROR'))), ['pause', 'open', 'resume', 'error:unopened', 'close:false']);
  assert.deepEqual(await full(await boot(hang('SDK_GAME_PAUSE', 'STARTED', 'SDK_ERROR'), {limit: 150})), ['pause', 'open', 'resume', 'close:true']);
});

test('второй показ, пока идёт первый, получает отказ, первый не страдает', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START'));
  const one = full(b), two = await rew({sdk: b.sdk, ev: []});
  assert.deepEqual(two, ['error', 'close:false']);
  assert.deepEqual(await one, ['pause', 'open', 'resume', 'close:true']);
  assert.equal(b.calls.length, 1);
});

/* ---- ролик за награду ---- */
test('ролик досмотрен: награда один раз, между открытием и закрытием', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_GAME_START'));
  assert.deepEqual(await rew(b), ['pause', 'open', 'rewarded', 'resume', 'close:true']);
  assert.deepEqual(b.calls, ['rewarded']);
});

test('награда пришла сразу после конца показа: не теряется', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START', 'SDK_REWARDED_WATCH_COMPLETE'));
  assert.deepEqual(await rew(b), ['pause', 'open', 'resume', 'rewarded', 'close:true']);
});

test('ролик закрыт раньше времени: открывался, награды нет, хотя showAd завершился без ошибки', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'SKIPPED', 'SDK_GAME_START'));
  assert.deepEqual(await rew(b), ['pause', 'open', 'resume', 'close:false']);
});

test('ролика нет или площадка молчит: награды нет', async () => {
  assert.deepEqual(await rew(await boot(async () => { throw 'нет'; })), ['error', 'close:false']);
  assert.deepEqual(await rew(await boot(() => new Promise(() => {}), {wait: 50})), ['error', 'close:false']);
});

test('событие награды во время обычной рекламы или вне показа ничего не даёт', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_GAME_START'));
  assert.deepEqual(await full(b), ['pause', 'open', 'resume', 'close:true']);
  b.emit('SDK_REWARDED_WATCH_COMPLETE');
  assert.equal(b.ev.length, 4);
});

/* ---- пауза вне показа ---- */
test('SDK_GAME_PAUSE и SDK_GAME_START вне показа: пауза и продолжение, без повторов', async () => {
  const b = await boot();
  ['SDK_GAME_START', 'SDK_GAME_PAUSE', 'SDK_GAME_PAUSE', 'SDK_GAME_START', 'SDK_GAME_START'].forEach(b.emit);
  assert.deepEqual(b.ev, ['pause', 'resume']);
  assert.deepEqual(b.mutes, []);
});

test('пауза вне показа не остаётся навсегда: предел и касание игры', async () => {
  const a = await boot(null, {limit: 40});
  a.emit('SDK_GAME_PAUSE'); await sleep(80);
  assert.deepEqual(a.ev, ['pause', 'resume']);
  const b = await boot(null, {touch: 40});
  b.emit('SDK_GAME_PAUSE'); b.shim.touch();
  assert.deepEqual(b.ev, ['pause'], 'раннее касание не снимает паузу');
  await sleep(60); b.shim.touch();
  assert.deepEqual(b.ev, ['pause', 'resume']);
});

test('пауза началась до подписки игры: звук выключен, игра узнаёт о паузе, потом всё возвращается', async () => {
  const mutes = [], ev = [], shim = make(() => null, Object.assign({}, FAST, {mute: on => mutes.push(on)}));
  shim.onEvent({name: 'SDK_GAME_PAUSE'}); shim.onEvent({name: 'SDK_READY'});
  const sdk = await shim.init();
  sdk.on('game_api_pause', () => ev.push('pause')); sdk.on('game_api_resume', () => ev.push('resume'));
  await sleep(10);
  shim.onEvent({name: 'SDK_GAME_START'});
  assert.deepEqual(ev, ['pause', 'resume']);
  assert.deepEqual(mutes, [true, false]);
});

/* ---- реклама перед игрой ---- */
test('реклама перед игрой: один раз, когда игрок сам начал игру; на время запроса игра стоит', async () => {
  const b = await boot(play('SDK_GAME_PAUSE', 'STARTED', 'SDK_GAME_START'), {preroll: true});
  b.sdk.features.LoadingAPI.ready(); b.sdk.features.LoadingAPI.ready();
  await sleep(20);
  assert.deepEqual(b.calls, [], 'готовность игры рекламу не запускает: игрок ещё ничего не нажал');
  b.shim.tap(); b.sdk.features.GameplayAPI.start(); b.sdk.features.GameplayAPI.start();
  assert.deepEqual([b.calls, b.ev], [['interstitial'], ['pause']], 'пауза стоит с момента запроса');
  await within((async () => { while (b.ev.length < 2) await sleep(5); })(), 2000, 'игра не отпущена');
  assert.deepEqual(b.ev, ['pause', 'resume']);
  await sleep(40);
  b.shim.tap(); b.sdk.features.GameplayAPI.start();
  assert.deepEqual(b.calls, ['interstitial'], 'второй раз реклама перед игрой не запрашивается');
});

test('рекламы перед игрой нет: игра открылась сразу в забеге, нажатие было давно, SDK показал свою заставку', async () => {
  const a = await boot(null, {preroll: true});
  a.sdk.features.GameplayAPI.start(); a.shim.tap(); a.sdk.features.GameplayAPI.start();
  const b = await boot(null, {preroll: true, tap: 20});
  b.shim.tap(); await sleep(40); b.sdk.features.GameplayAPI.start();
  const c = await boot(null, {preroll: true});
  c.emit('SDK_GAME_PAUSE'); c.emit('SDK_GAME_START'); c.shim.tap(); c.sdk.features.GameplayAPI.start();
  assert.deepEqual([a.calls, b.calls, c.calls], [[], [], []]);
  assert.deepEqual([a.ev, b.ev], [[], []]);
});

test('сроки по умолчанию: игра стоит перед игрой не дольше 12 секунд, запрос живёт минуту, игре подсказано ждать 20 и 30 секунд', async () => {
  let shim;
  const gd = {showAd: () => Promise.resolve()};
  shim = make(() => gd, {});
  const p = shim.init(); shim.onEvent({name: 'SDK_READY'});
  const sdk = await p;
  assert.deepEqual(shim.limits, {tap: 1500, pre: 12000, wait: 60000, limit: 175000, touch: 3000});
  assert.deepEqual(sdk.orangery, {adGap: 0, wait: {full: 20000, rew: 30000}});
});

test('запрос рекламы перед игрой закончился — пауза снимается сразу, а не по общему пределу паузы', async () => {
  /* предел паузы и срок касания как в игре: если паузу не снимет сам конец запроса, тест её не дождётся */
  for (const script of [null, () => Promise.reject(new Error('нет рекламы'))]) {
    const b = await boot(script, {preroll: true, limit: 175000, touch: 3000});
    b.shim.tap(); b.sdk.features.GameplayAPI.start();
    assert.deepEqual(b.ev, ['pause']);
    await within((async () => { while (b.ev.length < 2) await sleep(5); })(), 600, 'игра осталась на паузе после отказа рекламы');
    assert.deepEqual(b.ev, ['pause', 'resume']);
  }
  /* площадка молчит: паузу снимает срок запроса */
  const c = await boot(() => new Promise(() => {}), {preroll: true, pre: 80, limit: 175000, touch: 3000});
  c.shim.tap(); c.sdk.features.GameplayAPI.start();
  await within((async () => { while (c.ev.length < 2) await sleep(5); })(), 1000, 'игра осталась на паузе после срока запроса');
  assert.deepEqual(c.ev, ['pause', 'resume']);
});

test('ролик за награду открылся после срока ожидания игры: запрос ещё жив, награда отдаётся', async () => {
  /* игра ждёт 30 секунд, запрос живёт минуту: здесь сроки сжаты, ролик приходит между ними */
  const b = await boot(async emit => { await sleep(120); emit('SDK_GAME_PAUSE'); emit('STARTED'); emit('SDK_REWARDED_WATCH_COMPLETE'); emit('SDK_GAME_START'); }, {wait: 400});
  assert.deepEqual(await rew(b), ['pause', 'open', 'rewarded', 'resume', 'close:true']);
});

test('любая запрошенная реклама — первая: после рекламы между забегами отдельной рекламы перед игрой нет', async () => {
  /* игра открылась на итогах: «ещё раз» → реклама между забегами (её не нашлось) → забег начался сразу после нажатия */
  const a = await boot(null, {preroll: true});
  a.shim.tap();
  assert.deepEqual(await full(a), ['error', 'close:false']);
  a.shim.tap(); a.sdk.features.GameplayAPI.start();
  await sleep(30);
  assert.deepEqual([a.calls, a.ev.filter(x => x === 'pause')], [['interstitial'], []], 'второго запроса и паузы нет');
});

test('реклама перед игрой не пришла: игра стоит до конца запроса, потом отпускается; запрос не мешает рекламе между забегами', async () => {
  /* площадка ответила, что рекламы нет */
  const a = await boot(null, {preroll: true});
  a.shim.tap(); a.sdk.features.GameplayAPI.start();
  await within((async () => { while (a.ev.length < 2) await sleep(5); })(), 2000, 'игра не отпущена');
  assert.deepEqual(a.ev, ['pause', 'resume']);
  /* площадка молчит: пока запрос жив, игра стоит (иначе реклама открылась бы посреди хода), и касание игры её не отпускает */
  const b = await boot(() => new Promise(() => {}), {preroll: true, pre: 150});
  const t0 = Date.now();
  b.shim.tap(); b.sdk.features.GameplayAPI.start();
  await sleep(50); b.shim.touch();
  if (Date.now() - t0 < 140) assert.deepEqual(b.ev, ['pause'], 'до конца запроса игра стоит');
  await within((async () => { while (b.ev.length < 2) await sleep(5); })(), 2000, 'игра не отпущена по сроку');
  assert.ok(Date.now() - t0 >= 145, 'пауза снята не раньше срока запроса');
  assert.deepEqual(b.ev, ['pause', 'resume']);
  b.sdk.adv.showFullscreenAdv({callbacks: {}});
  assert.deepEqual(b.calls, ['interstitial', 'interstitial'], 'реклама между забегами запрошена');
  /* реклама всё-таки открылась позже: игра снова встаёт и возвращается */
  b.emit('SDK_GAME_PAUSE'); b.emit('SDK_GAME_START');
  assert.deepEqual(b.ev, ['pause', 'resume', 'pause', 'resume']);
});

test('ролик за награду подгружается заранее: после запуска и после каждого показа; отказ подгрузки ничего не ломает', async () => {
  const calls = [];
  let shim;
  const fire = name => shim.onEvent({name});
  const gd = {
    showAd(t) { calls.push(t); setTimeout(() => { fire('SDK_GAME_PAUSE'); fire('SDK_REWARDED_WATCH_COMPLETE'); fire('SDK_GAME_START'); }, 5); return Promise.resolve(); },
    preloadAd(t) { calls.push('preload:' + t); return Promise.reject(new Error('нет ролика')); }
  };
  shim = make(() => gd, Object.assign({}, FAST));
  const p = shim.init(); fire('SDK_READY'); fire('SDK_READY');
  const sdk = await p;
  await sleep(10);
  assert.deepEqual(calls, ['preload:rewarded']);
  const ev = [];
  await within(new Promise(res => sdk.adv.showRewardedVideo({callbacks: {onRewarded() { ev.push('rewarded'); }, onClose(v) { ev.push('close:' + v); res(); }}})), 2000, 'показ не завершился');
  await sleep(10);
  assert.deepEqual([calls, ev], [['preload:rewarded', 'rewarded', 'preload:rewarded'], ['rewarded', 'close:true']]);
});

/* ---- подключение к странице ---- */
test('в странице: onEvent дописан в GD_OPTIONS, ошибка загрузки тега даёт отказ, без GD_OPTIONS переходник молчит', async () => {
  const code = readFileSync(root + 'tools/sdk-gd.js', 'utf8'), on = {};
  const win = {GD_OPTIONS: {gameId: 'x'}, navigator: {language: 'pt-BR'}, setTimeout, clearTimeout, document: {addEventListener() {}}, addEventListener: (n, f) => { on[n] = f; }};
  win.window = win; vm.runInNewContext(code, win);
  assert.equal(typeof win.GD_OPTIONS.onEvent, 'function');
  assert.equal(win.__gdShim, undefined);
  const p = win.YaGames.init();
  on.error({target: {id: 'другой'}}); on.error({target: {id: 'gamedistribution-jssdk'}});
  await assert.rejects(p, /blocked/);
  const bare = {document: {}}; bare.window = bare; vm.runInNewContext(code, bare);
  assert.equal(bare.YaGames, undefined);
});

test('в странице: нажатие игрока (касание или клавиша) доходит до переходника — без него рекламы перед игрой нет', async () => {
  const code = readFileSync(root + 'tools/sdk-gd.js', 'utf8');
  const page = async press => {
    const doc = {}, calls = [];
    const win = {GD_OPTIONS: {gameId: 'x'}, navigator: {language: 'en'}, setTimeout, clearTimeout, CustomEvent, dispatchEvent() { return true; }, addEventListener() {},
      document: {addEventListener: (n, f) => { doc[n] = f; }, getElementById: () => null},
      gdsdk: {showAd(t) { calls.push(t); return new Promise(() => {}); }}};
    win.window = win; vm.runInNewContext(code, win);
    const p = win.YaGames.init();
    win.GD_OPTIONS.onEvent({name: 'SDK_READY'});
    const sdk = await p;
    if (press) doc[press]({target: null});
    sdk.features.GameplayAPI.start();
    return calls;
  };
  assert.deepEqual([await page('pointerdown'), await page('keydown'), await page(null)], [['interstitial'], ['interstitial'], []]);
});

/* ---- сборка ---- */
/* сборки тестов идут в свою папку: готовый архив в dist/ они не трогают */
const OUT = 'dist/gd-test-' + process.pid + '/';
const build = (args = [], env = {}) => {
  const e = Object.assign({}, process.env, env); if (!('GD_GAME_ID' in env)) delete e.GD_GAME_ID;
  return spawnSync('node', ['tools/build-gd.mjs', '--out=' + OUT, ...args], {cwd: root, env: e, encoding: 'utf8'});
};
const read = p => readFileSync(root + p, 'utf8');

test('сборка: настройки, переходник и SDK на месте и раньше игры, служебного нет, исходник цел', () => {
  const before = read('index.html'), r = build(['--dev']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /загружать НЕЛЬЗЯ/);
  const out = read(OUT + 'gd/index.html'), at = s => { const i = out.indexOf(s); assert.ok(i >= 0, 'нет ' + s); return i; };
  const order = [at('window.GD_OPTIONS={'), at('root.YaGames = {init: shim.init}'), at('<script async id="gamedistribution-jssdk" src="https://html5.api.gamedistribution.com/main.min.js"></script>'), at('const PF=(()=>{')];
  assert.deepEqual(order, order.slice().sort((a, b) => a - b));
  assert.equal(out.split('main.min.js').length, 2, 'SDK подключён один раз');
  for (const s of ['__orangery', 'build-check', 'orangery-build', '<debug>', 'mock-gd', 'vkBridge', '/sdk.js']) assert.ok(!out.includes(s), 'лишнее: ' + s);
  assert.ok(out.includes('<title>Orangery</title>'));
  assert.equal(read('index.html'), before, 'исходник не изменён');
  /* без идентификатора архив называется так, что за готовый его не принять */
  assert.ok(!existsSync(root + OUT + 'orangery-gd.zip'));
  assert.deepEqual(execFileSync('unzip', ['-Z1', root + OUT + 'orangery-gd-NO-ID.zip']).toString().trim().split('\n'), ['index.html']);
  const d = read(OUT + 'gd-dev/index.html');
  assert.ok(d.includes('src="sdk-gd.js"') && d.includes('src="mock-gd.js"') && !d.includes('main.min.js'));
  assert.ok(existsSync(root + OUT + 'gd-dev/sdk-gd.js') && existsSync(root + OUT + 'gd-dev/mock-gd.js'));
});

test('идентификатор: переменная, ключ главнее, предупреждения нет; странный не принимается; чужие папки целы', () => {
  const A = 'a'.repeat(32), B = 'b'.repeat(32), other = root + 'dist/gd-test-neighbour';
  mkdirSync(other, {recursive: true}); writeFileSync(other + '/x', '1');
  try {
    const real = existsSync(root + 'dist/orangery-gd.zip') ? readFileSync(root + 'dist/orangery-gd.zip') : null;
    let r = build([], {GD_GAME_ID: A});
    assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
    assert.ok(read(OUT + 'gd/index.html').includes(`"gameId":"${A}"`));
    assert.ok(existsSync(root + OUT + 'orangery-gd.zip') && !existsSync(root + OUT + 'orangery-gd-NO-ID.zip'), 'с идентификатором архив один и с обычным именем');
    r = build(['--game-id=' + B], {GD_GAME_ID: A});
    assert.ok(read(OUT + 'gd/index.html').includes(`"gameId":"${B}"`));
    assert.notEqual(build(['--game-id="><script>']).status, 0);
    assert.notEqual(spawnSync('node', ['tools/build-gd.mjs', '--out=../x'], {cwd: root, encoding: 'utf8'}).status, 0, 'папка вне dist не принимается');
    assert.ok(existsSync(other + '/x'));
    assert.deepEqual(existsSync(root + 'dist/orangery-gd.zip') ? readFileSync(root + 'dist/orangery-gd.zip') : null, real, 'готовый архив в dist тесты не трогают');
  } finally { rmSync(other, {recursive: true, force: true}); rmSync(root + OUT, {recursive: true, force: true}); }
});

test('переходник можно встроить: нет закрывающего тега скрипта, есть строгий режим', () => {
  const s = read('tools/sdk-gd.js');
  assert.ok(!/<\/script/i.test(s) && s.includes("'use strict'"));
});
