/* Макет GameDistribution SDK (gdsdk) для проверки в браузере. В настоящую сборку не попадает:
   его кладёт рядом с игрой только `node tools/build-gd.mjs --dev`, вместо скрипта площадки.

   Настройки: localStorage['mock-gd'] = JSON
     init:   'ok' | 'fail' | 'hang'         SDK_READY / SDK_ERROR без gdsdk / полная тишина
     ads:    'ok' | 'fail' | 'hang' | 'closed' | 'empty' | 'broken' | 'stuck'
             реклама: показ / отказ без паузы / showAd не отвечает / ролик закрыт раньше времени / завершилась без показа /
             пауза есть, а ролик не пошёл / ролик начался, конца нет
     splash: true                           SDK сам ставит паузу своей заставкой до первого нажатия
   Журнал вызовов: window.__mock.log. Своё событие: __mock.emit('SDK_GAME_PAUSE'). */
(function () {
  'use strict';
  const ls = window.localStorage;
  let cfg = {};
  try { cfg = JSON.parse(ls.getItem('mock-gd') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', splash: false}, cfg);
  const log = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const emit = name => {
    log.push('event:' + name);
    const o = window.GD_OPTIONS;
    try { if (o && o.onEvent) o.onEvent({name, message: 'макет', status: 'success'}); } catch (e) { console.error(e); }
  };
  function plate(text) {
    const el = document.createElement('div');
    el.id = 'mock-ad';
    el.textContent = text;
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
    document.body.appendChild(el);
    return el;
  }

  let running = false;
  async function flow(type) {
    const rewarded = type === 'rewarded';
    await wait(150);
    if (opt.ads === 'hang') return new Promise(() => {});
    if (opt.ads === 'fail') { emit('AD_ERROR'); emit('SDK_GAME_START'); throw 'макет: рекламы нет'; }
    if (opt.ads === 'empty') { emit('SDK_GAME_START'); return; }
    emit('SDK_GAME_PAUSE');
    if (opt.ads === 'broken') { await wait(200); emit('AD_ERROR'); emit('SDK_GAME_START'); return; }
    const el = plate(rewarded ? 'макет GD: ролик за награду' : 'макет GD: реклама');
    emit('STARTED');
    if (opt.ads === 'stuck') { await wait(1200); el.remove(); return new Promise(() => {}); }
    await wait(1200);
    el.remove();
    if (opt.ads === 'closed') emit('SKIPPED');
    else { emit('COMPLETE'); if (rewarded) emit('SDK_REWARDED_WATCH_COMPLETE'); }
    emit('SDK_GAME_START');
  }

  const gdsdk = {
    showAd(type) {
      type = type || 'interstitial';
      log.push('showAd:' + type);
      if (running) return Promise.resolve();
      running = true;
      return flow(type).finally(() => { running = false; });
    },
    preloadAd(type) { log.push('preloadAd:' + type); return opt.ads === 'fail' ? Promise.reject(new Error('макет: рекламы нет')) : wait(100); },
    cancelAd() { log.push('cancelAd'); return Promise.resolve(); },
    openConsole() { log.push('openConsole'); }
  };

  window.__mock = {
    log, opt, emit,
    /* настройка на следующий запуск: __mock.set({ads:'fail'}) и перезагрузка */
    set(o) { try { ls.setItem('mock-gd', JSON.stringify(Object.assign({}, cfg, o))); } catch (e) {} },
    reset() { try { ls.removeItem('mock-gd'); } catch (e) {} }
  };

  log.push('init');
  if (opt.init === 'hang') return;
  if (opt.init === 'fail') { setTimeout(() => emit('SDK_ERROR'), 50); return; }
  window.gdsdk = gdsdk;
  setTimeout(() => {
    if (opt.splash) {
      emit('SDK_GAME_PAUSE');
      const el = plate('макет GD: заставка, нажмите');
      el.addEventListener('click', () => { el.remove(); emit('SDK_GAME_START'); }, {once: true});
    }
    emit('SDK_READY');
  }, 50);
})();
