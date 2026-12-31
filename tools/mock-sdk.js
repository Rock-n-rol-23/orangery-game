/* Макет SDK Яндекс Игр для проверки в браузере. В настоящую сборку не попадает:
   его кладёт рядом с игрой только `node tools/build-yandex.mjs --dev`.

   Настройки: localStorage['mock-sdk'] = JSON
     init:  'ok' | 'hang' | 'fail'          запуск SDK
     ads:   'ok' | 'fail' | 'close' | 'silent' | 'late'
            реклама: показ / ошибка / закрыта без награды и без показа / площадка молчит / открывается через 1,5 с
     cloud: 'ok' | 'fail' | 'slow' | 'bad'  облако: работает / ошибка / ответ через 6 с / мусор вместо записи
     ls:    'off'                           localStorage бросает исключения (как в частном режиме)
     lang:  'ru'
     shortcut: 'ok' | 'no' | 'reject' | 'fail'
            ярлык: можно и игрок согласен / площадка не разрешает / игрок отказался / вызов падает
   Облако лежит в localStorage['mock-cloud']. Журнал вызовов: window.__mock.log. */
(function () {
  const RAW = Storage.prototype, get = RAW.getItem, set = RAW.setItem, del = RAW.removeItem, ls = window.localStorage;
  const rd = k => { try { return get.call(ls, k); } catch (e) { return null; } };
  const wr = (k, v) => { try { set.call(ls, k, v); } catch (e) {} };
  let cfg = {};
  try { cfg = JSON.parse(rd('mock-sdk') || '{}') || {}; } catch (e) {}
  const opt = Object.assign({init: 'ok', ads: 'ok', cloud: 'ok', lang: 'ru'}, cfg);

  if (opt.ls === 'off') {
    const boom = () => { throw new DOMException('localStorage выключен макетом', 'SecurityError'); };
    RAW.getItem = boom; RAW.setItem = boom; RAW.removeItem = boom;
  }

  const log = [], handlers = {};
  const emit = name => (handlers[name] || []).slice().forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  const later = (ms, fn) => setTimeout(fn, ms);

  /* плашка вместо рекламы */
  function plate(text, ms, done) {
    const el = document.createElement('div');
    el.id = 'mock-ad';
    el.textContent = text;
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(0,0,0,.86);color:#fff;font:600 20px system-ui,sans-serif';
    document.body.appendChild(el);
    later(ms, () => { el.remove(); done(); });
  }
  function ad(kind, cb) {
    cb = cb || {};
    log.push(kind === 'rew' ? 'adv.rew' : 'adv.full');
    if (opt.ads === 'fail') { later(60, () => { cb.onError && cb.onError(new Error('макет: реклама не загрузилась')); cb.onClose && cb.onClose(false); }); return; }
    if (opt.ads === 'close') { later(60, () => { cb.onClose && cb.onClose(false); }); return; }
    if (opt.ads === 'silent') return;
    if (opt.ads === 'late') { later(1500, () => show(kind, cb)); return; }
    show(kind, cb);
  }
  function show(kind, cb) {
    emit('game_api_pause');
    cb.onOpen && cb.onOpen();
    plate(kind === 'rew' ? 'макет: ролик за награду' : 'макет: реклама между забегами', 1200, () => {
      if (kind === 'rew' && cb.onRewarded) cb.onRewarded();
      cb.onClose && cb.onClose(true);
      emit('game_api_resume');
    });
  }

  let playing = false;
  const ysdk = {
    environment: {i18n: {lang: opt.lang, tld: 'ru'}},
    features: {
      LoadingAPI: {ready() { log.push('ready'); }},
      GameplayAPI: {
        start() { log.push('gp.start'); playing = true; },
        stop() { log.push('gp.stop'); playing = false; }
      }
    },
    adv: {
      showFullscreenAdv(o) { ad('full', o && o.callbacks); },
      showRewardedVideo(o) { ad('rew', o && o.callbacks); }
    },
    /* буфер обмена площадки: текст запоминается в __mock.copied. clip:'fail' — площадка сразу отказывает,
       'slow' — отказывает через 6 с, 'hang' — не отвечает никогда (у настоящего метода нет срока) */
    shortcut: {
      canShowPrompt() {
        log.push('shortcut.can');
        if (opt.shortcut === 'fail') return Promise.reject(new Error('макет: ярлык недоступен'));
        return Promise.resolve({canShow: opt.shortcut !== 'no'});
      },
      showPrompt() {
        log.push('shortcut.show');
        if (opt.shortcut === 'fail') return Promise.reject(new Error('макет: ярлык недоступен'));
        return new Promise(res => later(300, () => res({outcome: opt.shortcut === 'reject' ? 'rejected' : 'accepted'})));
      }
    },
    clipboard: {
      writeText(text) {
        log.push('clipboard');
        if (opt.clip === 'fail') return Promise.reject(new Error('макет: буфер недоступен'));
        if (opt.clip === 'slow') return new Promise((res, rej) => later(6000, () => rej(new Error('макет: буфер ответил поздно'))));
        if (opt.clip === 'hang') return new Promise(() => {});
        __mock.copied = String(text);
        return Promise.resolve();
      }
    },
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
    off(name, fn) { handlers[name] = (handlers[name] || []).filter(f => f !== fn); },
    getPlayer() {
      log.push('getPlayer');
      const player = {
        getUniqueID: () => 'mock-player',
        getData() {
          log.push('getData');
          return new Promise((res, rej) => {
            if (opt.cloud === 'fail') { later(80, () => rej(new Error('макет: облако недоступно'))); return; }
            if (opt.cloud === 'bad') { later(80, () => res({v: 1, ts: 'нет', best: 'много', herb: 7, run: 'x'})); return; }
            let d = {};
            try { d = JSON.parse(rd('mock-cloud') || '{}') || {}; } catch (e) {}
            later(opt.cloud === 'slow' ? 6000 : 80, () => res(d));
          });
        },
        setData(data) {
          log.push('setData');
          __mock.writes.push(Date.now());
          return new Promise((res, rej) => {
            if (opt.cloud === 'fail') { later(80, () => rej(new Error('макет: облако недоступно'))); return; }
            wr('mock-cloud', JSON.stringify(data));
            later(40, res);
          });
        }
      };
      return opt.cloud === 'fail' ? Promise.reject(new Error('макет: игрок недоступен')) : Promise.resolve(player);
    }
  };

  const __mock = window.__mock = {
    log, opt, writes: [],
    get playing() { return playing; },
    pause(v) { emit(v ? 'game_api_pause' : 'game_api_resume'); },
    /* настройка на следующий запуск: __mock.set({ads:'close'}) и перезагрузка */
    set(o) { wr('mock-sdk', JSON.stringify(Object.assign({}, cfg, o))); },
    reset() { try { del.call(ls, 'mock-sdk'); del.call(ls, 'mock-cloud'); } catch (e) {} },
    cloud(v) { if (v === undefined) { try { return JSON.parse(rd('mock-cloud') || 'null'); } catch (e) { return null; } } wr('mock-cloud', JSON.stringify(v)); }
  };

  window.YaGames = {
    init() {
      log.push('init');
      if (opt.init === 'hang') return new Promise(() => {});
      if (opt.init === 'fail') return Promise.reject(new Error('макет: SDK не запустился'));
      return new Promise(res => later(50, () => res(ysdk)));
    }
  };
})();
