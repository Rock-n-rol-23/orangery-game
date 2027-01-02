import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {testOut} from './build-out.mjs';

globalThis.__shimTest = true;
await import('../tools/sdk-cg.js');
const make = globalThis.__cgShim;
const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = testOut('cg-test-');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cgError = code => ({code, message: 'проверка'});

/* поддельный SDK: журнал вызовов, данные в памяти, настраиваемые ответы */
function fake(o = {}) {
  const log = [], store = o.store || {}, listeners = [], settings = {disableChat: false, muteAudio: !!o.mute};
  const note = name => () => { log.push(name); if (o.boom) throw cgError('other'); };
  const guard = () => { if (o.data) throw cgError(o.data); };
  let env = 'uninitialized';
  const modules = {
    ad: {requestAd(type, cb) {
      log.push('ad.' + type);
      s.cb = cb;
      if (o.ads === 'throw') throw cgError('other');
      if (o.ads === 'reject') return Promise.reject(cgError('other'));
      if (o.ads === 'hang') return;
      setTimeout(() => {
        if (o.ads === 'off') { cb.adError(cgError('adsDisabled')); return; }
        if (o.ads === 'fail') { cb.adError(cgError('unfilled')); return; }
        cb.adStarted();
        setTimeout(() => o.ads === 'broken' ? cb.adError(cgError('other')) : cb.adFinished(), 5);
      }, 5);
    }},
    game: {
      settings, happytime: note('happytime'), gameplayStart: note('start'), gameplayStop: note('stop'),
      loadingStart: note('loadingStart'), loadingStop: note('loadingStop'),
      addSettingsChangeListener(fn) { listeners.push(fn); }
    },
    user: {systemInfo: {locale: o.locale === undefined ? 'pt-BR' : o.locale}},
    data: {
      getItem(k) { guard(); return k in store ? store[k] : null; },
      setItem(k, v) { guard(); log.push('set'); if (o.limit && v.length > o.limit) { store[k] = v; throw cgError('dataLimitExcedeed'); } store[k] = v; }
    }
  };
  const s = {
    log, store,
    mute(on) { settings.muteAudio = on; listeners.forEach(fn => fn(settings)); },
    get environment() { return env; },
    init() {
      log.push('init');
      if (o.init === 'hang') return new Promise(() => {});
      if (o.init === 'fail') return Promise.reject(cgError('initFailed'));
      return sleep(o.initMs || 0).then(() => { env = o.env || 'crazygames'; });
    }
  };
  for (const k of Object.keys(modules)) Object.defineProperty(s, k, {get() { if (env !== 'crazygames' && env !== 'local') throw cgError('sdkDisabled'); return modules[k]; }});
  return s;
}
const FAST = {init: 300, step: 40, happy: 0};
async function boot(s, opt) {
  const target = new EventTarget(), mutes = [];
  target.addEventListener('orangery:mute', e => mutes.push(e.detail.on));
  const sdk = await make(s, Object.assign({target}, FAST, opt)).init();
  return {sdk, target, mutes, player: await sdk.getPlayer(), event: (name, d) => target.dispatchEvent(new CustomEvent('orangery:event', {detail: Object.assign({name}, d)}))};
}
/* показ рекламы → список событий в порядке прихода */
const show = (sdk, kind, ev = []) => new Promise(res => {
  sdk.adv[kind]({callbacks: {
    onOpen() { ev.push('open'); }, onRewarded() { ev.push('rewarded'); },
    onError(e) { ev.push(e && e.unopened ? 'error:unopened' : 'error'); }, onClose(shown) { ev.push('close:' + shown); res(ev); }
  }});
});
const count = (s, name) => s.log.filter(x => x === name).length;

test('запуск: init, начало загрузки, язык из systemInfo; ready завершает загрузку', async () => {
  const s = fake(), {sdk} = await boot(s);
  assert.deepEqual(s.log, ['init', 'loadingStart']);
  assert.equal(sdk.environment.i18n.lang, 'pt-BR');
  sdk.features.LoadingAPI.ready(); sdk.features.LoadingAPI.ready();
  assert.deepEqual(s.log, ['init', 'loadingStart', 'loadingStop']);
  assert.equal((await boot(fake({env: 'local'}))).sdk.environment.i18n.lang, 'pt-BR');
  assert.equal((await boot(fake({locale: null}))).sdk.environment.i18n.lang, 'en', 'без сведений о языке — английский');
});

test('SDK отказал, молчит, не загрузился или выключен: запуск отклоняется', async () => {
  await assert.rejects(boot(fake({init: 'fail'})), Error);
  const t = Date.now();
  await assert.rejects(boot(fake({init: 'hang'}), {init: 80}));
  assert.ok(Date.now() - t >= 70 && Date.now() - t < 280);
  await assert.rejects(boot(fake({env: 'disabled'})), /disabled/);
  await assert.rejects(boot(() => Promise.reject(new Error('скрипт не загрузился'))), /не загрузился/);
  await assert.rejects(boot(() => new Promise(() => {}), {init: 60}));
  await assert.rejects(boot(undefined));
});

test('SDK ответил после срока: его ответ ничего не запускает', async () => {
  const s = fake({initMs: 90, mute: true});
  await assert.rejects(boot(s, {init: 30}));
  await sleep(100);
  assert.deepEqual(s.log, ['init']);
});

test('вызовы SDK бросают ошибки: игра этого не замечает', async () => {
  const {sdk, event} = await boot(fake({boom: true}));
  sdk.features.LoadingAPI.ready(); sdk.features.GameplayAPI.start(); sdk.features.GameplayAPI.stop();
  event('lotus_made');
});

test('реклама между забегами: показ и закрытие, награды нет', async () => {
  const s = fake(), {sdk} = await boot(s);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['open', 'close:true']);
  assert.equal(count(s, 'ad.midgame'), 1);
});

test('ролик за награду: открытие, награда, закрытие', async () => {
  const s = fake(), {sdk} = await boot(s);
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
  assert.equal(count(s, 'ad.rewarded'), 1);
});

test('рекламы нет или запрос сорвался: открытия не было, награды нет', async () => {
  for (const ads of ['fail', 'throw', 'reject']) for (const kind of ['showFullscreenAdv', 'showRewardedVideo'])
    assert.deepEqual(await show((await boot(fake({ads}))).sdk, kind), ['error:unopened', 'close:false'], ads + ' ' + kind);
});

test('реклама у игры выключена (adsDisabled): игра узнаёт об этом с первого отказа; обычный отказ рекламу не выключает', async () => {
  const b = await boot(fake({ads: 'off'})), said = [];
  b.target.addEventListener('orangery:ads', e => said.push(e.detail.on));
  /* подсказка игре: частоту держит площадка; в одном перерыве либо реклама между забегами, либо ролик «играть дальше»; игра ждёт ответа площадки */
  assert.deepEqual(b.sdk.orangery, {adGap: 0, either: true, wait: {full: 60000, rew: 60000}});
  assert.deepEqual(await show(b.sdk, 'showRewardedVideo'), ['error:unopened', 'close:false']);
  assert.deepEqual([b.sdk.orangery.ads, said], [false, [false]]);
  await show(b.sdk, 'showFullscreenAdv');
  assert.deepEqual(said, [false], 'второй отказ событие не повторяет');
  const c = await boot(fake({ads: 'fail'})), other = [];
  c.target.addEventListener('orangery:ads', e => other.push(e.detail.on));
  await show(c.sdk, 'showRewardedVideo');
  assert.deepEqual([c.sdk.orangery.ads, other], [undefined, []]);
});

test('сборка первого этапа: рекламы нет с самого запуска', async () => {
  const b = await boot(fake(), {ads: false});
  assert.deepEqual(b.sdk.orangery, {adGap: 0, either: true, wait: {full: 60000, rew: 60000}, ads: false});
});

/* сборка первого этапа отличается от обычной одной строкой window.ORANGERY_ADS=false: проверяется, что переходник в странице её читает */
test('в странице: window.ORANGERY_ADS=false выключает рекламу с запуска, без него реклама есть', async () => {
  const code = readFileSync(root + 'tools/sdk-cg.js', 'utf8');
  const page = async flag => {
    const s = fake(), win = {CrazyGames: {SDK: s}, setTimeout, clearTimeout, setInterval, clearInterval, CustomEvent, document: {addEventListener() {}},
      addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }};
    if (flag !== undefined) win.ORANGERY_ADS = flag;
    win.window = win; vm.runInNewContext(code, win);
    assert.equal(win.__cgShim, undefined);
    return (await win.YaGames.init()).orangery.ads;
  };
  assert.deepEqual([await page(false), await page(undefined), await page(true), await page(0)], [false, undefined, undefined, undefined]);
});

test('после досмотренного ролика реклама между забегами не запрашивается, пока не пройдёт пауза', async () => {
  const s = fake(), {sdk} = await boot(s, {rest: 60});
  assert.deepEqual(await show(sdk, 'showRewardedVideo'), ['open', 'rewarded', 'close:true']);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['close:false'], 'игре отвечают, что показа не было');
  assert.equal(count(s, 'ad.midgame'), 0);
  await sleep(70);
  assert.deepEqual(await show(sdk, 'showFullscreenAdv'), ['open', 'close:true']);
  /* ролик, закрытый с ошибкой, паузу не ставит */
  const q = fake({ads: 'broken'}), b = await boot(q, {rest: 60});
  await show(b.sdk, 'showRewardedVideo');
  await show(b.sdk, 'showFullscreenAdv');
  assert.equal(count(q, 'ad.midgame'), 1);
});

test('показ сорвался после открытия: награды нет, реклама закрыта', async () => {
  for (const kind of ['showFullscreenAdv', 'showRewardedVideo'])
    assert.deepEqual(await show((await boot(fake({ads: 'broken'}))).sdk, kind), ['open', 'error', 'close:false']);
});

test('площадка молчит о рекламе: ложных сигналов нет, опоздавший показ доходит до игры, повторы отброшены', async () => {
  const s = fake({ads: 'hang'}), {sdk} = await boot(s), ev = [];
  show(sdk, 'showRewardedVideo', ev);
  await sleep(60);
  assert.deepEqual(ev, []);
  s.cb.adStarted(); s.cb.adStarted(); s.cb.adFinished(); s.cb.adFinished(); s.cb.adError(cgError('other'));
  assert.deepEqual(ev, ['open', 'rewarded', 'close:true']);
});

test('пауза площадки: подписка принимается, реклама паузу второй раз не шлёт', async () => {
  const {sdk} = await boot(fake()), ev = [], fn = () => ev.push('pause');
  sdk.on('game_api_pause', fn); sdk.on('game_api_resume', fn);
  await show(sdk, 'showFullscreenAdv');
  sdk.off('game_api_pause', fn);
  assert.deepEqual(ev, []);
});

test('идёт ли игра: повторы не шлются, быстрые переключения приходят к верному итогу', async () => {
  const s = fake(), {sdk} = await boot(s), g = sdk.features.GameplayAPI, sent = () => s.log.filter(x => x === 'start' || x === 'stop');
  g.stop(); g.start(); g.start();
  assert.deepEqual(sent(), ['start']);
  g.stop(); g.start();
  assert.deepEqual(sent(), ['start', 'stop'], 'второй start площадка потеряла бы: он ждёт');
  await sleep(70);
  assert.deepEqual(sent(), ['start', 'stop', 'start']);
  g.stop(); g.start();
  await sleep(100);
  assert.equal(sent().at(-1), 'start');
});

test('вкладку скрыли: gameplayStop не шлётся; вернулись, а игра на паузе — шлётся', async () => {
  const doc = Object.assign(new EventTarget(), {hidden: false});
  globalThis.document = doc;
  try {
    const s = fake(), {sdk} = await boot(s), g = sdk.features.GameplayAPI, flip = v => { doc.hidden = v; doc.dispatchEvent(new Event('visibilitychange')); };
    g.start();
    flip(true); g.stop();
    await sleep(60);
    flip(false); g.start();
    await sleep(60);
    assert.deepEqual([count(s, 'start'), count(s, 'stop')], [1, 0]);
    flip(true); g.stop(); flip(false);
    await sleep(20);
    assert.deepEqual([count(s, 'start'), count(s, 'stop')], [1, 1]);
  } finally { delete globalThis.document; }
});

test('happytime: рекорд, лотос и золото дня, и только они', async () => {
  const s = fake(), {event} = await boot(s);
  event('run_over', {record: true, score: 10}); event('lotus_made'); event('daily_done', {medal: 3});
  assert.equal(count(s, 'happytime'), 3);
  for (const [n, d] of [['run_over', {record: false}], ['run_over', {}], ['daily_done', {medal: 2}], ['daily_done', {medal: 1}], ['goal_done'], ['stage_up', {stage: 3}],
    ['game_start'], ['tut_step', {step: 1}], ['tut_skip'], ['tut_done'], ['daily_start'], ['ad_interstitial', {shown: true}], ['ad_rewarded', {tool: 'can', outcome: 'rewarded'}]]) event(n, d);
  assert.equal(count(s, 'happytime'), 3);
});

test('happytime звучит редко: второй праздник подряд пропускается', async () => {
  const s = fake(), {event} = await boot(s, {happy: 50});
  event('lotus_made'); event('run_over', {record: true});
  assert.equal(count(s, 'happytime'), 1);
  await sleep(60);
  event('lotus_made');
  assert.equal(count(s, 'happytime'), 2);
});

test('muteAudio: просьба о тишине при запуске и при каждой смене, без повторов', async () => {
  const s = fake({mute: true}), {mutes} = await boot(s);
  assert.deepEqual(mutes, [true]);
  s.mute(true); s.mute(false); s.mute(false); s.mute(true);
  assert.deepEqual(mutes, [true, false, true]);
  const loud = fake(), b = await boot(loud);
  assert.deepEqual(b.mutes, [], 'тишины не просят — события при запуске нет');
  loud.mute(true);
  assert.deepEqual(b.mutes, [true]);
});

test('сохранения: пустое облако, запись и чтение, мусор вместо записи', async () => {
  const store = {}, rec = {v: 1, best: 4210, name: 'лотос «редкий» 🌸'};
  const {player} = await boot(fake({store}));
  assert.deepEqual(await player.getData(), {});
  await player.setData(rec, true);
  assert.deepEqual(await (await boot(fake({store}))).player.getData(), rec);
  assert.deepEqual(await (await boot(fake({store: {orangery: '{обрыв'}}))).player.getData(), {});
});

test('модуль данных выключен: облака нет и ошибок нет; другая ошибка чтения не выдаётся за пустое облако', async () => {
  const off = (await boot(fake({data: 'dataModuleDisabled'}))).player;
  assert.deepEqual(await off.getData(), {});
  await off.setData({n: 1}, true);
  const bad = (await boot(fake({data: 'other'}))).player;
  await assert.rejects(bad.getData());
  await assert.rejects(bad.setData({n: 1}, true));
});

test('запись больше предела отклоняется, следующая проходит', async () => {
  const s = fake({limit: 50}), {player} = await boot(s);
  await player.getData();
  await assert.rejects(player.setData({pad: 'x'.repeat(80)}, true), e => e.code === 'dataLimitExcedeed');
  await player.setData({n: 2}, true);
  assert.equal(s.store.orangery, '{"n":2}');
});

test('гость вошёл посреди игры: чужая запись не затирается, пустая учётная запись принимает', async () => {
  const s = fake(), {player} = await boot(s);
  await player.getData();
  await player.setData({n: 1}, true);
  s.store.orangery = '{"n":99}';
  await assert.rejects(player.setData({n: 2}, true));
  assert.equal(s.store.orangery, '{"n":99}');
  delete s.store.orangery;
  await player.setData({n: 3}, true);
  assert.equal(s.store.orangery, '{"n":3}');
});

test('сборка: SDK и переходник раньше игры, служебного нет, в архиве один файл, исходник цел', () => {
  /* чужое в dist сборка не трогает. Сравнивать весь список dist до и после нельзя: тесты других площадок в это же время
     пересобирают свои папки, поэтому проверяется своя метка */
  const alien = root + OUT + 'cg-test-alien';
  mkdirSync(alien, {recursive: true}); writeFileSync(alien + '/keep.txt', '1');
  const src = readFileSync(root + 'index.html', 'utf8');
  execFileSync('node', ['tools/build-cg.mjs', '--dev', '--out=' + OUT], {cwd: root});
  assert.equal(readFileSync(root + 'index.html', 'utf8'), src, 'исходный index.html не изменён');
  assert.ok(existsSync(alien + '/keep.txt'), 'чужие сборки на месте');
  const out = readFileSync(root + OUT + 'cg/index.html', 'utf8');
  const tag = out.indexOf('src="https://sdk.crazygames.com/crazygames-sdk-v3.js"'), shim = out.indexOf('root.YaGames = make('), game = out.indexOf('window.YaGames;');
  assert.ok(tag > 0 && tag < shim && shim < game, [tag, shim, game].join());
  assert.equal(out.split('crazygames-sdk-v3.js"').length, 2, 'тег SDK один');
  assert.match(out, /<title>Orangery<\/title>/);
  for (const bad of ['__orangery', 'build-check', 'orangery-build', '<debug>', 'mock-cg', '/sdk.js']) assert.ok(!out.includes(bad), bad);
  assert.deepEqual(execFileSync('unzip', ['-Z1', root + OUT + 'orangery-cg.zip']).toString().trim().split('\n'), ['index.html']);
  assert.equal(execFileSync('unzip', ['-p', root + OUT + 'orangery-cg.zip', 'index.html'], {maxBuffer: 1 << 26}).toString(), out);
  const devOut = readFileSync(root + OUT + 'cg-dev/index.html', 'utf8');
  assert.ok(devOut.includes('<script src="mock-cg.js"></script>\n<script src="sdk-cg.js"></script>') && devOut.includes('window.__orangery=') && !devOut.includes('sdk.crazygames.com'));
  assert.ok(existsSync(root + OUT + 'cg-dev/mock-cg.js') && existsSync(root + OUT + 'cg-dev/sdk-cg.js'));
  /* сборка первого этапа лежит отдельно и обычную не трогает */
  execFileSync('node', ['tools/build-cg.mjs', '--basic', '--out=' + OUT], {cwd: root});
  const basic = readFileSync(root + OUT + 'cg-basic/index.html', 'utf8'), flag = '<script>window.ORANGERY_ADS=false;</script>';
  assert.equal(basic.split(flag).length, 2);
  assert.ok(basic.indexOf(flag) < basic.indexOf('root.YaGames = make(') && !out.includes('ORANGERY_ADS=false'), 'признак стоит до переходника и только в этой сборке');
  assert.equal(basic.replace(flag + '\n', ''), out, 'в остальном сборки одинаковы');
  assert.equal(execFileSync('unzip', ['-p', root + OUT + 'orangery-cg-basic.zip', 'index.html'], {maxBuffer: 1 << 26}).toString(), basic);
  assert.equal(readFileSync(root + OUT + 'cg/index.html', 'utf8'), out, 'обычная сборка на месте');
  assert.ok(existsSync(alien + '/keep.txt'));
  rmSync(alien, {recursive: true, force: true});
});

test('файлы для открытого репозитория: ничего личного, переходник можно встроить', () => {
  for (const f of ['tools/sdk-cg.js', 'tools/build-cg.mjs', 'tools/mock-cg.js']) assert.ok(!/\/Users\/|@[a-z]+\.[a-z]/i.test(readFileSync(root + f, 'utf8')), f);
  assert.ok(!/<\/script/i.test(readFileSync(root + 'tools/sdk-cg.js', 'utf8')));
});
