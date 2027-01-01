/* Макет PokiSDK для проверки в браузере. В настоящую сборку не попадает:
   его кладёт рядом с игрой только `node tools/build-poki.mjs --dev`, вместо скрипта с адреса Poki.

   Настройки: localStorage['mock-poki'] = JSON
     init: 'ok' | 'fail' | 'hang'           запуск SDK: ответ / отказ / молчание
     ads:  'ok' | 'none' | 'fail' | 'closed' | 'hang' | 'late' | 'stuck'
           реклама: показ / показывать нечего / вызов падает / ролик без награды / площадка молчит /
           открывается через 15 с / открылась и не закончилась
     lang: 'en'                             ответ getLanguage()
   Журнал вызовов: window.__mock.log. Нарушения правил Poki (два одинаковых события подряд, событие во время рекламы,
   gameplayStart до первого ввода) складываются в window.__mock.bad и пишутся в консоль. */
(function () {
  'use strict';
  const ls = (() => { try { return window.localStorage; } catch (e) { return null; } })();
  let cfg = {};
  try { cfg = JSON.parse(ls.getItem('mock-poki') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', lang: 'en'}, cfg);
  const log = [], bad = [];
  const later = (ms, fn) => setTimeout(fn, ms);
  let last = '', inAd = false, input = false, playing = false;
  for (const n of ['pointerdown', 'keydown']) window.addEventListener(n, () => { input = true; }, true);
  const wrong = text => { bad.push(text); console.error('макет Poki: ' + text); };
  const event = name => {
    if (inAd) wrong(name + ' во время рекламы');
    if (last === name) wrong(name + ' два раза подряд');
    if (name === 'gameplayStart' && !input) wrong('gameplayStart до первого ввода');
    log.push(name); last = name;
    if (name !== 'gameLoadingFinished') playing = name === 'gameplayStart';
  };

  /* плашка вместо рекламы */
  function plate(text, ms) {
    return new Promise(res => {
      const el = document.createElement('div');
      el.id = 'mock-ad';
      el.textContent = text;
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
      document.body.appendChild(el);
      if (ms) later(ms, () => { el.remove(); res(); });
    });
  }
  function ad(kind, onStart) {
    log.push(kind);
    if (playing) wrong(kind + ' без gameplayStop перед ним');
    const show = async () => {
      inAd = true;
      if (typeof onStart === 'function') onStart();
      await plate(kind === 'rewardedBreak' ? 'макет Poki: ролик за награду' : 'макет Poki: реклама между забегами', opt.ads === 'stuck' ? 0 : 1200);
      inAd = false;
      return kind === 'rewardedBreak' ? opt.ads !== 'closed' : undefined;
    };
    if (opt.ads === 'hang') return new Promise(() => {});
    if (opt.ads === 'fail') return new Promise((res, rej) => later(60, () => rej(new Error('макет: реклама сорвалась'))));
    if (opt.ads === 'none') return new Promise(res => later(60, () => res(kind === 'rewardedBreak' ? false : undefined)));
    return new Promise(res => later(opt.ads === 'late' ? 15000 : 60, () => res(show())));
  }

  window.PokiSDK = {
    init() {
      log.push('init');
      if (opt.init === 'hang') return new Promise(() => {});
      return new Promise((res, rej) => later(50, () => opt.init === 'fail' ? rej(new Error('макет: SDK не запустился')) : res()));
    },
    gameLoadingFinished() { event('gameLoadingFinished'); },
    gameplayStart() { event('gameplayStart'); },
    gameplayStop() { event('gameplayStop'); },
    commercialBreak(onStart) { return ad('commercialBreak', onStart); },
    rewardedBreak(onStart) { return ad('rewardedBreak', onStart); },
    getLanguage() { return opt.lang; },
    measure(category, what, action) {
      if (inAd) wrong('measure во время рекламы');
      log.push('measure:' + [category, what, action].join('/'));
    }
  };
  window.__mock = {
    log, bad, opt,
    get playing() { return playing; },
    /* настройка на следующий запуск: __mock.set({ads:'hang'}) и перезагрузка */
    set(o) { try { ls.setItem('mock-poki', JSON.stringify(Object.assign({}, cfg, o))); } catch (e) {} },
    reset() { try { ls.removeItem('mock-poki'); } catch (e) {} }
  };
})();
