# -*- coding: utf-8 -*-
"""Перебор окон и языков «Оранжереи»: motion-python tools/sweep.py [папка для снимков] [--langs ru,en,pt] [--sizes 375x667,...] [--shots]

Открывает исходный index.html (сервер поднимает сам, браузер без звука через tools/quiet.py) в каждом окне на каждом языке,
проходит сцены (вступление, четыре шага обучения, подсказки, карточки ступеней, настройки, правила, гербарий, цели,
задание дня, итоги, экскурсия) и в каждой проверяет:
  - надпись не выходит за край окна, за карточку и за рамку своей кнопки;
  - две надписи не наезжают друг на друга;
  - в консоли нет ошибок, нет запросов с ответом 404.
Отдельно печатает надписи, которые на этом языке шире русских и ничем не ограничены: их место проверяется глазами по снимкам.
Код возврата 1, если найдено хоть одно нарушение."""
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quiet import launch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
OUT = os.path.abspath(ARGS[0]) if ARGS else os.path.join(ROOT, 'dist', 'sweep')
def opt(name, default):
    for i, a in enumerate(sys.argv):
        if a == '--' + name and i + 1 < len(sys.argv): return sys.argv[i + 1]
    return default
LANGS = opt('langs', 'ru,en,pt').split(',')
SIZES = [tuple(int(v) for v in s.split('x')) for s in opt('sizes', '375x667,390x844,844x390,1440x900').split(',')]
SHOTS = '--shots' in sys.argv
ONLY = opt('scenes', '')
PORT = int(opt('port', '8793'))
BASE = os.environ.get('ORANGERY_BASE') or f'http://localhost:{PORT}/'

AUDIT = open(os.path.join(ROOT, 'tools', 'audit.js'), encoding='utf-8').read()

class Run:
    def __init__(self, page, lang, size, errs):
        self.p, self.lang, self.size, self.errs = page, lang, size, errs
        self.report, self.bad = {}, []
    async def ev(self, js): return await self.p.evaluate(js)
    async def until(self, js, ms=8000):
        await self.p.wait_for_function(js, timeout=ms)
    async def scene(self, name, shot=False, settle=380):
        if ONLY and not any(name.startswith(o) for o in ONLY.split(',')): return
        await self.p.wait_for_timeout(settle)
        a = await self.ev(AUDIT)
        self.report[name] = a['items']
        for b in a['bad']:
            self.bad.append((name, b))
        if SHOTS and shot:
            d = os.path.join(OUT, f'{self.size[0]}x{self.size[1]}')
            os.makedirs(d, exist_ok=True)
            await self.p.screenshot(path=os.path.join(d, f'{name}-{self.lang}.png'))

async def play(r):
    O = 'window.__orangery'
    await r.until(f'{O}&&{O}.state().booted')
    await r.until(f"{O}.state().modal==='intro'")
    await r.scene('01-intro', True)
    await r.p.click('#begin'); await r.until(f'{O}.state().tut&&{O}.state().tut.n===0')
    await r.scene('02-tut1', True)
    await r.ev(f'{O}.place(1,3,2)'); await r.until(f"{O}.state().tut.phase==='done'"); await r.scene('02-tut1-done', False, 1300)
    await r.until(f'{O}.state().tut.n===1'); await r.scene('03-tut2', True)
    await r.ev(f'{O}.turn(1)'); await r.scene('03-tut2-again')
    for _ in range(4):
        if await r.ev(f'{O}.place(1,2,1)') is not False: break
        await r.ev(f'{O}.turn(1)'); await r.p.wait_for_timeout(260)
    await r.until(f"{O}.state().tut.phase==='done'"); await r.scene('03-tut2-done', False, 1300)
    await r.until(f'{O}.state().tut.n===2'); await r.scene('04-tut3', True)
    await r.ev(f'{O}.place(1,2,2)'); await r.until(f"{O}.state().tut.phase==='done'"); await r.scene('04-tut3-done', False, 1300)
    await r.until(f'{O}.state().tut.n===3', 12000); await r.scene('05-tut4', True)
    await r.ev(f'{O}.openSwap(1)'); await r.until(f"{O}.state().modal==='swap'"); await r.scene('05-tut4-swap', True)
    await r.p.click('[data-alt="0"]'); await r.until(f"{O}.state().tut&&{O}.state().tut.phase==='done'"); await r.scene('05-tut4-done', False, 500)
    await r.until(f'!{O}.state().tut', 12000)
    await r.until(f"{O}.hintQ().on==='goals'", 6000); await r.scene('06-hint-goals', True, 500)
    await r.ev(f"{O}.hintHide('x')")
    await r.ev(f"{O}.found({{sp:'r',st:2}})"); await r.until(f"{O}.hintQ().on==='herb'", 6000); await r.scene('07-hint-herb', True, 500)
    await r.ev(f"{O}.hintHide('x')"); await r.p.wait_for_timeout(1700)
    await r.ev(f"{O}.setShovels(1);{O}.hint('shovel')"); await r.scene('08-hint-shovel', False, 500); await r.ev(f"{O}.hintHide('x')")
    await r.ev(f'{O}.setCans(3);{O}.setShovels(2);{O}.setScore(120)'); await r.scene('09-hud', True, 700)
    for n in (2, 3, 4, 5, 6):
        await r.ev(f'{O}.stageCards({n-1},{n})'); await r.until(f"{O}.state().modal==='stage'"); await r.scene(f'10-stage{n}', n == 2)
        await r.p.click('#stageok'); await r.until(f'!{O}.state().modal')
    await r.ev(f'{O}.setScore(1700)'); await r.p.wait_for_timeout(900)
    while await r.ev(f"{O}.state().modal==='stage'"):
        await r.p.click('#stageok'); await r.p.wait_for_timeout(300)
    await r.scene('11-hud-stage6', True, 600)
    await r.p.click('#gear'); await r.until(f"{O}.state().modal==='settings'"); await r.scene('12-settings', True)
    await r.p.click('#srestart'); await r.scene('12-settings-arm', False, 200); await r.p.click('#xclose')
    await r.ev(f'{O}.rules()'); await r.scene('13-rules1', True); await r.ev(f'{O}.rules(1)'); await r.scene('13-rules2', True); await r.p.click('#xclose')
    await r.ev(f'{O}.herbCard()'); await r.scene('14-herb', True)
    for k in ('r2', 'w4k', 'b3d', 'y3d'):
        await r.ev(f"{O}.herbCard('{k}',true)"); await r.scene('14-herb-' + k, False, 120)
    await r.p.click('#xclose') if await r.p.query_selector('#xclose') else await r.p.click('#ok')
    await r.ev(f'{O}.goalsCard()'); await r.scene('15-goals', True); await r.p.click('#ok')
    await r.ev(f'{O}.dailyCard()'); await r.until(f"{O}.state().modal==='daily'"); await r.scene('16-daily', True)
    await r.p.click('#dplay'); await r.until(f"{O}.state().mode==='daily'&&!{O}.state().modal"); await r.scene('17-daily-hud', True, 900)
    await r.ev(f"{O}.toolCard('can','stuck')"); await r.scene('18-adcan', True); await r.p.click('#adno'); await r.p.wait_for_timeout(500)
    if await r.ev(f'{O}.state().over'):
        await r.scene('19-daily-over', True, 900)
    await r.ev(f'{O}.exitDaily()'); await r.p.wait_for_timeout(500)
    await r.ev(f"{O}.toolCard('shovel','ask')"); await r.scene('18-adshovel'); await r.p.click('#adno'); await r.p.wait_for_timeout(300)
    await r.ev(f'{O}.tourStart(false)'); await r.p.wait_for_timeout(700)
    for i in range(8):
        if not await r.p.query_selector('#tnext'): break
        await r.scene(f'20-tour{i+1}', i in (0, 3, 5), 450); await r.p.click('#tnext'); await r.p.wait_for_timeout(600)
    await r.p.wait_for_timeout(500)
    await r.ev(f'{O}.gameOver()'); await r.until(f'{O}.state().over', 8000); await r.scene('21-over', True, 1500)

async def main():
    srv = None
    if not os.environ.get('ORANGERY_BASE'):
        srv = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'serve.mjs'), '.', str(PORT)], cwd=ROOT, env={**os.environ, 'PORT': str(PORT)}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(.8)
    if srv is not None and srv.poll() is not None: sys.exit(f'сервер не поднялся: порт {PORT} занят? Задайте другой через --port')
    total, reports = 0, {}
    try:
        async with async_playwright() as pw:
            b = await launch(pw, 'chromium')
            for size in SIZES:
                for lang in LANGS:
                    ctx = await b.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2 if SHOTS else 1, reduced_motion='no-preference')
                    page = await ctx.new_page(); errs = []
                    page.on('console', lambda m, e=errs: e.append('console: ' + m.text) if m.type == 'error' else None)
                    page.on('pageerror', lambda x, e=errs: e.append('pageerror: ' + str(x)))
                    page.on('response', lambda x, e=errs: e.append(f'{x.status}: {x.url}') if x.status >= 400 else None)
                    r = Run(page, lang, size, errs)
                    await page.goto(BASE + '?lang=' + lang)
                    try:
                        await play(r)
                    except Exception as x:
                        r.bad.append(('сценарий', {'k': 'остановился', 's': ' / '.join(l.strip() for l in str(x).split('\n')[:4])[:400]}))
                        if SHOTS:
                            os.makedirs(OUT, exist_ok=True); await page.screenshot(path=os.path.join(OUT, f'stop-{size[0]}x{size[1]}-{lang}.png'))
                    for e in errs: r.bad.append(('консоль', {'k': 'ошибка', 's': e[:200]}))
                    reports[(size, lang)] = r.report
                    tag = f'{size[0]}x{size[1]} {lang}'
                    print(f'{tag}: сцен {len(r.report)}, нарушений {len(r.bad)}')
                    for name, x in r.bad: print('   ', name, json.dumps(x, ensure_ascii=False))
                    total += len(r.bad)
                    await ctx.close()
            await b.close()
    finally:
        if srv: srv.terminate()
    # надписи шире русских и без ограничения: кандидаты на тесноту, смотреть по снимкам
    if 'ru' in LANGS:
        seen = set()
        for size in SIZES:
            ru = reports.get((size, 'ru'), {})
            for lang in LANGS:
                if lang == 'ru': continue
                for name, items in reports.get((size, lang), {}).items():
                    base = {x['i']: x for x in ru.get(name, [])}
                    for x in items:
                        o = base.get(x['i'])
                        if not o or x['toast']: continue
                        if x['fit'] or x['w'] > o['w'] * 1.12 + 4:
                            key = (lang, x['s'], x['fit'])
                            if key in seen: continue
                            seen.add(key)
                            print(f"шире: {size[0]}x{size[1]} {lang} {name}: «{x['s']}» {x['w']} против {o['w']} («{o['s']}»){' — ужато' if x['fit'] else ''}")
    print('итого нарушений:', total)
    sys.exit(1 if total else 0)

asyncio.run(main())
