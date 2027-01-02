# -*- coding: utf-8 -*-
"""Проверка сборки «Оранжереи» для GamePush в браузере: motion-python tools/check-gamepush.py [папка для снимков] [--port 8795] [--only sizes,ads,ads-touch,nofill,langs,cloud,release]

Собирает dist/check-gamepush (готовая страница и страница с макетом SDK), открывает игру во вложенной рамке с другого адреса
(https://developer.chrome.com/blog/local-network-access : страница-хозяин тоже отдаётся местным сервером),
как на площадке, и проверяет: запуск и язык, паузу и звук, рекламу между забегами, ролик за награду и отказ рекламы,
облачную запись, заблокированный SDK, мышь на 1920×1080 и 1440×900, касания и поворот на 1024×768, 375×667 и 414×896.
Код возврата 1, если что-то не сошлось. GamePush: https://docs.gamepush.com/tutorials/game-testing-checklist/"""
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quiet import launch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith('--') and not sys.argv[i - 1].startswith('--')]
OUT = os.path.abspath(ARGS[0]) if ARGS else os.path.join(ROOT, 'dist', 'check-gamepush', 'shots')
PORT = int(sys.argv[sys.argv.index('--port') + 1]) if '--port' in sys.argv else 8795
INNER, OUTER = f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}'
DEV, REL = INNER + '/dist/check-gamepush/gamepush-dev/index.html', INNER + '/dist/check-gamepush/gamepush/index.html'
MIRRORS = ['https://gs.eponesh.com/sdk/game-score.js', 'https://s3.gamepush.com/files/gs/sdk/game-score.js',
           'https://s3-eu.gamepush.com/sdk/game-score.js', 'https://gamepush.com/sdk/game-score.js']
HOST = OUTER + '/dist/check-gamepush/host-'
AUDIT = open(os.path.join(ROOT, 'tools', 'audit.js'), encoding='utf-8').read()
MOCK = open(os.path.join(ROOT, 'tools', 'mock-gamepush.js'), encoding='utf-8').read()
SIZES = [(1920, 1080, False), (1440, 900, False), (1024, 768, True), (375, 667, True), (414, 896, True)]
if '--sizes' in sys.argv: SIZES = [x for x in SIZES if f'{x[0]}x{x[1]}' in sys.argv[sys.argv.index('--sizes') + 1].split(',')]
O = 'window.__orangery'
fails = []

def check(ok, what):
    if not ok: fails.append(what); print('   НЕ СОШЛОСЬ:', what)

class Game:
    def __init__(self, b, size, touch=False, url=DEV, store=None, mock=None, blocked=False, locale='en-US'):
        self.b, self.size, self.touch, self.url, self.blocked, self.locale = b, size, touch, url, blocked, locale
        self.store = dict(store or {})
        if mock: self.store['mock-gamepush'] = json.dumps(mock)
        self.errs, self.reqs = [], []

    async def open(self):
        w, h = self.size
        self.ctx = await self.b.new_context(viewport={'width': w, 'height': h}, has_touch=self.touch, is_mobile=self.touch, locale=self.locale)
        p = self.p = await self.ctx.new_page()
        p.on('console', lambda m: self.errs.append('console: ' + m.text) if m.type == 'error' and not self.blocked else None)
        p.on('pageerror', lambda x: self.errs.append('pageerror: ' + str(x)))
        async def route(r):
            u = r.request.url
            if u.startswith(HOST): return await r.continue_()
            if u.split('?')[0] in MIRRORS:
                self.reqs.append(r.request.method + ' ' + u)
                if self.blocked: return await r.abort()
                head = {'access-control-allow-origin': '*'}
                if r.request.method == 'HEAD': return await r.fulfill(status=200, headers=head)
                return await r.fulfill(content_type='text/javascript', headers=head, body=MOCK)
            if not u.startswith(INNER + '/'):
                self.errs.append('чужой запрос: ' + u); return await r.abort()
            await r.continue_()
        await p.route('**/*', route)
        await p.add_init_script('(s=>{if(window.top===window.self)return;try{for(const k in s)if(localStorage.getItem(k)===null)localStorage.setItem(k,s[k]);}catch(e){}})(' + json.dumps(self.store) + ')')
        t = time.time()
        await p.goto(HOST + ('dev' if self.url == DEV else 'rel') + '.html')
        for _ in range(200):
            self.f = next((f for f in p.frames if f.url.startswith(INNER)), None)
            if self.f: break
            await p.wait_for_timeout(50)
        if not self.f: raise RuntimeError('рамка с игрой не открылась')
        await self.f.wait_for_selector('#game', state='attached')
        if self.url == DEV: await self.until(f'{O}&&{O}.state().booted', 15000)
        else: await self.f.wait_for_selector('#begin', timeout=15000)
        self.took = time.time() - t
        return self

    async def ev(self, js): return await self.f.evaluate(js)
    async def until(self, js, ms=8000):
        try: await self.f.wait_for_function(js, timeout=ms)
        except Exception: raise RuntimeError(f'{self.size[0]}x{self.size[1]}: не дождались {js[:90]}')
    async def box(self, sel):
        return await self.ev(f"(()=>{{const r=document.querySelector({json.dumps(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];}})()")
    async def press(self, sel):
        x, y = await self.box(sel)
        if self.touch: await self.p.touchscreen.tap(x, y)
        else: await self.p.mouse.click(x, y)
    async def drag(self, a, b):
        if not self.touch:
            await self.p.mouse.move(*a); await self.p.mouse.down()
            for i in range(1, 9): await self.p.mouse.move(a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8); await self.p.wait_for_timeout(16)
            await self.p.mouse.up(); return
        c = await self.ctx.new_cdp_session(self.p)
        pt = lambda x, y: [{'x': x, 'y': y, 'id': 1}]
        await c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(*a)})
        for i in range(1, 9):
            await c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8)}); await self.p.wait_for_timeout(16)
        await c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    async def shot(self, name):
        os.makedirs(OUT, exist_ok=True); await self.p.screenshot(path=os.path.join(OUT, name + '.png'))
    async def fits(self, what):
        w, h = self.p.viewport_size['width'], self.p.viewport_size['height']
        m = await self.ev("(()=>{const d=document.documentElement;return [innerWidth,innerHeight,d.scrollWidth,d.scrollHeight];})()")
        check(m[0] == w and m[1] == h and m[2] <= w and m[3] <= h, f'{what}: рамка {m} вместо {w}x{h} без прокрутки')
        a = await self.ev(AUDIT)
        for x in a['bad'][:5]: check(False, f'{what}: вёрстка {json.dumps(x, ensure_ascii=False)[:160]}')
    async def close(self, what):
        for e in self.errs: check(False, f'{what}: {e[:200]}')
        await self.ctx.close()

async def sizes(b):
    for w, h, touch in SIZES:
        tag = f'{w}x{h} ' + ('касания' if touch else 'мышь')
        g = await Game(b, (w, h), touch).open()
        check(await g.ev('window.top!==window.self'), tag + ': игра не в рамке')
        check(await g.ev(f"{O}.state().pf.on&&__mock.log.includes('gameStart')&&!__mock.log.some(x=>x.startsWith('show:'))"), tag + ': SDK не принят или реклама при запуске')
        desk = await g.ev("document.getElementById('stage').classList.contains('desktop')")
        check(desk == (not touch or w > h and w >= 900), f'{tag}: раскладка {"широкая" if desk else "узкая"}')
        await g.fits(tag + ' вступление'); await g.shot(f'{w}x{h}-intro')
        await g.press('#begin'); await g.until(f'{O}.state().tut&&{O}.state().tut.n===0')
        await g.p.wait_for_timeout(700)
        await g.fits(tag + ' обучение')
        cell = await g.ev("(()=>{const c=document.getElementById('plants').children,a=c[13].getBoundingClientRect(),n=c[14].getBoundingClientRect(),u=(n.x-a.x)/66;return [a.x+30*u,a.y+30*u,u];})()")
        await g.drag(await g.box('#tray g.piece'), [cell[0], cell[1] + (74 * cell[2] if touch else 0)])
        try: await g.until(f"{O}.state().tut&&({O}.state().tut.phase==='done'||{O}.state().tut.n>0)", 4000)
        except Exception: check(False, tag + ': растение не перетаскивается на грядку')
        await g.shot(f'{w}x{h}-play')
        await g.until(f'{O}.state().tut&&{O}.state().tut.n===1', 6000)
        if not await g.ev("document.querySelector('#gear').getBoundingClientRect().width"):
            await g.press('#skip'); await g.until(f'!{O}.state().tut', 6000); await g.p.wait_for_timeout(900)
        await g.press('#gear'); await g.until(f"{O}.state().modal==='settings'")
        await g.fits(tag + ' настройки'); await g.press('#xclose'); await g.until(f'!{O}.state().modal')
        if touch:
            await g.p.set_viewport_size({'width': h, 'height': w}); await g.p.wait_for_timeout(600)
            await g.fits(f'{tag} после поворота'); await g.shot(f'{h}x{w}-rotated')
        print(tag + ': сыграно'); await g.close(tag)

async def ads(b, size, touch):
    tag = f'реклама {size[0]}x{size[1]}'
    g = await Game(b, size, touch, store={'orangery-tut': '1'}).open()
    held = f'{O}.state().paused&&{O}.SND.held'
    await g.ev(f'{O}.gameOver()'); await g.until(f'{O}.state().over'); await g.p.wait_for_timeout(1500)
    check(not await g.ev("__mock.log.some(x=>x.startsWith('show:'))"), tag + ': реклама без запроса игрока')
    await g.ev(f'{O}.setLastAd(0)'); await g.press('#again')
    await g.until("!!document.getElementById('mock-ad')", 6000)
    check(await g.ev(held), tag + ': игра или звук не остановлены на время рекламы'); await g.shot(f'{size[0]}x{size[1]}-ad')
    await g.until(f"!document.getElementById('mock-ad')&&!{O}.state().paused&&!{O}.state().over", 6000)
    check(not await g.ev(f'{O}.SND.held'), tag + ': звук после рекламы не вернулся')
    await g.ev(f'{O}.gameOver()'); await g.until(f'{O}.state().over'); await g.p.wait_for_timeout(1500)
    await g.press('#again'); await g.until(f'!{O}.state().over', 6000)
    check(await g.ev("__mock.log.filter(x=>x==='show:fullscreen').length") == 1, tag + ': вторая реклама раньше трёх минут')

    cans = await g.ev(f'{O}.state().cans')
    await g.ev(f"{O}.toolCard('can','ask')"); await g.until(f"{O}.state().modal==='adcan'"); await g.shot(f'{size[0]}x{size[1]}-offer')
    await g.press('#adcan'); await g.until("!!document.getElementById('mock-ad')", 6000)
    check(await g.ev(held), tag + ': игра не остановлена на время ролика')
    await g.until(f"!document.getElementById('mock-ad')&&{O}.state().cans==={cans + 1}", 6000)
    await g.p.wait_for_timeout(800)
    check(await g.ev(f'{O}.state().cans') == cans + 1 and await g.ev("__mock.log.filter(x=>x==='show:rewarded').length") == 1, tag + ': награда не одна')
    check(not await g.ev(f'{O}.state().paused||{O}.SND.held'), tag + ': игра после ролика не продолжилась')

    await g.ev("__mock.emit('pause');__mock.emit('pause')"); check(await g.ev(held), tag + ': пауза площадки не остановила игру')
    await g.press('#gear'); await g.p.wait_for_timeout(300)
    check(await g.ev(f'{O}.state().paused'), tag + ': на паузе площадки игра должна стоять')
    await g.ev("__mock.emit('resume');__mock.emit('resume')"); check(not await g.ev(f'{O}.state().paused||{O}.SND.held'), tag + ': игра после паузы не продолжилась')
    await g.ev("__mock.sound('mute')"); check(await g.ev(f'{O}.SND.held&&!{O}.state().paused'), tag + ': звук площадки не выключил звук игры')
    await g.ev("__mock.sound('unmute');__mock.sound('mute:music')"); check(not await g.ev(f'{O}.SND.held'), tag + ': звук не вернулся')
    check(await g.ev(f'{O}.SND.mode') == 2, tag + ': настройка звука игрока изменилась')
    await g.ev("__mock.sound('unmute:music')")
    await g.until("__mock.log.includes('sync')&&/\"v\":1/.test(String(__mock.fields.progress))", 12000)
    print(tag + ': сошлось'); await g.close(tag)

async def nofill(b):
    for kind in ('nofill', 'none', 'closed'):
        tag = 'отказ рекламы ' + kind
        g = await Game(b, (375, 667), True, store={'orangery-tut': '1'}, mock={'ads': kind}).open()
        cans = await g.ev(f'{O}.state().cans')
        await g.ev(f"{O}.toolCard('can','ask')"); await g.until(f"{O}.state().modal==='adcan'")
        await g.press('#adcan'); await g.p.wait_for_timeout(2600)
        note = await g.ev("(document.getElementById('adnote')||{}).textContent||''")
        want = await g.ev(f"{O}.PURE.tx('{'ad_early' if kind == 'closed' else 'ad_fail'}')")
        check(want in note, f'{tag}: игроку не сказано, что рекламы нет («{note}»)'); await g.shot('no-ad-' + kind)
        check(await g.ev(f'{O}.state().cans') == cans, tag + ': награда без просмотра')
        await g.press('#adno'); await g.until(f'!{O}.state().modal', 4000)
        check(not await g.ev(f'{O}.state().paused'), tag + ': игра не продолжилась')
        print(tag + ': сошлось'); await g.close(tag)

async def langs(b):
    for mock, saved, locale, lang in [({'type': 'OK', 'lang': 'en'}, 'en', 'en-US', 'ru'), ({'type': 'VK', 'lang': 'en'}, None, 'en-US', 'ru'),
                                      ({'type': 'VK', 'lang': 'ru'}, 'en', 'ru-RU', 'en'), ({'type': 'PARTNER', 'tag': 'pikabu', 'lang': 'en'}, None, 'en-US', 'ru'),
                                      ({'type': 'CUSTOM', 'lang': 'fr'}, None, 'ru-RU', 'en'), ({'type': 'CUSTOM', 'lang': 'pt'}, None, 'en-US', 'pt-BR'),
                                      ({'type': 'CUSTOM', 'lang': 'ru'}, None, 'en-US', 'ru')]:
        tag = f'язык {mock} выбор {saved}'
        g = await Game(b, (640, 360), store={'orangery-tut': '1', **({'orangery-lang': saved} if saved else {})}, mock=mock, locale=locale).open()
        got = await g.ev('[document.documentElement.lang,document.title]')
        check(got[0] == lang and got[1].startswith({'ru': 'Оранжерея', 'en': 'Orangery', 'pt-BR': 'Estufa'}[lang]), f'{tag}: {got} вместо {lang}')
        await g.press('#gear'); await g.until(f"{O}.state().modal==='settings'")
        n = await g.ev("document.querySelectorAll('[data-set^=\"lang:\"]').length")
        check(n == (0 if mock['type'] == 'OK' else 3), f'{tag}: переключателей языка {n}')
        if mock['type'] == 'OK': await g.fits(tag); await g.shot('ok-settings')
        await g.close(tag)
    print('язык: сошлось')

async def cloud(b):
    rec = {'v': 1, 'ts': int(time.time() * 1000), 'best': 777, 'tut': True}
    g = await Game(b, (640, 360), mock={'progress': json.dumps(rec)}).open()
    check(await g.ev(f'{O}.state().best') == 777, 'облако: запись из поля progress не принята')
    await g.close('облако')
    g = await Game(b, (640, 360), store={'orangery-tut': '1', 'orangery-best': '500', 'orangery-ts': '5'}, mock={'player': 'slow', 'slow': 6000, 'progress': json.dumps({**rec, 'best': 90})}).open()
    check(await g.ev(f'{O}.state().best') == 500, 'облако: игра не запустилась на местной записи')
    await g.p.wait_for_timeout(1000)
    check(not await g.ev("__mock.log.includes('set:progress')"), 'облако: запись до чтения облака')
    await g.close('медленное облако')
    print('облако: сошлось')

async def release(b):
    g = await Game(b, (1440, 900), url=REL).open()
    gets = [r for r in g.reqs if r.startswith('GET')]
    check(len(gets) == 1 and gets[0].endswith('?projectId=12345&publicToken=TestPublicToken0123456789&callback=onGPInit'), f'готовая сборка: SDK запрошен не один раз: {g.reqs}')
    await g.until("window.__mock&&__mock.log.includes('gameStart')", 8000)
    check(await g.ev("typeof window.__orangery") == 'undefined', 'готовая сборка: служебные ручки на месте')
    check(not await g.ev("__mock.log.some(x=>x.startsWith('show:'))"), 'готовая сборка: реклама при запуске')
    await g.press('#begin'); await g.f.wait_for_selector('#begin', state='detached', timeout=4000)
    await g.shot('release'); await g.close('готовая сборка')
    g = await Game(b, (375, 667), True, url=REL, blocked=True).open()
    check(len(g.reqs) >= 4 and g.took < 8, f'SDK заблокирован: запуск занял {g.took:.1f} с')
    await g.press('#begin'); await g.f.wait_for_selector('#begin', state='detached', timeout=4000)
    await g.p.wait_for_timeout(6000)
    check(not await g.f.query_selector('#mock-ad'), 'SDK заблокирован: реклама')
    await g.shot('blocked'); await g.close('SDK заблокирован')
    print(f'готовая сборка: сошлось, без SDK запуск за {g.took:.1f} с')

async def main():
    subprocess.run(['node', 'tools/build-gamepush.mjs', '--dev', '--out=dist/check-gamepush'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
                   env={**os.environ, 'GAMEPUSH_PROJECT_ID': '12345', 'GAMEPUSH_PUBLIC_TOKEN': 'TestPublicToken0123456789'})
    for name, url in (('dev', DEV), ('rel', REL)):
        with open(os.path.join(ROOT, 'dist', 'check-gamepush', f'host-{name}.html'), 'w', encoding='utf-8') as f:
            f.write('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;overflow:hidden">'
                    f'<iframe src="{url}" allow="autoplay" style="display:block;border:0;width:100vw;height:100vh"></iframe>')
    srv = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'serve.mjs'), '.', str(PORT)], cwd=ROOT, env={**os.environ, 'PORT': str(PORT)}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(.8)
    if srv.poll() is not None: sys.exit(f'сервер не поднялся: порт {PORT} занят? Задайте другой через --port')
    try:
        async with async_playwright() as pw:
            b = await launch(pw, 'chromium')
            steps = {'sizes': sizes, 'ads': lambda b: ads(b, (1440, 900), False), 'ads-touch': lambda b: ads(b, (375, 667), True), 'nofill': nofill, 'langs': langs, 'cloud': cloud, 'release': release}
            only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else list(steps)
            for step in (steps[k](b) for k in only):
                try: await step
                except Exception as x: check(False, 'сценарий остановился: ' + ' / '.join(l.strip() for l in str(x).split('\n')[:3])[:300])
            await b.close()
    finally:
        srv.terminate()
    print('итого не сошлось:', len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
