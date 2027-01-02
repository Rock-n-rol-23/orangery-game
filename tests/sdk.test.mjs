import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PURE} from './pure.mjs';
import {testOut} from './build-out.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = testOut('sdk-test-');
const src = readFileSync(root + 'index.html', 'utf8');
const from = src.indexOf('const PF=(()=>{'), to = src.indexOf('\n})();\n', from);
assert.ok(from > 0 && to > from, 'слой площадки в index.html не найден');
const PF_CODE = src.slice(from, to + 6);

function fakeYa() {
  const log = [];
  const y = {
    log,
    environment: {i18n: {lang: 'ru'}},
    features: {
      LoadingAPI: {ready() { log.push('ready'); }},
      GameplayAPI: {start() { log.push('start'); }, stop() { log.push('stop'); }}
    },
    adv: {
      showFullscreenAdv(o) {
        log.push('full');
        const cb = (o && o.callbacks) || {};
        cb.onOpen && cb.onOpen();
        cb.onClose && cb.onClose(true);
      },
      showRewardedVideo(o) {
        log.push('rew');
        const cb = (o && o.callbacks) || {};
        cb.onOpen && cb.onOpen();
        cb.onRewarded && cb.onRewarded();
        cb.onClose && cb.onClose(true);
      }
    },
    on() {},
    getPlayer: () => Promise.resolve({getData: () => Promise.resolve({}), setData: () => Promise.resolve()})
  };
  return y;
}

async function layer() {
  const y = fakeYa();
  const PF = new Function('window', 'navigator', 'PURE', PF_CODE + ';return PF;')({YaGames: {init: () => Promise.resolve(y)}}, {onLine: true}, PURE);
  const pauses = [];
  PF.onPause((on, why) => pauses.push((on ? 'pause:' : 'resume:') + why));
  await PF.init();
  return {PF, y, pauses};
}

test('LoadingAPI.ready уходит площадке один раз, даже если игра зовёт ready повторно', async () => {
  const {PF, y} = await layer();
  PF.ready(); PF.ready(); PF.ready();
  assert.deepEqual(y.log.filter(x => x === 'ready'), ['ready']);
});

test('повторный gameplayStart и gameplayStop подряд площадке не уходят', async () => {
  const {PF, y} = await layer();
  PF.play(true); PF.play(true); PF.play(true);
  PF.play(false); PF.play(false);
  PF.play(true);
  assert.deepEqual(y.log.filter(x => x === 'start' || x === 'stop'), ['start', 'stop', 'start']);
});

test('реклама ставит игру на паузу и снимает её после закрытия', async () => {
  const {PF, pauses} = await layer();
  assert.equal(await PF.fullscreen(), true);
  assert.equal(await PF.rewarded(), 'rewarded');
  assert.deepEqual(pauses, ['pause:ad', 'resume:ad', 'pause:ad', 'resume:ad']);
});

test('уход со вкладки и реклама глушат звук и останавливают игру', () => {
  assert.ok(src.includes("document.addEventListener('visibilitychange',()=>{setPaused(document.hidden,'tab')"));
  assert.ok(src.includes('SND.hidden(p||extMute)'));
  assert.ok(src.includes("hold(true)") && src.includes("pauseFn(v,'ad')"));
  assert.ok(src.includes('function setPaused(v,why)'));
  assert.ok(src.includes('syncPlay()'));
  assert.ok(src.includes("PF.onPause((v,why)=>setPaused(v,why||'pf'))"));
});

test('без рекламы площадки ролик за инструмент не предлагается', () => {
  const stuck = {on: false, tut: false, mode: 'free', adCans: 0, fails: 0, lastAdAt: 0, cans: 0, shovels: 0, hasEmpty: true, digs: 1};
  assert.equal(PURE.adOpen(stuck), false);
  assert.equal(PURE.adTool(stuck), null);
  assert.equal(PURE.adOpen({...stuck, on: true}), true);
});

test('CrazyGames Basic: в сборке нет рекламы, кнопки ролика от этого не рисуются', () => {
  execFileSync('node', ['tools/build-cg.mjs', '--basic', '--out=' + OUT], {cwd: root});
  const basic = readFileSync(root + OUT + 'cg-basic/index.html', 'utf8');
  assert.ok(basic.includes('<script>window.ORANGERY_ADS=false;</script>'));
  assert.ok(!readFileSync(root + 'index.html', 'utf8').includes('ORANGERY_ADS=false'));
  assert.ok(src.includes("PF.ads!==false") && src.includes('function adsGone()') && src.includes("const reviveOk=()=>!!over&&mode==='free'&&!tut&&!revived&&PF.on&&PF.ads!==false"));
  assert.ok(src.includes("on:PF.on&&PF.ads!==false"));
  assert.ok(basic.includes("PF.ads!==false") && basic.includes('function adsGone()') && basic.includes('window.ORANGERY_ADS=false'));
  assert.ok(!basic.includes('id="revive"') || basic.includes('PF.ads!==false'));
  assert.ok(existsSync(root + OUT + 'orangery-cg-basic.zip'));
});
