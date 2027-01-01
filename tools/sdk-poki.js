/* Переходник для Poki: поверх PokiSDK отдаёт игре тот же набор вызовов, что SDK Яндекс Игр (window.YaGames).
   Сама игра о Poki ничего не знает: её слой площадки (PF в index.html) работает с этим объектом как с SDK Яндекса.
   В сборку для Poki файл встраивается целиком (tools/build-poki.mjs), сразу после тега со скриптом SDK.

   Сверено 31.12.2026 по документации (sdk.poki.com теперь ведёт на developers.poki.com):
     https://developers.poki.com/guide/sdk-html5                 адрес скрипта, вызовы, пауза звука, прокрутка страницы
     https://developers.poki.com/guide/sdk-overview              порядок событий
     https://developers.poki.com/guide/requirements-quality      требования: повторы событий, первый ввод, реклама, блокировщики
     https://developers.poki.com/guide/localization              getLanguage()
     https://developers.poki.com/guide/game-events               measure()
     https://developers.poki.com/guide/external-resources-policy запрет внешних запросов
   и по самому скрипту https://game-cdn.poki.com/scripts/v2/poki-sdk.js. То, чего в документации нет и что видно только
   в скрипте, помечено ниже словом «скрипт»: это может измениться без предупреждения.

   Что чем закрыто:
   - запуск: PokiSDK.init(). Отказ или молчание дольше 20 секунд: игра идёт без площадки. Тег с их адреса ставит только
     загрузчик, основную часть он подгружает сам и о её неудаче не сообщает (скрипт): init() тогда молчит вечно. Поэтому
     переходник ловит ошибку загрузки этого файла и отклоняет запуск сразу. Не загрузился и загрузчик: YaGames не создаётся;
   - готовность: gameLoadingFinished(), один раз;
   - игра идёт или нет: gameplayStart() / gameplayStop(). Два одинаковых события подряд не уходят; первый gameplayStart ждёт
     первого касания или клавиши; во время рекламы события не уходят вовсе, после неё отправляется то, что стало верно.
     Между gameplayStop и следующим gameplayStart не меньше 60 мс: более частые SDK считает ошибкой и, накопив десять,
     перестаёт отвечать на события и рекламу (скрипт);
   - реклама между забегами: commercialBreak(onStart) → Promise без значения. Показывать ли, решает Poki; показана она или нет,
     видно только по тому, был ли вызван onStart;
   - ролик за награду: rewardedBreak(onStart) → Promise<boolean>, награда только при true;
   - перед любой рекламой уходит gameplayStop, если игра шла. На время рекламы звук выключается ещё с запроса событием
     orangery:mute: onStart вызывается не всегда. Дальше игра сама стоит на паузе между onOpen и onClose;
   - срок ожидания: открытия рекламы игра ждёт столько же, сколько переходник (SOFT_*: 20 секунд для рекламы между забегами,
     30 для ролика; подсказка orangery.wait). С прежними 12 и 20 секундами медленная реклама чаще открывалась бы посреди хода;
   - площадка не отвечает на запрос рекламы: через этот срок звук и события возвращаются,
     но игре об отказе не сообщается: если реклама всё же откроется, её слой площадки поставит паузу и отдаст награду.
     Через минуту запрос считается пропавшим (onError, onClose(false)). Откроется и после этого: игра встанет на паузу
     через game_api_pause, но награды за такой ролик не будет;
   - язык: getLanguage(), код без страны ('pt' для pt-BR);
   - сохранения: облака для записи игрока у Poki нет (их AUDS хранит общие данные по коду и требует номер игры). Игра хранит всё
     в localStorage. getPlayer() сразу отдаёт заглушку: getData() → null, setData() → успех. Для игры null значит «облако прочитано,
     записи нет»: ждать нечего, повторных чтений нет, слияния с местной записью при запуске нет, а PURE.foreign(null) ложно,
     и местная запись остаётся как была. Отказ вместо null заставил бы игру перечитывать облако пять раз;
   - воронка: события игры orangery:event уходят в PokiSDK.measure(категория, что, действие), таблица ниже. Показы рекламы Poki
     считает сама и просит их не дублировать, поэтому от ad_rewarded остаётся только «игрок выбрал предложение»;
   - стрелки, пробел и колесо не прокручивают страницу вокруг игры (приём из документации).
   Своего буфера обмена и ярлыка у Poki нет: игра обходится средствами браузера. */
(function (root) {
  'use strict';
  function make(poki, opt) {
    opt = opt || {};
    var num = function (v, d) { return v === undefined ? d : v; };
    /* INIT: срок ответа на запуск. SOFT_*: сколько игра ждёт открытия рекламы (как patience в PF). HARD: запрос рекламы пропал.
       LIMIT: реклама открылась, а о конце не сообщили (как LIMIT в PF). FLIP: пауза между gameplayStop и gameplayStart */
    var INIT = num(opt.init, 20000), SOFT_FULL = num(opt.softFull, 20000), SOFT_REW = num(opt.softRew, 30000);
    var HARD = num(opt.hard, 60000), LIMIT = num(opt.limit, 180000), FLIP = num(opt.flip, 60);
    var win = opt.win || root, doc = opt.doc || root.document;
    var listen = function (t, name, fn, o) { try { if (t && t.addEventListener) t.addEventListener(name, fn, o); } catch (e) {} };
    /* основная часть SDK подменяет методы того же объекта PokiSDK, поэтому метод берётся в момент вызова, а не запоминается */
    var call = function (name, args) { try { if (typeof poki[name] === 'function') return poki[name].apply(poki, args || []); } catch (e) {} };

    var handlers = {};
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { try { fn(); } catch (e) {} }); };
    var muted = false;
    function mute(on) {
      if (muted === on) return;
      muted = on;
      try { win.dispatchEvent(new root.CustomEvent('orangery:mute', {detail: {on: on}})); } catch (e) {}
    }

    /* up: 0 запуск идёт, 1 площадка ответила, -1 площадки не будет. gate: идёт реклама, события SDK не отправляются */
    var up = 0, gate = false;

    /* игра идёт или нет. want: чего хочет игра, sent: что площадка уже знает */
    var want = false, sent = false, touched = false, stopAt = -Infinity, flip = 0;
    function sync() {
      root.clearTimeout(flip);
      if (up !== 1 || gate || want === sent) return;
      if (!want) { sent = false; stopAt = Date.now(); call('gameplayStop'); return; }
      if (!touched) return;
      var left = stopAt + FLIP - Date.now();
      if (left > 0) { flip = root.setTimeout(sync, left); return; }
      sent = true; call('gameplayStart');
    }
    function touch() { if (!touched) { touched = true; sync(); } }
    listen(doc, 'pointerdown', touch, true);
    listen(doc, 'keydown', touch, true);

    /* воронка → measure(категория, что, действие). SDK принимает латиницу, цифры и « _:.+|-», не больше двух чисел на вызов (скрипт).
       start и complete у Poki особые: из них строится воронка, поэтому они стоят только там, где есть и начало, и конец */
    var tutOn = false;
    var MAP = {
      game_start: function () { return [['game', 'run', 'started']]; },
      tut_step: function (d) { var r = tutOn ? [] : [['tutorial', 'all', 'start']]; tutOn = true; return r.concat([['tutorial', 'step-' + d.step, 'reached']]); },
      tut_skip: function () { tutOn = false; return [['tutorial', 'all', 'skipped']]; },
      tut_done: function () { tutOn = false; return [['tutorial', 'all', 'complete']]; },
      stage_up: function (d) { return [['stage', d.stage, 'reached']]; },
      lotus_made: function () { return [['plant', 'lotus', 'made']]; },
      goal_done: function () { return [['goal', 'run', 'done']]; },
      daily_start: function () { return [['daily', 'task', 'start']]; },
      daily_done: function (d) { return [['daily', 'task', 'complete'], ['daily', 'medal-' + d.medal, 'earned']]; },
      ad_rewarded: function (d) { return [['rewarded', d.tool, 'interact']]; },
      run_over: function (d) { return [['game', 'run', 'over'], ['run-over', 'stage-' + d.stage, 'reached']].concat(d.record ? [['game', 'record', 'new']] : []); }
    };
    var queue = [], QUEUE = 40;
    function flush() { while (up === 1 && !gate && queue.length) call('measure', queue.shift()); }
    listen(win, 'orangery:event', function (e) {
      var d = (e && e.detail) || {}, rows = [];
      if (up < 0 || !Object.prototype.hasOwnProperty.call(MAP, d.name)) return;
      try { rows = MAP[d.name](d); } catch (err) {}
      rows.forEach(function (r) { if (queue.length < QUEUE) queue.push(r.map(function (s) { return String(s).replace(/[^A-Za-z0-9_: .+|-]/g, '-'); })); });
      flush();
    });

    /* одна реклама за раз. state: 0 ждём открытия, 1 на экране, 2 закончена. gone: игре уже сообщили, что запрос пропал */
    var current = null;
    function ad(method, soft, cb) {
      cb = cb || {};
      var run = function (name, arg) { try { if (typeof cb[name] === 'function') cb[name](arg); } catch (e) {} };
      var refuse = function (text) { run('onError', new Error(text)); run('onClose', false); };
      if (current || typeof poki[method] !== 'function') { root.setTimeout(function () { refuse('poki: реклама недоступна'); }, 0); return; }
      var me = current = {}, state = 0, gone = false, softT = 0, hardT = 0, limitT = 0;
      var free = function () {
        root.clearTimeout(softT); root.clearTimeout(hardT); root.clearTimeout(limitT);
        if (current === me) current = null;
      };
      /* звук и события возвращаются, когда игра уже решила, идёт ли она дальше */
      var release = function () { if (current && current !== me) return; gate = false; mute(false); sync(); flush(); };
      var start = function () {
        if (state) return;
        state = 1;
        root.clearTimeout(softT); root.clearTimeout(hardT);
        /* реклама открылась после срока: игра уже отпущена и могла сообщить площадке, что идёт. Порядок тот же: сначала gameplayStop */
        if (sent) { sent = false; stopAt = Date.now(); call('gameplayStop'); }
        current = me; gate = true; mute(true);
        limitT = root.setTimeout(function () { finish(false); }, LIMIT);
        if (gone) emit('game_api_pause'); else run('onOpen');
      };
      var finish = function (ok, err) {
        if (state === 2) return;
        var opened = state === 1;
        state = 2; free();
        if (gone) { if (opened) { emit('game_api_resume'); release(); } return; }
        if (ok && method === 'rewardedBreak') run('onRewarded');
        if (opened) run('onClose', method === 'commercialBreak' || !!ok);
        else if (ok) run('onClose', true);
        else refuse(err || 'poki: рекламы не было');
        release();
      };
      /* порядок по документации: gameplayStop, потом реклама */
      if (sent) { sent = false; stopAt = Date.now(); call('gameplayStop'); }
      gate = true; mute(true);
      softT = root.setTimeout(release, soft);
      hardT = root.setTimeout(function () {
        if (state) return;
        gone = true; free();
        refuse('poki: площадка не ответила на запрос рекламы');
      }, HARD);
      var p;
      try { p = Promise.resolve(poki[method](start)); } catch (e) { p = Promise.reject(e); }
      /* commercialBreak завершается без значения, rewardedBreak только с true означает награду */
      p.then(function (v) { finish(method === 'rewardedBreak' && v === true); }, function () { finish(false, 'poki: реклама сорвалась'); });
    }

    function lang() {
      var l = call('getLanguage');
      if (!l) try { l = root.navigator.language; } catch (e) {}
      return String(l || 'en').toLowerCase();
    }
    var loaded = false;
    var player = {getData: function () { return Promise.resolve(null); }, setData: function () { return Promise.resolve(); }};
    var sdk = {
      environment: {i18n: {lang: 'en', tld: 'com'}},
      /* подсказка игре: свою паузу между показами рекламы не держать, спрашивать площадку на каждом перерыве между забегами */
      /* подсказка игре: частоту рекламы держит площадка; открытия рекламы игра ждёт столько же, сколько переходник (SOFT_*) */
      orangery: {adGap: 0, wait: {full: SOFT_FULL, rew: SOFT_REW}},
      features: {
        LoadingAPI: {ready: function () { if (loaded) return; loaded = true; call('gameLoadingFinished'); }},
        GameplayAPI: {start: function () { want = true; sync(); }, stop: function () { want = false; sync(); }}
      },
      adv: {
        showFullscreenAdv: function (o) { ad('commercialBreak', SOFT_FULL, o && o.callbacks); },
        showRewardedVideo: function (o) { ad('rewardedBreak', SOFT_REW, o && o.callbacks); }
      },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); }
    };

    /* основная часть SDK не загрузилась (блокировщик, сеть): ошибки ресурсов видны только на фазе захвата */
    var broken = false, onBroken = null;
    listen(win, 'error', function (e) {
      var t = e && e.target, src = String((t && t.src) || '');
      if (up || !/^https:\/\/game-cdn\.poki\.com\/.*poki-sdk-/.test(src)) return;
      broken = true; if (onBroken) onBroken();
    }, true);
    listen(win, 'keydown', function (e) { if (['ArrowDown', 'ArrowUp', ' '].indexOf(e.key) >= 0) e.preventDefault(); });
    listen(win, 'wheel', function (e) { e.preventDefault(); }, {passive: false});

    var started = null;
    return {
      init: function () {
        if (started) return started;
        started = new Promise(function (res, rej) {
          var t = 0;
          var fail = function (e) { if (up) return; up = -1; queue = []; root.clearTimeout(t); rej(e); };
          onBroken = function () { fail(new Error('poki: SDK не загрузился')); };
          if (broken) { onBroken(); return; }
          t = root.setTimeout(function () { fail(new Error('poki: SDK не ответил')); }, INIT);
          var p;
          try { p = Promise.resolve(poki.init()); } catch (e) { p = Promise.reject(e); }
          p.then(function () {
            if (up) return;
            up = 1; root.clearTimeout(t);
            sdk.environment.i18n.lang = lang();
            res(sdk); sync(); flush();
          }, fail);
        });
        return started;
      }
    };
  }
  /* для проверок: фабрика доступна, только если её попросили */
  if (root.__shimTest) root.__pokiShim = make;
  if (root.PokiSDK && typeof root.PokiSDK.init === 'function') root.YaGames = make(root.PokiSDK);
})(typeof window !== 'undefined' ? window : globalThis);
