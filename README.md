# Оранжерея

ИИ-агентам и разработчикам: перед изменениями прочитайте AGENTS.md.

Неторопливая головоломка про сад под стеклянным куполом. На грядку ложатся фигуры из ростков, и там,
где встречаются три одинаковых растения, вырастает одно, но уже старше: росток становится бутоном,
бутон — цветком, а три цветка дают редкий лотос.

**Играть: https://rock-n-rol-23.github.io/orangery-game/**

*Orangery: Garden Merge* is a calm merge puzzle about a garden under a glass dome: place shapes of sprouts,
join three matching plants into a bud, a flower and a rare lotus. No timer. The game speaks Russian, English
and Brazilian Portuguese: it picks the language itself, and you can switch it in Settings
([English](https://rock-n-rol-23.github.io/orangery-game/?lang=en),
[Português](https://rock-n-rol-23.github.io/orangery-game/?lang=pt)).

![Оранжерея на компьютере](screens/desktop.jpg)

<img src="screens/phone.jpg" alt="Оранжерея на телефоне" width="320">

Таймера нет, над ходом можно думать сколько угодно. Очки открывают шесть ступеней, и каждая приносит
в сад новое: бабочку с двойными очками, золотое семя, сорняки, синие ростки. Раз в день появляется
задание с медалью. Найденные растения попадают в гербарий, а небо над куполом живёт по часам: утром
рассвет, днём солнце, вечером закат, ночью светлячки.

Игра открывается прямо в браузере, на телефоне и на компьютере, в любой ориентации. Устанавливать
ничего не нужно, прогресс сохраняется на устройстве.

![Три языка: русский, английский, португальский](screens/langs.jpg)

## Языки

Русский, английский и бразильский португальский. Язык выбирается при запуске в таком порядке: параметр
адреса `?lang=ru|en|pt`, выбор игрока в настройках, язык площадки, язык браузера. Если язык не русский
и игре не знаком, включается английский. Все надписи лежат в одном словаре `I18N` внутри `index.html`;
тест `tests/i18n.test.mjs` следит, чтобы в трёх языках были одни и те же ключи, а в коде не было
надписей мимо словаря.

## Как играть

1. **Ставьте фигуры.** Перетащите фигуру из лотка на свободные клетки грядки. Нажатие на фигуру
   в лотке поворачивает её. На компьютере во время переноса работают правая кнопка мыши, колесо,
   клавиша R и пробел.
2. **Сращивайте растения.** Три и больше одинаковых растения, которые касаются сторонами, сливаются
   в одно следующего роста. Оно появляется на клетке, куда вы поставили фигуру, а грядка заранее
   подсвечивает результат. Слияния идут цепочкой: чем она длиннее, тем больше очков.
3. **Пользуйтесь инструментами.** Лейка меняет неудобную фигуру на другую, лопатка выкапывает одно
   растение или сорняк, отмена возвращает последний ход. Лейки дают за лотос, выполненную цель
   и новую ступень.
4. **Бейте рекорд.** Забег заканчивается, когда ни одну фигуру из лотка некуда поставить. Попробуйте
   побить свой рекорд или возьмите золотую медаль в задании дня.

## Запуск

Игра целиком лежит в одном файле `index.html`: в нём разметка, стили, рисунки и код. Зависимостей
и шага сборки нет. Нужен только Node.js 20 или новее, чтобы поднять сервер и запустить тесты.

```bash
git clone https://github.com/Rock-n-rol-23/orangery-game.git
cd orangery-game
npm start
```

Игра откроется по адресу http://localhost:8080/.

## Команды

| Команда | Что делает |
|---|---|
| `npm start` | Игра из исходника на http://localhost:8080/ |
| `npm test` | 389 тестов логики, словаря, раскладки, подсказок, переходников и сборок (`node --test`) |
| `npm run build` | Сборка для Яндекс Игр: `dist/yandex/index.html` и архив `dist/orangery-yandex.zip` |
| `npm run build:vk` | Сборка для VK Игр: `dist/vk/index.html` и архив `dist/orangery-vk.zip` |
| `npm run build:poki` | Сборка для Poki: `dist/poki/index.html` и архив `dist/orangery-poki.zip` |
| `npm run build:cg` | Сборка для CrazyGames: `dist/cg/index.html` и архив `dist/orangery-cg.zip`. С ключом `-- --basic` — сборка без рекламы для первого этапа на площадке: `dist/orangery-cg-basic.zip` |
| `GD_GAME_ID=… npm run build:gd` | Сборка для GameDistribution: `dist/gd/index.html` и архив `dist/orangery-gd.zip`. Без идентификатора игры архив называется `orangery-gd-NO-ID.zip` и годится только для проверки |
| `npm run build:gamepix` | Сборка для GamePix: `dist/gamepix/index.html` и архив `dist/orangery-gamepix.zip` |
| `GAMEPUSH_PROJECT_ID=… GAMEPUSH_PUBLIC_TOKEN=… npm run build:gamepush` | Сборка для GamePush: `dist/gamepush/index.html` и архив `dist/orangery-gamepush.zip`. Без идентификаторов архив называется `orangery-gamepush-NO-ID.zip` и годится только для проверки. Подробности: [docs/gamepush.md](docs/gamepush.md) |
| `GAMEMONETIZE_GAME_ID=… npm run build:gamemonetize` | Сборка для GameMonetize: `dist/gamemonetize/index.html` и архив `dist/orangery-gamemonetize.zip`. Без идентификатора игры архив называется `orangery-gamemonetize-NO-ID.zip` и годится только для проверки. Подробности в [docs/gamemonetize.md](docs/gamemonetize.md) |
| `npm run dev` | Сборка для Яндекс Игр с макетом SDK на http://localhost:8770/ |
| `npm run dev:vk` | Сборка для VK Игр с макетом VK Bridge на http://localhost:8771/ |
| `npm run phone` | То же, что `dev`, но игра видна с телефона в той же сети Wi-Fi |

## Что где лежит

| Путь | Что внутри |
|---|---|
| `index.html` | Игра: правила, рисунки растений, сцена, звук, сохранение, слой площадки |
| `preview.html` | Страница предпросмотра: игра в рамках телефона и компьютера |
| `tests/` | Тесты. Чистая логика берётся прямо из `index.html` (`tests/pure.mjs`); `tests/contract.test.mjs` соединяет переходники площадок с настоящим слоем площадки игры |
| `tools/build-*.mjs` | Сборки для Яндекс Игр, VK Игр, Poki, CrazyGames, GameDistribution, GamePix, GamePush и GameMonetize. Исходный `index.html` они не меняют, служебный блок проверки из сборок вырезается |
| `tools/sdk-vk.js`, `tools/sdk-poki.js`, `tools/sdk-cg.js`, `tools/sdk-gd.js`, `tools/sdk-gamepix.js`, `tools/sdk-gamepush.js`, `tools/sdk-gamemonetize.js` | Переходники: изображают SDK Яндекс Игр поверх SDK другой площадки, чтобы слой площадки в игре был один |
| `tools/mock-*.js`, `tools/vk-host.html` | Макеты площадок для проверки без настоящего кабинета |
| `docs/storefront.md` | Что готовить для карточки игры на каждой площадке: размеры картинок и видео, названия и описания на трёх языках, настройки рекордов и покупок |
| `docs/analytics.md` | События воронки, выгрузка через `?analytics=1`, подключение Яндекс Метрики |
| `tools/sweep.py`, `tools/check-meta.py`, `tools/audit.js`, `tools/quiet.py` | Проверки в браузере (Python и Playwright, браузер без звука): вёрстка во всех окнах на трёх языках и сценарии рекламы, покупок, второго шанса |
| `tools/check-gamepush.py` | Проверка сборки для GamePush в браузере: рамка площадки, мышь и касания, реклама, языки, облако |
| `tools/stamp.mjs` | Отметка сборки и самообновление открытой страницы |
| `tools/desk-check.js` | Проверка раскладки на компьютере из консоли браузера |
| `tools/serve.mjs` | Маленький статический сервер для разработки |

## Площадки

Игра знает только один интерфейс площадки — тот, что у SDK Яндекс Игр. Для остальных площадок сборка
встраивает переходник, который отвечает игре теми же вызовами.

| Площадка | Что подключено |
|---|---|
| Яндекс Игры | загрузка и ход игры, реклама между забегами и за награду, облачные сохранения, пауза, ярлык, таблица рекордов, покупки |
| VK Игры | VK Bridge: реклама, облако в два набора с контрольной суммой, сворачивание; покупки включаются списком товаров |
| Poki | `gameLoadingFinished`, `gameplayStart/Stop`, `commercialBreak`, `rewardedBreak`, события в `measure` |
| CrazyGames | SDK v3: `requestAd('midgame' / 'rewarded')`, `gameplayStart/Stop`, `happytime`, настройка звука площадки, модуль данных; выключенная реклама (`adsDisabled`) убирает из игры кнопки за ролик |
| GameDistribution | `gdsdk.showAd()` и `showAd('rewarded')` с подгрузкой `preloadAd`, реклама перед игрой по нажатию «Начать», пауза по `SDK_GAME_PAUSE` / `SDK_GAME_START` |
| GameMonetize | `sdk.showBanner()` между забегами, `sdk.showRewarded()` по нажатию игрока, кнопки за ролик по `sdk.rewardedReady()`, пауза по `SDK_GAME_PAUSE` / `SDK_GAME_START`, язык по умолчанию английский |
| GamePix | SDK v3 в ручном режиме: `lifecycle.loading`, `loaded`, `gameStart`, `ads.interstitial`, `ads.reward`, пауза и звук по событиям `pause` / `resume` / `soundOff` / `soundOn` |
| GamePush | Официальный загрузчик и `onGPInit`: `gameStart`, `gameplayStart/Stop`, `ads.showFullscreen`, `ads.showRewardedVideo`, пауза и звук по событиям `gp`, `gp.ads` и `gp.sounds`, облачная запись в поле игрока `progress`, русский язык на российских площадках |

В настоящих кабинетах Poki, CrazyGames и GameDistribution сборки ещё не проверялись: они сверены
с документацией площадок и проходят тесты на макетах SDK.
Сборка для GamePix тоже не проверялась в кабинете; документация GamePix закрыта за входом, поэтому вызовы сверены
по самому скрипту SDK.
Сборка для GameMonetize сверена со справочником площадки и кодом её `sdk.js`, проходит тесты на макете и проверена
в браузере на макете; с настоящим Game ID в кабинете она не проверялась.

## Из чего сделано

HTML, CSS, SVG и JavaScript без библиотек и без запросов наружу. Растения и сцена нарисованы кодом
в SVG, музыка и звуки синтезируются в браузере. В сборку для VK встраивается VK Bridge 3.1.0
(лицензия MIT, `tools/vendor/`).

Код и графика открыты для чтения. Все права на игру сохраняются за автором.
