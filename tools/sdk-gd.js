/* Переходник для GameDistribution: поверх их HTML5 SDK (gdsdk) отдаёт игре тот же набор вызовов, что SDK Яндекс Игр (window.YaGames).
   Сама игра о GameDistribution ничего не знает: её слой площадки (PF в index.html) работает с этим объектом как с SDK Яндекса.
   В сборку файл встраивается целиком (tools/build-gd.mjs), после настроек GD_OPTIONS и до тега самого SDK: так ни одно событие не пропадёт.
   Скрипт SDK подключается тегом с адреса площадки: копию в архив класть нельзя.

   Сверено с документацией GameDistribution 31.12.2026:
   - https://github.com/GameDistribution/GD-HTML5 (README: список событий)
   - https://github.com/GameDistribution/GD-HTML5/wiki/SDK-Implementation (GD_OPTIONS, адрес загрузчика, события, реклама перед игрой)
   - https://github.com/GameDistribution/GD-HTML5/wiki/Rewarded-Ads (showAd('rewarded'), preloadAd, награда)
   - https://gamedistribution.com/developers/faq/ (раздел GD's SDK integration: Getting Started, Interstitial Ads, Rewarded Ads, Preroll Ads)
   - https://gamedistribution.com/developers/quality-guidelines/ (запреты: чужая реклама, внешние ссылки, аналитика; обязателен английский язык)
   Прежний адрес https://gamedistribution.com/sdk/html5 в этот день отвечал 404.

   Что чем закрыто:
   - запуск: ждём события SDK_READY. Скрипт не загрузился (блокировщик рекламы, нет сети) — отказ сразу; SDK молчит — отказ через 20 секунд;
     пришла SDK_ERROR — даём ещё 3 секунды: ошибка бывает и несмертельной. После отказа игра идёт без площадки;
   - реклама: gdsdk.showAd('interstitial') и gdsdk.showAd('rewarded'). Реклама на экране — это SDK_GAME_PAUSE. Нет SDK_GAME_PAUSE — рекламы не было,
     даже если вызов завершился без ошибки: частые показы площадка пропускает сама. Конец показа — SDK_GAME_START.
     Если за паузой пришла только AD_ERROR, а признаков ролика (STARTED, IMPRESSION и других) не было, игре сообщается, что открытия не случилось
     (onError с признаком unopened). Награда — только по SDK_REWARDED_WATCH_COMPLETE, завершение showAd наградой не считается;
   - реклама перед игрой: площадка просит её в момент, когда игрок сам начинает игру (кнопки Start, Play, Continue), и запрещает
     рекламу без действия игрока и посреди игры. Поэтому вызов showAd один, по первому GameplayAPI.start, если перед ним было
     нажатие игрока (не раньше TAP мс). Игра стоит на паузе всё время, пока запрос жив (показ, отказ или срок PRE): отпустить её
     раньше нельзя, реклама открылась бы посреди хода. Касание игры эту паузу не снимает.
     Игра открылась сразу в забеге (нажатия не было) или SDK сам показал свою заставку — вызова нет: первой будет реклама
     между забегами. Любая запрошенная реклама считается первой: отдельной рекламы перед игрой после неё нет.
     Отменить запрос SDK не даёт (в документации такого вызова нет). Если площадка молчала весь срок, а реклама всё же
     открылась позже, игра встанет на паузу по SDK_GAME_PAUSE;
   - срок ожидания: игре подсказано ждать открытия рекламы 20 секунд между забегами и 30 секунд для ролика (orangery.wait)
     вместо её обычных 12 и 20: реклама площадки грузится небыстро, а отпущенную игру она застала бы посреди хода.
     Сам запрос живёт дольше, WAIT (минуту): ролик, который открылся после срока игры, всё равно ставит её на паузу
     и отдаёт награду;
   - ролик за награду подгружается заранее (preloadAd), после запуска и после каждого показа: так советует документация;
   - пауза: SDK_GAME_PAUSE → game_api_pause, SDK_GAME_START → game_api_resume, и во время показа, и вне его (заставка SDK, его магазин).
     Навсегда пауза не останется: её снимают SDK_GAME_START, завершение showAd (плюс 5 секунд), SDK_ERROR без ролика (плюс 5 секунд),
     касание самой игры (значит, её ничто не закрывает) и предел в 3 минуты. Пока игра на события не подписана, вместо паузы
     выключается звук (событие orangery:mute);
   - сохранения: облака у GameDistribution нет. getPlayer отвечает сразу, getData отдаёт null («в облаке пусто»), setData сразу соглашается.
     Поэтому игра не ждёт, не повторяет чтение (повторы идут только после ошибки) и ничего не сливает: местная запись остаётся как была.
     Отказ вместо null дал бы пять повторов по 15 секунд;
   - язык: SDK его не сообщает, берётся язык браузера.
   Буфера обмена и ярлыка у площадки нет: игра обходится своими средствами. */
(function (root) {
  'use strict';
  var TAG = 'gamedistribution-jssdk';
  /* события, которые бывают, только когда ролик действительно идёт */
  var LIVE = ['STARTED', 'IMPRESSION', 'FIRST_QUARTILE', 'MIDPOINT', 'THIRD_QUARTILE', 'COMPLETE', 'SKIPPED', 'USER_CLOSE', 'SDK_REWARDED_WATCH_COMPLETE'];
  /* get: отдаёт gdsdk; он появляется позже переходника, а под блокировщиком не появляется вовсе */
  function make(get, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    /* INIT: срок SDK_READY. ERR: сколько ждём после SDK_ERROR до запуска. WAIT: сколько ждём открытия рекламы (игра отпускает игрока раньше сама,
       но опоздавшая реклама ещё может открыться и отдать награду). GRACE: события SDK приходят чуть позже, чем завершается showAd.
       TAIL: сколько ждём награду после конца показа. HANG: сколько пауза живёт после завершения showAd или ошибки. LIMIT: предел паузы.
       TOUCH: касания в первые секунды паузы не считаются: реклама ещё не успела закрыть игру */
    var INIT = num(opt.init, 20000), ERR = num(opt.err, 3000), WAIT = num(opt.wait, 60000), GRACE = num(opt.grace, 300);
    /* сколько сама игра ждёт открытия рекламы (подсказка orangery.wait): между забегами и ролика за награду */
    var ASK_FULL = num(opt.askFull, 20000), ASK_REW = num(opt.askRew, 30000);
    var TAIL = num(opt.tail, 800), HANG = num(opt.hang, 5000), LIMIT = num(opt.limit, 175000), TOUCH = num(opt.touch, 3000);
    /* реклама перед игрой. TAP: нажатие игрока считается свежим. PRE: срок запроса; всё это время игра стоит. Отпустить её раньше,
       чем запрос закончился, нельзя: реклама открылась бы посреди хода, а площадка требует показывать её только вне игры */
    var TAP = num(opt.tap, 1500), PRE = num(opt.pre, 12000);
    var later = function (fn, ms) { return root.setTimeout(fn, ms); }, stop = function (t) { if (t) root.clearTimeout(t); };
    var call = function (fn, v) { if (typeof fn === 'function') try { fn(v); } catch (e) {} };

    /* ---- пауза ---- */
    var handlers = {}, held = false, seen = false, heldAt = 0, limit = 0, muted = false;
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { call(fn); }); };
    var mute = function (on) { muted = on; call(opt.mute, on); };
    function hold() {
      seen = true;
      if (held) return;
      held = true; heldAt = Date.now();
      limit = later(function () { release(); if (show && show.opened) finish(show); }, LIMIT);
      if (!(handlers.game_api_pause || []).length) mute(true);
      emit('game_api_pause');
    }
    function release() {
      if (!held) return;
      held = false; stop(limit);
      if (muted) mute(false);
      emit('game_api_resume');
    }

    /* ---- реклама: один показ за раз ---- */
    var show = null;
    function preload() {
      try {
        var g = get();
        if (g && typeof g.preloadAd === 'function') { var p = g.preloadAd('rewarded'); if (p && typeof p.then === 'function') p.then(null, function () {}); }
      } catch (e) {}
    }
    function end(s) {
      if (s.over) return false;
      s.over = true; s.timers.forEach(stop); if (show === s) show = null;
      /* пауза, поставленная на время запроса рекламы перед игрой, с концом запроса снимается */
      if (s.pre) release();
      if (s.rewarded) later(preload, 0);
      return true;
    }
    function fail(s, text, unopened) {
      if (!end(s)) return;
      var e = new Error('gd: ' + text);
      if (unopened) e.unopened = true;
      call(s.cb.onError, e); call(s.cb.onClose, false);
    }
    function finish(s) {
      if (s.over) return;
      if (s.err && !s.live) { fail(s, 'показ сорвался', true); return; }
      end(s);
      call(s.cb.onClose, s.rewarded ? s.got : true);
    }
    function open(s) { if (s.opened) return; s.opened = true; stop(s.wait); call(s.cb.onOpen); }
    var plan = function (s, fn, ms) { var t = later(function () { if (!s.over) fn(); }, ms); s.timers.push(t); return t; };
    function settled(s, text) {
      if (s.over || s.settled) return;
      s.settled = true;
      plan(s, function () {
        if (!s.opened) fail(s, text || 'рекламы нет');
        else if (!held) finish(s);
        else plan(s, function () { release(); finish(s); }, HANG);
      }, GRACE);
    }
    function ad(type, cb, pre) {
      var s = {cb: cb || {}, rewarded: type === 'rewarded', pre: !!pre, opened: false, live: false, err: false, got: false, settled: false, over: false, timers: [], wait: 0};
      var refuse = function (text) { later(function () { fail(s, text); }, 0); };
      if (show || held) { refuse('другая реклама ещё не закончилась'); return; }
      var g = null;
      try { g = get(); } catch (e) {}
      if (!g || typeof g.showAd !== 'function') { refuse('SDK недоступен'); return; }
      show = s;
      /* любая запрошенная реклама — первая: отдельной рекламы перед игрой после неё уже не будет */
      preroll = true;
      s.wait = plan(s, function () { fail(s, 'площадка молчит'); }, pre ? PRE : WAIT);
      var p;
      try { p = Promise.resolve(g.showAd(type)); } catch (e) { p = Promise.reject(e); }
      p.then(function () { settled(s); }, function (e) { settled(s, String((e && e.message) || e || 'отказ')); });
    }
    var preroll = false, tapAt = -Infinity;
    function first() {
      if (preroll || opt.preroll === false) return;
      preroll = true;
      if (seen || Date.now() - tapAt > TAP) return;
      ad('interstitial', {}, true);
      /* игра стоит, пока запрос не закончится: показом, отказом или сроком PRE (пауза снимается в end) */
      if (show && show.pre) hold();
    }

    /* ---- события SDK ---- */
    var state = '', wake = null, grace = 0;
    var answer = function (v) { if (state) return; state = v; if (wake) wake(); };
    function onEvent(e) {
      var name = e && e.name, s = show;
      if (s && LIVE.indexOf(name) >= 0) s.live = true;
      if (name === 'SDK_READY') { if (!state) later(preload, 0); answer('ready'); }
      else if (name === 'SDK_GAME_PAUSE') { hold(); if (s) open(s); }
      else if (name === 'SDK_GAME_START') {
        release();
        if (!s || !s.opened) return;
        if (!s.rewarded || s.got) finish(s);
        else plan(s, function () { finish(s); }, TAIL);
      } else if (name === 'SDK_REWARDED_WATCH_COMPLETE') {
        if (!s || !s.rewarded || s.got) return;
        open(s); s.got = true; call(s.cb.onRewarded);
        if (!held) plan(s, function () { finish(s); }, TAIL);
      } else if (name === 'AD_ERROR') { if (s) s.err = true; }
      else if (name === 'SDK_ERROR') {
        if (!state) { if (!grace) grace = later(function () { answer('error'); }, ERR); return; }
        /* документация просит возвращать звук и по SDK_ERROR; если ролик уже идёт, ждём его конца */
        if (s && s.opened && !s.live) plan(s, function () { if (!s.live) { s.err = true; release(); finish(s); } }, HANG);
      }
    }

    var player = {
      getData: function () { return Promise.resolve(null); },
      setData: function () { return Promise.resolve(); }
    };
    var sdk = {
      environment: {i18n: {lang: String(opt.lang || 'en'), tld: 'com'}},
      /* подсказка игре: свою паузу между показами рекламы не держать, спрашивать площадку на каждом перерыве между забегами;
         открытия рекламы ждать дольше обычного (ASK_*): реклама площадки грузится небыстро, а отпущенную игру она застала бы посреди хода */
      orangery: {adGap: 0, wait: {full: ASK_FULL, rew: ASK_REW}},
      features: {LoadingAPI: {ready: function () {}}, GameplayAPI: {start: first, stop: function () {}}},
      adv: {
        showFullscreenAdv: function (o) { ad('interstitial', o && o.callbacks); },
        showRewardedVideo: function (o) { ad('rewarded', o && o.callbacks); }
      },
      on: function (name, fn) {
        (handlers[name] = handlers[name] || []).push(fn);
        /* пауза началась раньше, чем игра подписалась */
        if (name === 'game_api_pause' && held) later(function () { if (held && handlers[name].indexOf(fn) >= 0) call(fn); }, 0);
      },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };

    var started = null;
    return {
      /* сроки, с которыми работает переходник: для проверок */
      limits: {tap: TAP, pre: PRE, wait: WAIT, limit: LIMIT, touch: TOUCH},
      onEvent: onEvent,
      /* скрипт SDK не загрузился */
      blocked: function () { answer('blocked'); },
      /* игрок коснулся самой игры, а не того, что лежит поверх неё */
      /* любое нажатие игрока на странице: от него отсчитывается «игрок сам начал игру» */
      tap: function () { tapAt = Date.now(); },
      touch: function () {
        /* запрос рекламы перед игрой ещё не открылся: игра стоит нарочно, касание её не отпускает */
        if (held && (!show || (show.pre && show.opened)) && Date.now() - heldAt >= TOUCH) { release(); if (show && show.opened) finish(show); }
      },
      init: function () {
        if (started) return started;
        started = new Promise(function (res, rej) {
          var t = later(function () { answer('timeout'); }, INIT);
          wake = function () { stop(t); stop(grace); if (state === 'ready') res(sdk); else rej(new Error('gd: SDK не запустился (' + state + ')')); };
          if (state) wake();
        });
        return started;
      }
    };
  }
  /* для проверок: фабрика доступна, только если её попросили */
  if (root.__shimTest) root.__gdShim = make;
  if (root.GD_OPTIONS && root.document) {
    var lang = 'en';
    try { lang = root.navigator.language || lang; } catch (e) {}
    var shim = make(function () { return root.gdsdk; }, {
      lang: lang,
      mute: function (on) { root.dispatchEvent(new root.CustomEvent('orangery:mute', {detail: {on: on}})); }
    });
    root.GD_OPTIONS.onEvent = shim.onEvent;
    root.addEventListener('error', function (e) { if (e && e.target && e.target.id === TAG) shim.blocked(); }, true);
    root.document.addEventListener('keydown', function () { shim.tap(); }, true);
    root.document.addEventListener('pointerdown', function (e) {
      shim.tap();
      var stage = root.document.getElementById('stage');
      if (stage && e.target && stage.contains(e.target)) shim.touch();
    }, true);
    root.YaGames = {init: shim.init};
  }
})(typeof window !== 'undefined' ? window : globalThis);
