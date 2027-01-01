/* Переходник для CrazyGames: поверх CrazyGames SDK v3 отдаёт игре тот же набор вызовов, что SDK Яндекс Игр (window.YaGames).
   Сама игра о CrazyGames ничего не знает: её слой площадки (PF в index.html) работает с этим объектом как с SDK Яндекса.
   В сборку для CrazyGames файл встраивается целиком (tools/build-cg.mjs), сразу после тега со скриптом SDK.

   Сверено с документацией площадки 31.12.2026 (SDK 3.8.4):
     https://docs.crazygames.com/sdk/intro/          адрес скрипта, init, окружения local / crazygames / disabled
     https://docs.crazygames.com/sdk/video-ads/      requestAd и его колбэки, коды отказов
     https://docs.crazygames.com/sdk/game/           gameplayStart/Stop, loadingStart/Stop, happytime, settings.muteAudio
     https://docs.crazygames.com/sdk/data/           модуль данных, предел 1 МБ
     https://docs.crazygames.com/sdk/user/           systemInfo.locale
     https://docs.crazygames.com/requirements/ads/ и /requirements/technical/, /requirements/gameplay/, /requirements/account-integration/
     https://sdk.crazygames.com/crazygames-sdk-v3.d.ts   типы
   Чего в документации нет и что взято из кода самого скрипта SDK 3.8.4, помечено словами «по коду SDK».

   Что чем закрыто:
   - запуск: тег SDK загружается без остановки страницы (async), переходник ждёт появления window.CrazyGames и зовёт SDK.init().
     Скрипт не загрузился, SDK молчит дольше 20 секунд или отвечает окружением disabled (чужой домен: там любой вызов бросает
     ошибку, а init отвечает только через 7 секунд) — запуск считается несостоявшимся, игра идёт без площадки;
   - реклама: ad.requestAd('midgame' | 'rewarded'). adStarted → onOpen, adFinished → (onRewarded) → onClose(true),
     adError → onError → onClose(false). До adStarted рекламы на экране не было, и отказ уходит с признаком unopened.
     Паузу между показами площадка держит сама (отказ adCooldown), своей паузы здесь нет: документация просит об этом прямо.
     Площадка отвечает на каждый запрос (adFinished или adError) и просит держать игру до ответа («Block the UI until either
     an adFinished or adError event occurs»), поэтому игре подсказано ждать открытия рекламы ASK (минуту), а не свои 12 и 20 секунд
     (orangery.wait). Своего срока у переходника нет: реклама, которая открылась позже, всё равно ставит игру на паузу;
   - либо реклама между забегами, либо ролик «играть дальше»: требования площадки запрещают оба в одном перерыве («you can have
     either a midgame ad and restart, or a 'watch rewarded to keep playing', but not both»). Игре уходит подсказка orangery.either:
     если в конце забега игроку предлагали ролик (инструмент в тупике или второй шанс), реклама между забегами не запрашивается;
   - рекламы у игры нет совсем (отказ adsDisabled: так площадка отвечает, пока игра на первом этапе, Basic Launch): игре сразу
     уходит событие orangery:ads {on:false}, и она убирает кнопки за ролик. Нерабочая кнопка за ролик — причина отказа на проверке.
     Для первого этапа есть отдельная сборка (build-cg.mjs --basic): в ней рекламы нет с самого запуска;
   - после досмотренного ролика реклама между забегами не запрашивается REST (3 минуты): площадка просит не ставить её вслед
     за роликом, который игрок выбрал сам («продолжить за ролик»);
   - идёт ли игра: gameplayStart / gameplayStop. По коду SDK повтор того же вызова раньше чем через секунду молча теряется,
     поэтому переходник помнит, что площадка услышала последним, и досылает недостающее. Когда вкладку скрыли, gameplayStop
     не шлётся: это площадка отслеживает сама и просит о таком не сообщать;
   - загрузка: loadingStart сразу после запуска SDK, loadingStop по LoadingAPI.ready();
   - звук: settings.muteAudio и addSettingsChangeListener → событие orangery:mute {on}. При запуске событие уходит,
     только если площадка уже просит тишину;
   - праздник на странице: happytime() на рекорде, лотосе и золотой медали дня (события orangery:event). Частоту документация
     числом не задаёт («используйте редко, это должен быть особый момент»), здесь не чаще раза в минуту;
   - язык: user.systemInfo.locale, без него английский (так требует площадка);
   - пауза по просьбе площадки (game_api_pause / game_api_resume): такого события у CrazyGames нет, подписка принимается
     и молчит. Скрытую вкладку игра замечает сама;
   - буфер обмена и ярлык: у площадки их нет, игра обходится средствами браузера.

   Сохранения: облако игры ведётся через модуль данных SDK (data), одной строкой JSON в ключе orangery.
   Почему он годится: площадка требует хранить прогресс и предпочитает именно этот способ; данные читаются из памяти
   (SDK загружает их внутри init), поэтому лишнего ожидания нет; предел 1 МБ против нескольких килобайт у записи игры; частые
   записи SDK склеивает сам. У гостя данные лежат в localStorage, после входа площадка переносит их в учётную запись.
   Местное сохранение игры остаётся главным: облако только сливается с ним (PURE.mergeSaves). Правила осторожности:
   - модуль данных выключен (в кабинете не выбран Progress Save через Data Module): облака нет, игре отвечает пустая запись,
     а просьбы записать ничего не делают. Иначе игра повторяла бы попытки весь сеанс;
   - чтение сорвалось по другой причине: игра получает ошибку, а не пустую запись, и до удачного чтения ничего не пишет;
   - гость вошёл в учётную запись посреди игры: по коду SDK данные подменяются на лету. Если там лежит запись, которую игра
     ещё не видела, поверх неё ничего не пишется до следующего запуска: он сольёт её с местной.
   Известное ограничение: местное сохранение общее для всех, кто играет в одном браузере, как и в сборках для других площадок. */
(function (root) {
  'use strict';
  /* sdk: объект window.CrazyGames.SDK или функция, которая отдаёт обещание с ним */
  function make(sdk, opt) {
    opt = opt || {};
    /* INIT: срок на запуск вместе с загрузкой скрипта. STEP: пауза между одинаковыми вызовами gameplay (секунда площадки с запасом).
       HAPPY: пауза между праздниками */
    var num = function (v, d) { return v === undefined ? d : v; };
    var INIT = num(opt.init, 20000), STEP = num(opt.step, 1100), HAPPY = num(opt.happy, 60000), REST = num(opt.rest, 180000), ASK = num(opt.ask, 60000), KEY = 'orangery';
    var target = opt.target || root, handlers = {}, cg = null;
    var quiet = function (fn) { try { return fn(); } catch (e) {} };
    var away = function () { return !!quiet(function () { return root.document && root.document.hidden; }); };
    var code = function (e) { return String((e && e.code) || 'other'); };
    /* ошибки SDK — объекты {code, message}: игре отдаём обычную Error с тем же кодом */
    var wrap = function (e, text) { var r = new Error('cg: ' + (text || code(e)) + (e && e.message ? ' (' + e.message + ')' : '')); r.code = code(e); return r; };

    /* идёт ли игра: want — чего хочет игра, told — что площадка услышала последним */
    var want = false, told = false, sentAt = {start: -Infinity, stop: -Infinity}, timer = 0;
    function sync() {
      root.clearTimeout(timer); timer = 0;
      if (want === told || (!want && away())) return;
      var name = want ? 'start' : 'stop', left = sentAt[name] + STEP - Date.now();
      if (left > 0) { timer = root.setTimeout(sync, left); return; }
      told = want; sentAt[name] = Date.now();
      quiet(function () { cg.game[name === 'start' ? 'gameplayStart' : 'gameplayStop'](); });
    }

    /* рекламы нет совсем: игра узнаёт об этом сразу и убирает всё, что её просит */
    function adsOff() {
      if (api.orangery.ads === false) return;
      api.orangery.ads = false;
      quiet(function () { target.dispatchEvent(new root.CustomEvent('orangery:ads', {detail: {on: false}})); });
    }
    var loaded = false;
    var rewAt = -Infinity;
    function ad(type, cb) {
      cb = cb || {};
      /* вслед за досмотренным роликом рекламы между забегами нет: игре отвечаем, что показа не было */
      if (type === 'midgame' && Date.now() - rewAt < REST) { root.setTimeout(function () { if (cb.onClose) cb.onClose(false); }, 0); return; }
      var opened = false, over = false;
      var fail = function (e) {
        if (over) return;
        over = true;
        if (code(e) === 'adsDisabled') adsOff();
        var err = wrap(e);
        if (!opened) err.unopened = true;
        if (cb.onError) cb.onError(err);
        if (cb.onClose) cb.onClose(false);
      };
      try {
        var p = cg.ad.requestAd(type, {
          adStarted: function () { if (over || opened) return; opened = true; if (cb.onOpen) cb.onOpen(); },
          adFinished: function () {
            if (over) return;
            over = true;
            if (type === 'rewarded') { rewAt = Date.now(); if (cb.onRewarded) cb.onRewarded(); }
            if (cb.onClose) cb.onClose(true);
          },
          adError: fail
        });
        /* по коду SDK requestAd асинхронный: ошибка до колбэков приходит отказом обещания */
        if (p && typeof p.then === 'function') p.then(null, fail);
      } catch (e) { fail(e); }
    }

    /* seen: запись, которую игра уже видела (прочитала или записала); lastTry: последняя, которую пытались записать */
    var seen = null, lastTry = null;
    var off = function (e) { return code(e) === 'dataModuleDisabled'; };
    var player = {
      getData: function () {
        var raw;
        try { raw = cg.data.getItem(KEY); } catch (e) { return off(e) ? Promise.resolve({}) : Promise.reject(wrap(e)); }
        seen = raw === undefined ? null : raw;
        var d = quiet(function () { return JSON.parse(raw); });
        return Promise.resolve(d && typeof d === 'object' ? d : {});
      },
      setData: function (data) {
        try {
          var cur = cg.data.getItem(KEY), str = JSON.stringify(data);
          if (cur !== null && cur !== undefined && cur !== seen && cur !== lastTry) return Promise.reject(new Error('cg: в учётной записи другое сохранение, нужен новый запуск'));
          lastTry = str;
          cg.data.setItem(KEY, str);
          seen = str;
          return Promise.resolve();
        } catch (e) { return off(e) ? Promise.resolve() : Promise.reject(wrap(e)); }
      }
    };

    var muted = false;
    function mute(s) {
      var on = !!(s && s.muteAudio);
      if (on === muted) return;
      muted = on;
      quiet(function () { target.dispatchEvent(new root.CustomEvent('orangery:mute', {detail: {on: on}})); });
    }

    var happyAt = -Infinity;
    function onGame(e) {
      var d = (e && e.detail) || {};
      if (!(d.name === 'lotus_made' || (d.name === 'run_over' && d.record === true) || (d.name === 'daily_done' && d.medal === 3))) return;
      if (Date.now() - happyAt < HAPPY) return;
      happyAt = Date.now();
      quiet(function () { cg.game.happytime(); });
    }

    var api = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      /* подсказка игре: свою паузу между показами рекламы не держать, спрашивать площадку на каждом перерыве между забегами.
         ads:false — рекламы нет совсем (сборка для первого этапа или отказ adsDisabled) */
      /* подсказка игре. adGap 0: частоту рекламы держит площадка. either: в одном перерыве либо реклама между забегами, либо ролик
         «играть дальше» (требование площадки: «either a midgame ad and restart, or a watch rewarded to keep playing, but not both»).
         wait: площадка отвечает на каждый запрос (adFinished или adError) и просит держать игру до ответа */
      orangery: opt.ads === false ? {adGap: 0, either: true, wait: {full: ASK, rew: ASK}, ads: false} : {adGap: 0, either: true, wait: {full: ASK, rew: ASK}},
      features: {
        LoadingAPI: {ready: function () { if (loaded) return; loaded = true; quiet(function () { cg.game.loadingStop(); }); }},
        GameplayAPI: {start: function () { want = true; sync(); }, stop: function () { want = false; sync(); }}
      },
      adv: {
        showFullscreenAdv: function (o) { ad('midgame', o && o.callbacks); },
        showRewardedVideo: function (o) { ad('rewarded', o && o.callbacks); }
      },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };

    function ready(s) {
      var env = s.environment;
      if (env !== 'crazygames' && env !== 'local') throw new Error('cg: SDK не работает на этой странице (' + env + ')');
      cg = s;
      var loc = quiet(function () { return cg.user.systemInfo.locale; });
      if (loc && typeof loc === 'string') api.environment.i18n.lang = loc;
      quiet(function () { cg.game.loadingStart(); });
      quiet(function () { target.addEventListener('orangery:event', onGame); });
      quiet(function () { cg.game.addSettingsChangeListener(mute); });
      mute(quiet(function () { return cg.game.settings; }));
      /* вкладка вернулась: если игра так и осталась на паузе, площадка узнаёт об этом теперь. Пауза в 0 мс даёт игре ответить первой */
      quiet(function () { root.document.addEventListener('visibilitychange', function () { root.setTimeout(sync, 0); }); });
      return api;
    }

    return {
      init: function () {
        return new Promise(function (res, rej) {
          var late = false;
          var t = root.setTimeout(function () { late = true; rej(new Error('cg: SDK не ответил')); }, INIT);
          Promise.resolve().then(function () { return typeof sdk === 'function' ? sdk() : sdk; })
            .then(function (s) { return Promise.resolve(s.init()).then(function () { return s; }); })
            /* ответ после срока не нужен: игра уже решила, что площадки нет */
            .then(function (s) { if (!late) { var a = ready(s); root.clearTimeout(t); res(a); } })
            .catch(function (e) { root.clearTimeout(t); rej(e instanceof Error ? e : wrap(e, 'запуск не удался')); });
        });
      }
    };
  }
  /* для проверок: фабрика доступна, только если её попросили */
  if (root.__shimTest) { root.__cgShim = make; return; }
  /* тег SDK стоит с async и может прийти позже игры. Не загрузился совсем — его onerror ставит __cgFail (см. tools/build-cg.mjs) */
  root.YaGames = make(function () {
    return new Promise(function (res, rej) {
      var t = 0;
      var look = function () {
        var s = root.CrazyGames && root.CrazyGames.SDK;
        if (s) { root.clearInterval(t); res(s); return true; }
        if (root.__cgFail) { root.clearInterval(t); rej(new Error('cg: скрипт SDK не загрузился')); return true; }
        return false;
      };
      if (!look()) { t = root.setInterval(look, 50); root.setTimeout(function () { root.clearInterval(t); }, 20000); }
    });
  }, {ads: root.ORANGERY_ADS === false ? false : undefined});
})(typeof window !== 'undefined' ? window : globalThis);
