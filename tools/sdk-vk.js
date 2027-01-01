/* Переходник для «VK Игр»: поверх VK Bridge отдаёт игре тот же набор вызовов, что SDK Яндекс Игр (window.YaGames).
   Сама игра о VK ничего не знает: её слой площадки (PF в index.html) работает с этим объектом как с SDK Яндекса.
   В сборку для VK файл встраивается целиком (tools/build-vk.mjs), сразу после библиотеки VK Bridge.

   Что чем закрыто:
   - запуск: VKWebAppInit. Если страница открыта не внутри VK или VK не ответил за 20 секунд, запуск считается несостоявшимся:
     игра идёт без площадки;
   - реклама: VKWebAppCheckNativeAds, затем VKWebAppShowNativeAds (interstitial и reward). VK не сообщает, когда реклама открылась,
     поэтому «открылась» считается с момента, когда проверка сказала, что показывать есть что. Если показ после этого сорвался,
     игре сообщается, что открытия не было (onError с признаком unopened). Реклама между забегами не показывается раньше
     чем через 30 секунд после любой другой (правило площадки);
   - сохранения: VKWebAppStorageGet / VKWebAppStorageSet. Значение в VK не длиннее 4096 знаков и не больше 1000 вызовов в час,
     поэтому запись режется на куски по 2000 знаков из букв и цифр и пишется не чаще раза в 20 секунд. Наборов кусков два (a и b),
     у каждого свой заголовок с номером записи и суммой. Новая запись ложится в набор со старшей по возрасту записью, заголовок
     пишется последним. Читается самая новая запись, которая сошлась с заголовком: оборванная запись и запись с другого устройства
     прежнюю не портят. У каждого вызова хранилища срок 10 секунд: площадка, которая замолчала, не останавливает следующие записи;
   - сворачивание в приложении VK: VKWebAppViewHide / VKWebAppViewRestore → пауза игры и звука. Свёрнутому приложению VK
     не отвечает, поэтому запись ждёт возвращения и уходит сразу после него;
   - буфер обмена: VKWebAppCopyText;
   - покупки: VKWebAppShowOrderBox {type:'item', item}. У VK нет ни каталога, ни списка покупок на стороне страницы: товары, цены
     и подтверждение платежа живут на сервере разработчика (адрес обратного вызова в настройках приложения). Поэтому покупки
     выключены, пока владелец страницы не задал window.ORANGERY_VK_SHOP — список {id, price}, например
     [{id:'noads', price:'15 голосов'}]. Без списка getPayments отклоняется, и магазина в игре нет. Купленное игра записывает
     в сохранение игрока; отметкой покупки служит номер заказа VK. Там, где VK окно оплаты не поддерживает (по документации оно есть
     на Android, в мобильной и настольной веб-версии), магазина тоже нет.
     Известное ограничение: оплаченный товар выдаётся по ответу окна оплаты. Если страница закрылась между списанием и ответом,
     восстановить покупку со стороны страницы нечем: перед включением покупок сервер платежей должен уметь отдавать
     незавершённые заказы, а getPurchases здесь — запрашивать их.
   Ярлыка на рабочий стол у VK в таком виде нет: игра его не предлагает. */
(function (root) {
  'use strict';
  function make(bridge, opt) {
    opt = opt || {};
    var KEY = 'og_', SLOTS = ['a', 'b'], CHUNK = 2000, FIRST = 4, MAX = 40;
    /* GAP: пауза между записями. PER: сколько времени «стоит» один вызов хранилища, чтобы за час их вышло не больше 800.
       URGENT: пауза между записями, которые нельзя откладывать (вкладку скрыли). AD_GAP: пауза перед рекламой между забегами.
       TIMEOUT: срок ответа хранилища. INIT: срок ответа на запуск. QUICK: показ, который закончился отказом быстрее, не открывался */
    var num = function (v, d) { return v === undefined ? d : v; };
    var GAP = num(opt.gap, 20000), PER = num(opt.per, 4500), URGENT = num(opt.urgent, 3000), AD_GAP = num(opt.adGap, 30000);
    var TIMEOUT = num(opt.timeout, 10000), INIT = num(opt.init, 20000), QUICK = num(opt.quick, 2000);
    var handlers = {};
    /* ms: срок ответа; без него вызов ждёт сколько угодно (показ рекламы длится, сколько длится ролик) */
    var send = function (name, params, ms) {
      var p;
      try { p = Promise.resolve(bridge.send(name, params || {})); } catch (e) { return Promise.reject(e); }
      if (!ms) return p;
      return new Promise(function (res, rej) {
        var t = root.setTimeout(function () { rej(new Error('vk: ' + name + ' не ответил')); }, ms);
        p.then(function (v) { root.clearTimeout(t); res(v); }, function (e) { root.clearTimeout(t); rej(e); });
      });
    };
    var emit = function (name) { (handlers[name] || []).slice().forEach(function (fn) { try { fn(); } catch (e) {} }); };

    /* запись игрока → строка из букв, цифр, «-» и «_»: в таком виде длина куска предсказуема и экранировать нечего */
    var enc = function (s) { return root.btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    var dec = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return decodeURIComponent(escape(root.atob(s))); };
    var sum = function (s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

    function get(keys) {
      return send('VKWebAppStorageGet', {keys: keys}, TIMEOUT).then(function (r) {
        var m = {};
        ((r && r.keys) || []).forEach(function (k) { m[k.key] = k.value === undefined || k.value === null ? '' : String(k.value); });
        return m;
      });
    }
    /* заголовок набора og_a / og_b = «1.номер записи.кусков.длина.сумма», куски og_a0… / og_b0… */
    function head(m, s) {
      var h = String(m[KEY + s] || '').split('.'), seq = +h[1], n = +h[2];
      if (h[0] !== '1' || !(seq > 0) || !(n > 0 && n <= MAX)) return null;
      return {s: s, seq: seq, n: n, len: +h[3], sum: h[4]};
    }
    /* good: набор, который это устройство последним прочитало или записало целиком. В него следующая запись не идёт:
       что бы ни стояло в заголовках, одна целая копия остаётся нетронутой, пока не дописана новая */
    var good = null;
    /* чтение: наборы пробуются от новой записи к старой; набор, куски которого не сходятся с заголовком, пропускается */
    function read() {
      var keys = [], i;
      SLOTS.forEach(function (s) { keys.push(KEY + s); for (i = 0; i < FIRST; i++) keys.push(KEY + s + i); });
      return get(keys).then(function (m) {
        var heads = SLOTS.map(function (s) { return head(m, s); }).filter(Boolean).sort(function (x, y) { return y.seq - x.seq; });
        var attempt = function (k) {
          var h = heads[k], rest = [];
          if (!h) return {};
          for (i = FIRST; i < h.n; i++) rest.push(KEY + h.s + i);
          return (rest.length ? get(rest) : Promise.resolve({})).then(function (m2) {
            var str = '';
            for (i = 0; i < h.n; i++) str += (i < FIRST ? m : m2)[KEY + h.s + i] || '';
            if (str.length === h.len && sum(str) === h.sum) {
              try { var d = JSON.parse(dec(str)); if (d && typeof d === 'object') { good = h.s; return d; } } catch (e) {}
            }
            return attempt(k + 1);
          });
        };
        return attempt(0);
      });
    }
    /* запись: заголовки читаются заново (другое устройство могло записать свою), куски ложатся в набор, который не good
       (если целого набора ещё не знаем — в набор без записи или со старшей по возрасту), заголовок последним */
    function write(str, n) {
      if (n > MAX) return Promise.reject(new Error('vk: запись игрока слишком велика'));
      return get(SLOTS.map(function (s) { return KEY + s; })).then(function (m) {
        var a = head(m, 'a'), b = head(m, 'b');
        var to = good ? (good === 'a' ? 'b' : 'a') : !a ? 'a' : !b ? 'b' : a.seq <= b.seq ? 'a' : 'b';
        var seq = Math.max(a ? a.seq : 0, b ? b.seq : 0) + 1, p = Promise.resolve();
        var put = function (key, value) { p = p.then(function () { return send('VKWebAppStorageSet', {key: key, value: value}, TIMEOUT); }); };
        for (var i = 0; i < n; i++) put(KEY + to + i, str.substr(i * CHUNK, CHUNK));
        put(KEY + to, ['1', seq, n, str.length, sum(str)].join('.'));
        return p.then(function () { good = to; });
      });
    }
    /* игра просит записать часто (после каждого хода): уходит только последняя запись и не чаще раза в wait мс.
       hidden: приложение VK свёрнуто, площадка не отвечает — запись ждёт возвращения */
    var pending = null, waiters = [], timer = 0, last = -Infinity, wait = GAP, busy = false, hidden = false;
    var tabAway = function () { try { return !!(root.document && root.document.hidden); } catch (e) { return false; } };
    function arm(soon) {
      if (busy || hidden || pending === null) return;
      root.clearTimeout(timer);
      timer = root.setTimeout(run, Math.max(0, last + (soon || tabAway() ? Math.min(URGENT, wait) : wait) - Date.now()));
    }
    function run() {
      timer = 0;
      if (busy || hidden || pending === null) return;
      busy = true; last = Date.now();
      var d = pending, w = waiters, str, n; pending = null; waiters = [];
      try { str = enc(JSON.stringify(d)); n = Math.ceil(str.length / CHUNK) || 1; } catch (e) { busy = false; w.forEach(function (x) { x[1](e); }); return; }
      /* пауза до следующей записи считается заранее, по числу вызовов этой (заголовки, куски, заголовок): отказ её не сокращает */
      wait = Math.max(GAP, PER * (n + 2));
      write(str, n).then(function () { w.forEach(function (x) { x[0](); }); }, function (e) { w.forEach(function (x) { x[1](e); }); })
        .then(function () { busy = false; arm(); });
    }
    var player = {
      getData: read,
      setData: function (data) { pending = data; return new Promise(function (res, rej) { waiters.push([res, rej]); arm(); }); }
    };

    /* реклама. Ролик за награду просим без подмены на обычную рекламу (use_waterfall:false): награда только за наградной ролик.
       Показ сорвался или сразу ответил отказом: рекламы на экране не было, игре сообщается, что открытия не случилось.
       Отказ после того, как показ шёл дольше QUICK: игрок закрыл ролик раньше времени */
    var lastAd = -Infinity;
    function ad(format, cb) {
      cb = cb || {};
      var over = false;
      var fail = function (e) { if (over) return; over = true; if (cb.onError) cb.onError(e); if (cb.onClose) cb.onClose(false); };
      var unopened = function (text) { var e = new Error(text); e.unopened = true; fail(e); };
      if (format === 'interstitial' && Date.now() - lastAd < AD_GAP) { root.setTimeout(function () { fail(new Error('vk: реклама была только что')); }, 0); return; }
      var params = {ad_format: format};
      if (format === 'reward') params.use_waterfall = false;
      send('VKWebAppCheckNativeAds', params).then(function (r) {
        if (!r || !r.result) { fail(new Error('vk: рекламы нет')); return; }
        var t = Date.now();
        if (cb.onOpen) cb.onOpen();
        return send('VKWebAppShowNativeAds', params).then(function (r2) {
          if (!(r2 && r2.result)) {
            if (Date.now() - t < QUICK) { unopened('vk: показ не начался'); return; }
            over = true; lastAd = Date.now();
            if (cb.onClose) cb.onClose(false);
            return;
          }
          over = true; lastAd = Date.now();
          if (format === 'reward' && cb.onRewarded) cb.onRewarded();
          if (cb.onClose) cb.onClose(true);
        }, function () { unopened('vk: показ сорвался'); });
      }, fail);
    }

    /* товары, заданные владельцем страницы: только записи с названием товара и ценой строкой */
    var shop = (Array.isArray(opt.shop) ? opt.shop : []).filter(function (x) { return x && typeof x.id === 'string' && x.id && typeof x.price === 'string' && x.price; })
      .map(function (x) { return {id: x.id, price: x.price}; });

    var lang = 'ru';
    try { var m = /[?&]vk_language=([a-z]{2})/i.exec(String(opt.search || '')); if (m) lang = m[1].toLowerCase(); } catch (e) {}

    var sdk = {
      environment: {i18n: {lang: lang, tld: 'ru'}},
      features: {LoadingAPI: {ready: function () {}}, GameplayAPI: {start: function () {}, stop: function () {}}},
      adv: {
        showFullscreenAdv: function (o) { ad('interstitial', o && o.callbacks); },
        showRewardedVideo: function (o) { ad('reward', o && o.callbacks); }
      },
      clipboard: {
        writeText: function (text) {
          return send('VKWebAppCopyText', {text: String(text)}).then(function (r) { if (!r || !r.result) throw new Error('vk: текст не скопирован'); });
        }
      },
      on: function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
      off: function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn; }); },
      getPlayer: function () { return Promise.resolve(player); },
      getPayments: function () {
        if (!shop.length) return Promise.reject(new Error('vk: покупки не настроены'));
        var can = true;
        try { if (typeof bridge.supports === 'function') can = !!bridge.supports('VKWebAppShowOrderBox'); } catch (e) {}
        if (!can) return Promise.reject(new Error('vk: окно оплаты здесь не поддерживается'));
        return Promise.resolve({
          getCatalog: function () { return Promise.resolve(shop.map(function (x) { return {id: x.id, title: '', description: '', price: x.price, priceValue: '', priceCurrencyCode: ''}; })); },
          /* непогашенных покупок на стороне страницы у VK нет: купленное уже лежит в записи игрока */
          getPurchases: function () { return Promise.resolve([]); },
          consumePurchase: function () { return Promise.resolve(); },
          purchase: function (o) {
            var id = String(o && o.id || '');
            if (!shop.some(function (x) { return x.id === id; })) return Promise.reject(new Error('vk: такого товара нет'));
            return send('VKWebAppShowOrderBox', {type: 'item', item: id}).then(function (r) {
              if (!r || !r.success || !r.order_id) throw new Error('vk: покупка не состоялась');
              return {productID: id, purchaseToken: 'vk' + r.order_id};
            });
          }
        });
      }
    };

    /* свернули: игра на паузе, запись ждёт. Вернули: запись, которая ждала, уходит без задержки.
       Сообщение о возвращении может потеряться, поэтому возвращением считается ещё и то, что страница снова видна
       или игрок её коснулся: иначе игра осталась бы на паузе, а записи стояли бы до конца сеанса */
    function back() { if (!hidden) return; hidden = false; emit('game_api_resume'); arm(true); }
    function onEvent(e) {
      var t = e && e.detail && e.detail.type;
      if (t === 'VKWebAppViewHide') { if (hidden) return; hidden = true; root.clearTimeout(timer); emit('game_api_pause'); }
      else if (t === 'VKWebAppViewRestore') back();
    }
    try {
      var doc = root.document;
      if (doc && doc.addEventListener) {
        doc.addEventListener('visibilitychange', function () { if (doc.hidden) arm(true); else back(); });
        doc.addEventListener('pointerdown', back, true);
      }
    } catch (e) {}

    return {
      init: function () {
        /* страница открыта сама по себе, не внутри VK: площадки нет, и ждать её ответа незачем */
        try { if (typeof bridge.isStandalone === 'function' && bridge.isStandalone()) return Promise.reject(new Error('vk: страница открыта не в VK')); } catch (e) {}
        try { bridge.subscribe(onEvent); } catch (e) {}
        return send('VKWebAppInit', {}, INIT).then(function () { return sdk; });
      }
    };
  }
  /* для проверок: фабрика доступна, только если её попросили */
  if (root.__shimTest) root.__vkShim = make;
  if (root.vkBridge && typeof root.vkBridge.send === 'function') {
    root.YaGames = make(root.vkBridge, {search: root.location ? root.location.search : '', shop: root.ORANGERY_VK_SHOP});
  }
})(typeof window !== 'undefined' ? window : globalThis);
