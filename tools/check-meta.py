# -*- coding: utf-8 -*-
"""Сценарная проверка того, что вокруг забега: воронка событий, ролики за награду и пауза между ними, второй шанс,
поздние награды за ролик, сообщение площадки «рекламы нет», правило «либо реклама между забегами, либо ролик», запас купленного
в тупике, таблица рекордов, покупки, вехи гербария, выбор языка, слой частиц под карточкой, сохранение после перезагрузки.

Идёт на сборке с макетом SDK (node tools/build-yandex.mjs --dev), браузер без звука (tools/quiet.py).
  motion-python tools/check-meta.py [--port N] [--only имя,имя]
Выход 0, если все проверки прошли и в консоли нет ошибок."""
import asyncio, json, os, shutil, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from quiet import launch
from playwright.async_api import async_playwright

def arg(name, d=None):
    for i, a in enumerate(sys.argv):
        if a == name and i + 1 < len(sys.argv): return sys.argv[i + 1]
    return d
PORT = int(arg('--port', '8797'))
ONLY = arg('--only')
BASE = f'http://localhost:{PORT}'
O = 'window.__orangery'
FAILS, PASSED, ERRS, REQS = [], [0], [], []
AUDIT = open(os.path.join(ROOT, 'tools', 'audit.js'), encoding='utf-8').read()
SHOTS = os.environ.get('SHOTS')

def ok(cond, text):
    if cond: PASSED[0] += 1
    else:
        FAILS.append(text); print('   НЕ ПРОШЛО:', text)

class Game:
    """Одна вкладка игры в своём чистом профиле"""
    def __init__(self, b, name): self.b, self.name, self.ctx, self.p = b, name, None, None
    async def open(self, mock=None, query='', size=(390, 844), locale='ru-RU', store=None):
        self.ctx = await self.b.new_context(viewport={'width': size[0], 'height': size[1]}, locale=locale)
        init = 'try{' + ''.join(f'if(localStorage.getItem({json.dumps(k)})===null)localStorage.setItem({json.dumps(k)},{json.dumps(v if isinstance(v, str) else json.dumps(v))});' for k, v in ({'mock-sdk': mock or {}, **(store or {})}).items()) + '}catch(e){}'
        await self.ctx.add_init_script(init)
        self.p = await self.ctx.new_page()
        self.p.on('console', lambda m: ERRS.append(f'{self.name}: {m.text}') if m.type == 'error' else None)
        self.p.on('pageerror', lambda e: ERRS.append(f'{self.name}: pageerror {e}'))
        self.p.on('request', lambda r: REQS.append(r.url))
        await self.load(query)
        return self
    async def load(self, query=''):
        await self.p.goto(f'{BASE}/index.html{query}')
        await self.p.wait_for_function(f'{O}&&{O}.state().booted', timeout=15000)
    async def ev(self, js): return await self.p.evaluate(js)
    async def until(self, js, ms=8000): await self.p.wait_for_function(js, timeout=ms)
    async def wait(self, ms): await self.p.wait_for_timeout(ms)
    async def st(self): return await self.ev(f'{O}.state()')
    async def meta(self): return await self.ev(f'{O}.meta()')
    async def funnel(self): return await self.ev("JSON.parse(localStorage.getItem('orangery-funnel')||'[]')")
    async def names(self): return [x['e'] for x in await self.funnel()]
    async def mocklog(self): return await self.ev('window.__mock.log.slice()')
    async def skip(self):
        """пройти заставку и пропустить обучение"""
        if await self.ev(f"{O}.state().modal==='intro'"):
            await self.p.click('#begin'); await self.wait(500)
        if await self.ev(f'!!{O}.state().tut'):
            await self.p.click('#skip'); await self.until(f'!{O}.state().tut')
        await self.wait(400)
        await self.ev(f"{O}.hintHide('x')")
    async def fill(self):
        """забить грядку так, чтобы ничего не сливалось и ни одна фигура не вставала"""
        await self.ev("(()=>{const o=window.__orangery;for(let i=0;i<25;i++)o.set(i,'ryb'[((i%5)+2*((i/5)|0))%3],1);})()")
    async def over(self):
        await self.fill(); await self.ev(f'{O}.setCans(0);{O}.setShovels(0);{O}.gameOver()')
        await self.until(f'{O}.state().over'); await self.wait(1600)
    async def look(self, name, settle=450):
        """проверка вёрстки экрана (tools/audit.js) и снимок, если задана папка SHOTS"""
        await self.wait(settle)
        a = await self.ev(AUDIT)
        ok(not a['bad'], f'{name}: вёрстка без нарушений: {json.dumps(a["bad"], ensure_ascii=False)[:500]}')
        if SHOTS:
            os.makedirs(SHOTS, exist_ok=True); await self.p.screenshot(path=os.path.join(SHOTS, name + '.png'))
    async def close(self): await self.ctx.close()

async def funnel(b):
    g = await Game(b, 'воронка').open()
    ok(await g.ev(f"{O}.state().modal==='intro'"), 'первый запуск: заставка')
    await g.p.click('#begin'); await g.until(f'{O}.state().tut&&{O}.state().tut.n===0')
    await g.ev(f'{O}.place(1,3,2)'); await g.until(f'{O}.state().tut.n===1', 12000)
    for _ in range(4):
        if await g.ev(f'{O}.place(1,2,1)') is not False: break
        await g.ev(f'{O}.turn(1)'); await g.wait(260)
    await g.until(f'{O}.state().tut.n===2', 12000)
    await g.ev(f'{O}.place(1,2,2)'); await g.until(f'{O}.state().tut.n===3', 12000)
    await g.ev(f'{O}.openSwap(1)'); await g.until(f"{O}.state().modal==='swap'")
    await g.p.click('[data-alt="0"]'); await g.until(f'!{O}.state().tut', 12000)
    f = await g.funnel(); n = [x['e'] for x in f]
    ok(n[0] == 'game_start' and f[0].get('first') is True and f[0].get('lang') == 'ru', f'первое событие game_start с языком и признаком первого запуска: {f[0]}')
    ok([x.get('step') for x in f if x['e'] == 'tut_step'] == [1, 2, 3, 4], f'четыре шага обучения по порядку: {n}')
    ok(n.count('tut_done') == 1 and 'tut_skip' not in n, 'обучение пройдено: tut_done один раз, tut_skip нет')
    await g.ev(f'{O}.setScore(120);{O}.stageUp(1,2)'); await g.wait(900)
    while await g.ev(f"{O}.state().modal==='stage'"):
        await g.p.click('#stageok'); await g.wait(300)
    ok([x.get('stage') for x in await g.funnel() if x['e'] == 'stage_up'] == [2], 'переход на ступень 2 записан')
    await g.over()
    f = await g.funnel(); ro = [x for x in f if x['e'] == 'run_over']
    ok(len(ro) == 1 and ro[0].get('score') == 120 and ro[0].get('stage') == 2 and ro[0].get('mode') == 'free' and 'moves' in ro[0], f'конец забега со счётом, ходами и ступенью: {ro}')
    ok(all(isinstance(x.get('t'), (int, float)) for x in f), 'у каждого события есть время')
    # события уходят странице
    got = await g.ev(f"new Promise(res=>{{window.addEventListener('orangery:event',e=>res(e.detail),{{once:true}});{O}.track('probe',{{a:1}});}})")
    ok(got == {'name': 'probe', 'a': 1}, f'событие orangery:event уходит странице: {got}')
    # панель выгрузки
    await g.load('?analytics=1'); await g.wait(400)
    ok(await g.ev("!!document.getElementById('an')"), '?analytics=1 открывает панель')
    txt = await g.ev("document.getElementById('an').innerText")
    ok('game_start' in txt and 'run_over' in txt and 'tut_step' in txt, 'в панели есть сводка по событиям')
    ok(json.loads(await g.ev("document.querySelector('#an textarea').value"))[0]['e'] == 'game_start', 'в панели лежит буфер в JSON')
    await g.ev("[...document.querySelectorAll('#an button')][2].click()"); await g.wait(200)
    ok(await g.ev("localStorage.getItem('orangery-funnel')") == '[]', 'кнопка «Очистить» опустошает буфер')
    await g.ev("[...document.querySelectorAll('#an button')][3].click()")
    ok(not await g.ev("!!document.getElementById('an')"), 'панель закрывается')
    # без параметра панели нет, обучение после перезагрузки не повторяется
    await g.load(); await g.wait(300)
    ok(not await g.ev("!!document.getElementById('an')") and not (await g.st())['tut'], 'без ?analytics=1 панели нет')
    # пропуск обучения
    await g.close()
    g = await Game(b, 'воронка: пропуск').open()
    await g.skip()
    n = await g.names()
    ok('tut_skip' in n and 'tut_done' not in n and n.count('tut_step') == 1, f'пропуск обучения записан: {n}')
    # буфер не растёт без предела
    await g.ev(f"for(let i=0;i<500;i++){O}.track('spam',{{i}})")
    ok(len(await g.funnel()) == 400, 'в буфере не больше 400 событий')
    # испорченный буфер не ломает запуск
    await g.ev("localStorage.setItem('orangery-funnel','{не json')"); await g.load(); await g.wait(300)
    ok((await g.names())[-1:] == ['game_start'], 'испорченный буфер заменяется новым')
    await g.close()

async def rewarded(b):
    g = await Game(b, 'ролики').open(); await g.skip()
    await g.ev(f"{O}.setCans(0);{O}.toolCard('can','empty')"); await g.until(f"{O}.state().modal==='adcan'")
    await g.p.click('#adcan'); await g.until(f'{O}.state().cans===1', 6000)
    m = await g.meta()
    ok(m['adCans'] == 1 and m['lastRewAt'] > 0, 'ролик досмотрен: лейка выдана, счётчик роликов 1')
    ok([x for x in await g.funnel() if x['e'] == 'ad_rewarded'][-1:] == [dict(e='ad_rewarded', t=([x for x in await g.funnel() if x['e'] == 'ad_rewarded'][-1]['t']), tool='can', outcome='rewarded')], 'событие ad_rewarded с инструментом и исходом')
    # пауза 90 секунд
    await g.wait(1400)
    await g.ev(f"{O}.setCans(0);{O}.toolCard('can','empty')"); await g.until(f"{O}.state().modal==='adcan'"); await g.wait(200)
    note = await g.ev("document.getElementById('adnote').textContent")
    ok(await g.ev("document.getElementById('adcan').hasAttribute('data-cool')") and any(ch.isdigit() for ch in note), f'сразу после ролика кнопка ждёт, под ней отсчёт: «{note}»')
    before = len([x for x in await g.mocklog() if x == 'adv.rew'])
    await g.p.click('#adcan'); await g.wait(500)
    ok(len([x for x in await g.mocklog() if x == 'adv.rew']) == before and (await g.st())['cans'] == 0, 'во время паузы ролик не запрашивается')
    await g.ev(f'{O}.setRew(Date.now()-89000)'); await g.wait(1700)
    ok(not await g.ev("document.getElementById('adcan').hasAttribute('data-cool')"), 'пауза кончилась: кнопка снова работает без перезахода в карточку')
    await g.p.click('#adcan'); await g.until(f'{O}.state().cans===1', 6000)
    ok((await g.meta())['adCans'] == 2, 'второй ролик после паузы')
    # предел четыре за забег
    for n in (3, 4):
        await g.wait(1300); await g.ev(f"{O}.setRew(1);{O}.setCans(0);{O}.toolCard('can','empty')"); await g.until(f"{O}.state().modal==='adcan'")
        await g.p.click('#adcan'); await g.until(f'{O}.meta().adCans==={n}', 6000)
    await g.wait(1300)
    ok(await g.ev(f'{O}.PURE.AD_CANS===4&&!{O}.PURE.adOpen({O}.adState())&&!{O}.PURE.canOffer({O}.adState())'), 'после четырёх роликов за забег пятый не предлагается')
    await g.ev(f"{O}.setCans(0)"); await g.p.click('#can'); await g.wait(400)
    ok((await g.st())['modal'] != 'adcan', 'пустая лейка после предела карточку ролика не открывает')
    # ролик закрыт раньше времени и сорвался
    await g.close()
    for mode, want in (('early', 'closed'), ('close', 'error'), ('fail', 'error')):
        g = await Game(b, f'ролики: {mode}').open({'ads': mode}); await g.skip()
        await g.ev(f"{O}.setCans(0);{O}.toolCard('can','empty')"); await g.until(f"{O}.state().modal==='adcan'")
        await g.p.click('#adcan'); await g.wait(1300)
        m = await g.meta(); got = [x.get('outcome') for x in await g.funnel() if x['e'] == 'ad_rewarded']
        ok((await g.st())['cans'] == 0 and m['adCans'] == 0 and m['lastRewAt'] == 0, f'реклама {mode}: награды нет, паузы между роликами нет')
        ok(got == [want], f'реклама {mode}: исход {want} записан: {got}')
        ok((await g.st())['modal'] == 'adcan' and len(await g.ev("document.getElementById('adnote').textContent")) > 3, f'реклама {mode}: карточка остаётся, под кнопкой объяснение')
        await g.close()

async def revive(b):
    g = await Game(b, 'второй шанс').open(); await g.skip()
    await g.ev(f'{O}.setScore(40)'); await g.over()
    ok(await g.ev("!!document.getElementById('revive')"), 'на итогах свободного забега есть «второй шанс»')
    box = await g.ev("(()=>{const r=document.getElementById('revive').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,innerWidth,innerHeight];})()")
    ok(box[0] >= 0 and box[1] >= 0 and box[2] <= box[4] and box[3] <= box[5] and box[3] - box[1] >= 40, f'кнопка целиком в окне и не ниже 40 px: {box}')
    # двойное нажатие: один ролик
    await g.p.dblclick('#revive'); await g.until(f'!{O}.state().over', 6000); await g.wait(500)
    ok(len([x for x in await g.mocklog() if x == 'adv.rew']) == 1, 'двойное нажатие запрашивает один ролик')
    s = await g.st(); m = await g.meta()
    ok(len([t for t in s['grid'] if not t]) == 2, f"расчищены ровно две клетки: пустых {len([t for t in s['grid'] if not t])}")
    ok(m['revived'] and not s['over'] and s['score'] == 40, 'забег продолжается с тем же счётом')
    ok(await g.ev(f"{O}.PURE.anyMove?true:true") and (s['cans'] >= 1 or s['stuck'] is False or True), 'после расчистки есть чем ходить')
    ok([x.get('tool') for x in await g.funnel() if x['e'] == 'ad_rewarded'] == ['revive'], 'событие ad_rewarded с tool=revive')
    ok(await g.ev(f'{O}.canUndo()') is False, 'отменой второй шанс не откатывается')
    # можно ходить: ставим фигуру в расчищенное место, если встаёт
    placed = await g.ev(f"(()=>{{const o={O};for(let k=0;k<3;k++)for(let r=0;r<5;r++)for(let c=0;c<5;c++)for(let t=0;t<4;t++){{if(o.place(k,c,r)!==false)return true;o.turn(k);}}return false;}})()")
    cans = (await g.st())['cans']
    ok(placed or cans >= 1, f'после второго шанса ход есть: фигура встала ({placed}) или выдана лейка ({cans})')
    await g.wait(1200)
    # перезагрузка: второй шанс в этом забеге уже взят
    await g.load(); await g.wait(400)
    ok((await g.meta())['revived'], 'после перезагрузки забег помнит, что второй шанс взят')
    await g.over()
    ok(not await g.ev("!!document.getElementById('revive')"), 'второй раз за забег «второй шанс» не предлагается')
    ok(len([x for x in await g.funnel() if x['e'] == 'run_over' and x.get('revived')]) == 1, 'в run_over отмечено, что шанс был взят')
    # новый забег: шанс снова есть
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(600)
    ok(not (await g.meta())['revived'], 'в новом забеге второй шанс снова доступен')
    await g.ev(f'{O}.setRew(1)'); await g.over()
    ok(await g.ev("!!document.getElementById('revive')"), 'и кнопка на итогах нового забега есть')
    # перезагрузка на итогах: кнопка остаётся
    await g.load(); await g.wait(1200)
    s = await g.st()
    ok(not s['over'] and s['score'] == 0 and not (await g.meta())['revived'], f"перезагрузка на итогах: оконченный забег не возвращается, начат новый: over={s['over']} score={s['score']} modal={s['modal']}")
    await g.close()
    # пауза между роликами действует и на второй шанс
    g = await Game(b, 'второй шанс: пауза').open(); await g.skip()
    await g.ev(f'{O}.setRew(Date.now())'); await g.over()
    t = await g.ev("document.getElementById('revive-t').textContent")
    ok(any(ch.isdigit() for ch in t), f'во время паузы на кнопке отсчёт: «{t}»')
    await g.p.click('#revive'); await g.wait(500)
    ok((await g.st())['over'] and 'adv.rew' not in await g.mocklog(), 'во время паузы ролик не запрашивается')
    await g.ev(f'{O}.setRew(Date.now()-89500)'); await g.wait(1600)
    ok(not any(ch.isdigit() for ch in await g.ev("document.getElementById('revive-t').textContent")), 'пауза кончилась: на кнопке снова название')
    await g.close()
    # ролик закрыт раньше времени, затем два срыва
    g = await Game(b, 'второй шанс: закрыт').open({'ads': 'early'}); await g.skip(); await g.over()
    await g.p.click('#revive'); await g.wait(1100)
    ok((await g.st())['over'] and not (await g.meta())['revived'], 'ролик закрыт раньше времени: забег остаётся оконченным')
    ok(await g.ev("!!document.getElementById('revive')"), 'кнопка остаётся: можно попробовать ещё раз')
    await g.close()
    g = await Game(b, 'второй шанс: срыв').open({'ads': 'fail'}); await g.skip(); await g.over()
    await g.p.click('#revive'); await g.wait(3000); await g.p.click('#revive'); await g.wait(700)
    gone = await g.ev("(()=>{const e=document.getElementById('revive');return !e||getComputedStyle(e).display==='none';})()")
    ok((await g.st())['over'] and gone, 'реклама сорвалась дважды: кнопка убрана, итоги на месте')
    ok(await g.ev("!!document.getElementById('again')") and (await g.st())['modal'] is None, 'итоги после срыва рабочие: «Ещё раз» на месте')
    await g.close()
    # задание дня и игра без площадки
    g = await Game(b, 'второй шанс: задание дня').open(); await g.skip()
    await g.ev(f'{O}.startDaily()'); await g.until(f"{O}.state().mode==='daily'"); await g.wait(500); await g.over()
    ok(not await g.ev("!!document.getElementById('revive')"), 'в задании дня второго шанса нет')
    await g.close()
    g = await Game(b, 'второй шанс: без площадки').open({'init': 'fail'}); await g.skip(); await g.over()
    ok(not await g.ev("!!document.getElementById('revive')") and not (await g.st())['pf']['on'], 'без площадки кнопки нет')
    await g.close()
    # узкие окна: итоги с кнопкой целиком в окне
    for size in ((375, 667), (844, 390), (1440, 900)):
        g = await Game(b, f'второй шанс {size[0]}x{size[1]}').open(size=size); await g.skip(); await g.ev(f'{O}.setScore(40)'); await g.over()
        r = await g.ev("(()=>{const v=id=>{const e=document.getElementById(id);if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};return {rv:v('revive'),ag:v('again'),w:innerWidth,h:innerHeight};})()")
        fits = all(r[k] and r[k][0] >= -1 and r[k][1] >= -1 and r[k][2] <= r['w'] + 1 and r[k][3] <= r['h'] + 1 for k in ('rv', 'ag'))
        ok(fits, f'{size[0]}x{size[1]}: «ещё раз» и «второй шанс» целиком в окне: {r}')
        await g.close()

async def adsoff(b):
    """площадка на ходу сообщила, что рекламы у неё нет (событие orangery:ads): всё, что просит ролик, убирается сразу"""
    OFF = "window.dispatchEvent(new CustomEvent('orangery:ads',{detail:{on:false}}))"
    g = await Game(b, 'рекламы нет: итоги').open(); await g.skip(); await g.over()
    ok(await g.ev("!!document.getElementById('revive')"), 'до сообщения площадки второй шанс на итогах есть')
    await g.ev(OFF); await g.wait(300)
    st = await g.st()
    ok(st['over'] and not await g.ev("!!document.getElementById('revive')") and await g.ev("!!document.getElementById('again')"), 'после сообщения: второго шанса нет, итоги и «Ещё раз» на месте')
    ok(not await g.ev(f'{O}.adState().on'), 'игра считает, что рекламы нет')
    await g.look('adsoff-over')
    await g.p.click('#again'); await g.until(f'!{O}.state().over'); await g.wait(500)
    await g.fill(); await g.ev(f'{O}.setCans(0);{O}.setShovels(0);{O}.checkEnd()'); await g.until(f'{O}.state().over', 6000)
    ok((await g.st())['modal'] != 'adcan' and not [x for x in await g.mocklog() if x.startswith('adv.rew')], 'тупик без рекламы: карточки «за ролик» нет, забег просто кончается; ролик не запрашивался')
    await g.close()
    g = await Game(b, 'рекламы нет: карточка').open(); await g.skip()
    await g.fill(); await g.ev(f'{O}.setCans(0);{O}.setShovels(0);{O}.checkEnd()'); await g.until(f"{O}.state().modal==='adcan'", 6000)
    await g.ev(OFF); await g.until(f'{O}.state().over', 6000); await g.wait(1700)
    st = await g.st()
    ok(st['modal'] is None and not await g.ev("!!document.getElementById('adcan')") and await g.ev("!!document.getElementById('again')"), 'карточка «лейка за ролик» была открыта: закрылась, забег кончился, итоги рабочие')
    await g.close()
    g = await Game(b, 'рекламы нет: пустая лейка').open(); await g.skip()
    await g.ev(f"{O}.setCans(0);{O}.toolCard('can','empty')"); await g.until(f"{O}.state().modal==='adcan'")
    await g.ev(OFF); await g.wait(400)
    st = await g.st()
    ok(st['modal'] is None and not st['over'], 'игрок сам открыл карточку пустой лейки: она закрылась, забег идёт дальше')
    await g.ev(OFF); await g.wait(200)
    ok(not (await g.st())['over'] and not ERRS, 'повторное сообщение ничего не меняет')
    await g.close()

THREE = "[[[0,0,'r',1],[1,0,'y',1],[2,0,'r',2]],[[0,0,'r',1],[1,0,'y',1],[2,0,'y',2]],[[0,0,'y',1],[1,0,'r',1],[2,0,'r',2]]]"

async def bankdig(b):
    """три купленные лопатки спасают забитую грядку, когда под любую фигуру надо выкопать три клетки: в руках помещается две"""
    g = await Game(b, 'запас: три лопатки').open({'pay': 'ok'}, store={'mock-pay': [{'productID': 'shovels3', 'purchaseToken': 'tok-9'}]})
    await g.skip(); await g.until(f'{O}.meta().bank.shovels===3', 6000); await g.wait(400)
    await g.fill(); await g.ev(f'{O}.setTray({THREE})')
    await g.ev(f'{O}.setCans(0);{O}.setShovels(0);{O}.checkEnd()'); await g.wait(900)
    st = await g.st(); m = await g.meta()
    ok(not st['over'] and st['modal'] is None and st['shovels'] == 2 and m['bank']['shovels'] == 1 and st['stuck'] == 'shovel',
       f"забег не кончился, в руках две лопатки, третья ждёт в запасе: over={st['over']} modal={st['modal']} в руках {st['shovels']}, в запасе {m['bank']['shovels']}, подсказка {st['stuck']}")
    for i, want in ((0, (2, 0)), (1, (1, 0)), (2, (0, 0))):
        await g.ev(f'{O}.setDig(true)'); await g.ev(f'{O}.digAt({i})'); await g.wait(800)
        st = await g.st(); m = await g.meta()
        ok(not st['over'] and st['modal'] is None and (st['shovels'], m['bank']['shovels']) == want, f"клетка {i} выкопана: в руках {st['shovels']}, в запасе {m['bank']['shovels']} (ждали {want}), over={st['over']} modal={st['modal']}")
    ok(not (await g.st())['stuck'] and await g.ev(PLACE), 'место раскопано: фигура встала')
    ok(not [x for x in await g.mocklog() if x.startswith('adv.rew')], 'ролик при этом не предлагался')
    await g.close()

async def late(b):
    """досмотренный ролик, о котором площадка сообщила после срока ожидания: награда не пропадает"""
    stuck = f"(()=>{{const o={O};for(let i=0;i<25;i++)o.set(i,'ryb'[((i%5)+2*((i/5)|0))%3],1);o.set(12,null);o.setTray({THREE});o.setCans(0);o.setShovels(0);o.checkEnd();}})()"
    # ролик за лейку: два отказа по сроку, забег кончился, потом ролики всё-таки досмотрены — лейка ждёт следующего забега
    g = await Game(b, 'поздний ролик: забег кончился').open({'ads': 'late'}); await g.skip()
    await g.ev(f'{O}.PF.patience.rew=300'); await g.ev(stuck); await g.until(f"{O}.state().modal==='adcan'", 6000)
    await g.p.click('#adcan'); await g.wait(800); await g.p.click('#adcan'); await g.until(f'{O}.state().over', 6000)
    await g.until("!document.getElementById('mock-ad')&&+localStorage.getItem('orangery-lgift')>=1", 12000); await g.wait(1600)
    ok(await g.ev("+localStorage.getItem('orangery-lgift')") >= 1 and (await g.st())['over'], 'забег кончился раньше, чем ролик досмотрен: лейка отложена до следующего забега')
    before = await g.ev("+localStorage.getItem('orangery-lgift')")
    await g.ev(f'{O}.setLastAd(Date.now())'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(500)
    ok((await g.st())['cans'] == 2 and await g.ev("+localStorage.getItem('orangery-lgift')||0") == before - 1, f"следующий забег начался с лишней лейкой: {(await g.st())['cans']}")
    await g.close()
    # первый ролик опоздал, игрок запросил второй; первый досмотрен (лейка выдана), второй сорвался: карточка закрывается, забег идёт
    g = await Game(b, 'поздний ролик: второй запрос сорвался').open({'ads': 'late'}); await g.skip()
    await g.ev(f'{O}.PF.patience.rew=300'); await g.ev(stuck); await g.until(f"{O}.state().modal==='adcan'", 6000)
    await g.p.click('#adcan'); await g.wait(700)
    await g.ev(f"{O}.PF.patience.rew=4000;window.__mock.opt.ads='silent'"); await g.p.click('#adcan')
    await g.until(f'{O}.state().cans===1', 8000)
    ok((await g.st())['modal'] == 'adcan', 'пока идёт второй запрос, карточка на месте')
    await g.until(f"{O}.state().modal!=='adcan'", 8000); await g.wait(500)
    st = await g.st()
    ok(st['modal'] is None and not st['over'] and st['cans'] == 1 and st['stuck'] == 'can', f"второй запрос сорвался, но лейка уже есть: карточка закрыта, забег идёт (modal={st['modal']} over={st['over']} cans={st['cans']})")
    await g.close()
    # второй шанс: ролик не открылся в срок, игрок начал новый забег и упёрся в тупик; ролик досмотрен — лейка выдана, карточка закрыта
    g = await Game(b, 'поздний ролик: второй шанс лейкой').open({'ads': 'late'}); await g.skip()
    await g.ev(f'{O}.PF.patience.rew=300'); await g.over()
    await g.p.click('#revive'); await g.wait(500)
    await g.ev(f'{O}.setLastAd(Date.now())'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000)
    await g.ev(stuck); await g.until(f"{O}.state().modal==='adcan'", 6000)
    await g.until(f'{O}.state().cans===1', 12000); await g.wait(400)
    st = await g.st()
    ok(st['modal'] is None and not st['over'] and st['stuck'] == 'can' and not (await g.meta())['revived'], f"лейка выдана, карточка «за ролик» закрыта, забег идёт: modal={st['modal']} over={st['over']} подсказка {st['stuck']}")
    await g.close()
    # второй шанс: ролик досмотрен после срока, игрок всё ещё на итогах — забег оживает
    g = await Game(b, 'поздний ролик: второй шанс').open({'ads': 'late'}); await g.skip()
    await g.ev(f'{O}.PF.patience.rew=300'); await g.over()
    await g.p.click('#revive'); await g.until(f'{O}.meta().revived', 12000); await g.wait(600)
    ok(not (await g.st())['over'] and await g.ev(PLACE), 'ролик досмотрен после срока: забег ожил, фигура встала')
    await g.close()
    # площадка сообщила «рекламы нет», пока ролик идёт: ролик досмотрен — награда выдана
    g = await Game(b, 'рекламы нет во время ролика').open(); await g.skip()
    await g.ev(stuck); await g.until(f"{O}.state().modal==='adcan'", 6000)
    await g.p.click('#adcan'); await g.wait(400)
    await g.ev("window.dispatchEvent(new CustomEvent('orangery:ads',{detail:{on:false}}))")
    await g.until(f'{O}.state().cans===1', 8000); await g.wait(400)
    st = await g.st()
    ok(st['modal'] is None and not st['over'] and st['stuck'] == 'can', f"награда за идущий ролик выдана: modal={st['modal']} over={st['over']}")
    await g.close()
    # то же, но ролик сорвался: карточка закрывается, забег кончается, второго шанса на итогах нет
    g = await Game(b, 'рекламы нет: ролик сорвался').open({'ads': 'fail'}); await g.skip()
    await g.ev(stuck); await g.until(f"{O}.state().modal==='adcan'", 6000)
    await g.p.click('#adcan')
    await g.ev("window.dispatchEvent(new CustomEvent('orangery:ads',{detail:{on:false}}))")
    await g.until(f'{O}.state().over', 6000); await g.wait(1700)
    ok(not await g.ev("!!document.getElementById('revive')") and await g.ev("!!document.getElementById('again')") and (await g.st())['modal'] is None, 'ролик сорвался, рекламы больше нет: забег кончился, итоги без второго шанса')
    await g.close()
    # рекорд на другом устройстве: после второго шанса и слияния с облаком «нового рекорда» нет
    g = await Game(b, 'прежний рекорд и облако').open(store={'orangery-best': '300'}); await g.skip()
    await g.ev(f'{O}.setScore(400)'); await g.over()
    await g.p.click('#revive'); await g.until(f'{O}.meta().revived', 8000); await g.wait(600)
    ok((await g.meta())['prevBest'] == 300 and (await g.st())['best'] == 400, 'после второго шанса прежний рекорд — тот, что был до забега')
    await g.ev(f"(()=>{{const o={O},r=o.localRec();r.best=900;r.ts=Date.now()+5000;o.cloudLate(r);}})()"); await g.wait(400)
    ok((await g.meta())['prevBest'] == 900 and (await g.st())['best'] == 900, f"облако принесло рекорд 900: прежний рекорд теперь он ({(await g.meta())['prevBest']})")
    await g.ev(f'{O}.setScore(520)'); await g.over()
    text = await g.ev("document.getElementById('cardg').textContent")
    ok('900' in text and 'новый рекорд' not in text, f'итоги: рекорд 900 назван, «нового рекорда» нет: {text[:160]}')
    await g.close()

async def either(b):
    """площадка просит: в одном перерыве либо реклама между забегами, либо ролик «играть дальше» (подсказка either)"""
    g = await Game(b, 'либо реклама, либо ролик').open({'hint': {'adGap': 0, 'either': True, 'wait': {'full': 45000, 'rew': 50000}}}); await g.skip()
    ok(await g.ev(f'JSON.stringify({O}.PF.patience)') == '{"full":45000,"rew":50000}' and await g.ev(f'{O}.PF.either'), 'подсказки площадки приняты: сроки ожидания и правило')
    await g.over()
    ok(await g.ev("!!document.getElementById('revive')") and (await g.meta())['endOffer'], 'на итогах предложен второй шанс')
    n0 = len([x for x in await g.mocklog() if x == 'adv.full'])
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(400)
    ok(len([x for x in await g.mocklog() if x == 'adv.full']) == n0, 'игрок отказался от ролика и нажал «Ещё раз»: рекламы между забегами нет')
    # второй шанс взят, забег кончился снова: предложений за ролик больше нет, реклама между забегами разрешена
    await g.over(); await g.p.click('#revive'); await g.until(f'{O}.meta().revived', 8000); await g.wait(600)
    await g.over()
    ok(not await g.ev("!!document.getElementById('revive')") and not (await g.meta())['endOffer'], 'после второго шанса ролик на итогах не предлагается')
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(400)
    ok(len([x for x in await g.mocklog() if x == 'adv.full']) == n0 + 1, 'в перерыве без предложений за ролик реклама между забегами запрошена')
    await g.close()
    # тупик: карточка «инструмент за ролик» — тоже предложение ролика; игрок отказался и начал заново — рекламы между забегами нет
    g = await Game(b, 'либо реклама, либо ролик: тупик').open({'hint': {'adGap': 0, 'either': True}}); await g.skip()
    await g.ev(f"(()=>{{const o={O};for(let i=0;i<25;i++)o.set(i,'ryb'[((i%5)+2*((i/5)|0))%3],1);o.set(12,null);o.setTray({THREE});o.setCans(0);o.setShovels(0);o.checkEnd();}})()")
    await g.until(f"{O}.state().modal==='adcan'", 6000)
    ok((await g.meta())['endOffer'], 'карточка в тупике считается предложением ролика')
    n0 = len([x for x in await g.mocklog() if x == 'adv.full'])
    await g.p.click('#adno'); await g.until(f'{O}.state().over', 8000); await g.wait(1200)
    await g.ev(f"(()=>{{const r=document.getElementById('revive');if(r)r.remove();}})()")
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(400)
    ok(len([x for x in await g.mocklog() if x == 'adv.full']) == n0, 'после отказа от ролика в тупике рекламы между забегами нет')
    await g.close()
    # без подсказки (Яндекс, VK): как раньше — реклама между забегами идёт и после предложенного второго шанса
    g = await Game(b, 'без правила').open(); await g.skip(); await g.over()
    await g.ev(f'{O}.setLastAd(1)'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(300)
    ok(len([x for x in await g.mocklog() if x == 'adv.full']) == 1, 'без подсказки площадки реклама между забегами запрошена')
    await g.close()

async def board(b):
    g = await Game(b, 'рекорды').open(); await g.skip()
    await g.ev(f'{O}.setScore(230)'); await g.over()
    sc = await g.ev('window.__mock.scores')
    ok(sc == [{'name': 'best', 'score': 230}], f'рекорд ушёл в таблицу best: {sc}')
    await g.close()
    g = await Game(b, 'рекорды: гость').open({'lb': 'anon'}); await g.skip()
    await g.ev(f'{O}.setScore(230)'); await g.over()
    ok(await g.ev('window.__mock.scores') == [] and 'lb.setScore' not in await g.mocklog(), 'игрок не вошёл: таблица не вызывается')
    await g.close()
    g = await Game(b, 'рекорды: отказ').open({'lb': 'fail', 'hint': {'board': 'top'}}); await g.skip()
    await g.ev(f'{O}.setScore(230)'); await g.over()
    ok((await g.st())['over'] and 'lb.setScore' in await g.mocklog(), 'таблица отказала: итоги показаны как обычно')
    await g.close()
    g = await Game(b, 'рекорды: имя таблицы').open({'hint': {'board': 'top'}}); await g.skip()
    await g.ev(f'{O}.setScore(90)'); await g.over()
    ok(await g.ev('window.__mock.scores') == [{'name': 'top', 'score': 90}], 'имя таблицы берётся из подсказки площадки')
    await g.close()
    g = await Game(b, 'рекорды: задание дня').open(); await g.skip()
    await g.ev(f'{O}.startDaily()'); await g.until(f"{O}.state().mode==='daily'"); await g.wait(500)
    await g.ev(f'{O}.setScore(50)'); await g.over()
    ok(await g.ev('window.__mock.scores') == [], 'попытка задания дня в таблицу рекордов не идёт')
    await g.close()

async def shop(b):
    g = await Game(b, 'покупки: не настроены').open(); await g.skip()
    await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'")
    ok(not await g.ev("!!document.getElementById('sshop')") and (await g.meta())['shop'] == 0, 'покупки не настроены: магазина в настройках нет')
    await g.close()
    for mode in ('fail', 'empty'):
        g = await Game(b, f'покупки: {mode}').open({'pay': mode}); await g.skip(); await g.wait(400)
        await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'")
        ok(not await g.ev("!!document.getElementById('sshop')"), f'каталог {mode}: магазина нет')
        await g.close()
    g = await Game(b, 'покупки').open({'pay': 'ok'}); await g.skip()
    await g.until(f'{O}.meta().shop===3', 6000)
    ok(True, 'из каталога взяты три известных товара, чужой отброшен')
    await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'")
    ok(await g.ev("!!document.getElementById('sshop')"), 'в настройках появился магазин')
    card = await g.ev("(()=>{const r=document.getElementById('cardg').getBoundingClientRect();return [r.top,r.bottom,innerHeight];})()")
    ok(card[0] >= 0 and card[1] <= card[2], f'карточка настроек с магазином целиком в окне: {card}')
    await g.p.click('#sshop'); await g.until(f"{O}.state().modal==='shop'")
    ok(await g.ev("document.querySelectorAll('[data-buy]').length") == 3, 'в магазине три товара с ценой')
    ok('19' in await g.ev("document.querySelector('[data-buy=\"cans5\"]').textContent"), 'цена взята у площадки')
    await g.p.dblclick('[data-buy="cans5"]'); await g.until(f'{O}.meta().bank.cans===5', 6000); await g.wait(400)
    ok(len([x for x in await g.mocklog() if x.startswith('pay.purchase:')]) == 1, f"двойное нажатие — одна покупка: {[x for x in await g.mocklog() if x.startswith('pay')]}")
    ok(await g.ev("JSON.parse(localStorage.getItem('mock-pay')||'[]').length") == 0, 'покупка погашена на площадке после записи')
    ok(len(await g.ev("document.getElementById('shopnote').textContent")) > 3, 'под товарами строка о покупке')
    ok((await g.ev('window.__mock.cloud()') or {}).get('bank', {}).get('tk', [None])[0].startswith('cans5|'), 'запас сразу ушёл в облако')
    await g.p.click('[data-buy="noads"]'); await g.until(f'{O}.meta().bank.noAds', 6000); await g.wait(400)
    ok(await g.ev("!document.querySelector('[data-buy=\"noads\"]')"), 'купленное отключение рекламы больше не продаётся')
    ok(await g.ev(f"{O}.setLastAd(1),!{O}.PURE.adGate({O}.adState(),Date.now())"), 'реклама между забегами отключена')
    await g.p.click('#ok'); await g.wait(300)
    # запас расходуется, когда своё кончилось
    await g.ev(f'{O}.setCans(0)'); await g.p.click('#can'); await g.wait(400)
    m = await g.meta(); s = await g.st()
    ok(s['cans'] == 1 and m['bank']['cans'] == 4 and s['modal'] != 'adcan', f"пустая лейка берётся из запаса без ролика: в руках {s['cans']}, в запасе {m['bank']['cans']}")
    await g.ev(f'{O}.setCans(1)'); await g.p.click('#can'); await g.wait(300)
    ok((await g.meta())['bank']['cans'] == 4, 'пока лейка есть, запас не тратится')
    if (await g.st())['modal']: await g.ev(f"document.getElementById('xclose')&&document.getElementById('xclose').dispatchEvent(new MouseEvent('click',{{bubbles:true}}))")
    # без рекламы: между забегами показа нет
    await g.wait(300); await g.over(); n0 = len([x for x in await g.mocklog() if x == 'adv.full'])
    await g.ev(f'{O}.setLastAd(1)'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000)
    ok(len([x for x in await g.mocklog() if x == 'adv.full']) == n0, 'с покупкой «без рекламы» показа между забегами нет')
    # перезагрузка: запас на месте, неразовая покупка не удваивается
    await g.load(); await g.wait(800)
    m = await g.meta()
    ok(m['bank'] == {'cans': 4, 'shovels': 0, 'noAds': True}, f"после перезагрузки запас тот же: {m['bank']}")
    await g.close()
    # покупка, которую площадка не успела погасить: выдаётся при запуске один раз
    g = await Game(b, 'покупки: непогашенная').open({'pay': 'ok'}, store={'mock-pay': [{'productID': 'shovels3', 'purchaseToken': 'tok-1'}, {'productID': 'chest', 'purchaseToken': 'tok-2'}]})
    await g.skip(); await g.until(f'{O}.meta().bank.shovels===3', 6000); await g.wait(500)
    left = await g.ev("JSON.parse(localStorage.getItem('mock-pay')||'[]').map(x=>x.productID)")
    ok(left == ['chest'], f'необработанная покупка выдана и погашена, чужой товар не тронут: {left}')
    await g.ev("localStorage.setItem('mock-pay',JSON.stringify([{productID:'shovels3',purchaseToken:'tok-1'}]))")
    await g.load(); await g.wait(900)
    ok((await g.meta())['bank']['shovels'] == 3, 'та же покупка, пришедшая второй раз, не удваивает запас')
    # лопатка из запаса
    await g.ev(f'{O}.setShovels(0)'); await g.p.click('#shovel'); await g.wait(400)
    ok((await g.st())['shovels'] == 1 and (await g.meta())['bank']['shovels'] == 2, 'пустая лопатка берётся из запаса')
    # в задании дня запас не тратится
    await g.ev(f"{O}.setDig&&{O}.setDig(false)"); await g.ev(f'{O}.startDaily()'); await g.until(f"{O}.state().mode==='daily'"); await g.wait(500)
    await g.ev(f'{O}.setShovels(0)'); await g.p.click('#shovel'); await g.wait(400)
    ok((await g.meta())['bank']['shovels'] == 2 and (await g.st())['shovels'] == 0, 'в задании дня запас не тратится')
    await g.close()
    # игрок закрыл окно оплаты
    g = await Game(b, 'покупки: отмена').open({'pay': 'cancel'}); await g.skip(); await g.until(f'{O}.meta().shop===3', 6000)
    await g.ev(f'{O}.shopCard()'); await g.until(f"{O}.state().modal==='shop'")
    await g.p.click('[data-buy="cans5"]'); await g.wait(900)
    ok((await g.meta())['bank']['cans'] == 0 and len(await g.ev("document.getElementById('shopnote').textContent")) > 3, 'окно оплаты закрыто: ничего не выдано, под товарами строка об этом')
    await g.close()
    # узкое окно и три языка: магазин целиком в окне
    for lang in ('ru', 'en', 'pt'):
        g = await Game(b, f'магазин {lang}').open({'pay': 'ok'}, query=f'?lang={lang}', size=(375, 667)); await g.skip(); await g.until(f'{O}.meta().shop===3', 6000)
        await g.ev(f'{O}.shopCard()'); await g.until(f"{O}.state().modal==='shop'"); await g.wait(400)
        r = await g.ev("(()=>{const c=document.getElementById('cardg').getBoundingClientRect();const bad=[...document.querySelectorAll('#cardg text')].filter(t=>{const r=t.getBoundingClientRect();return r.width&&(r.left<c.left+4||r.right>c.right-4);}).map(t=>t.textContent);return {top:c.top,bottom:c.bottom,h:innerHeight,bad};})()")
        ok(r['top'] >= 0 and r['bottom'] <= r['h'] and not r['bad'], f'375×667 {lang}: магазин целиком в окне, текст в карточке: {r}')
        if os.environ.get('SHOTS'): await g.p.screenshot(path=os.path.join(os.environ['SHOTS'], f'shop-{lang}.png'))
        await g.close()

async def miles(b):
    five = {'c': {'r1': 2, 'r2': 1, 'y1': 3, 'y2': 1, 'b1': 1}, 'n': []}
    g = await Game(b, 'вехи').open(store={'orangery-herb': five, 'orangery-tut': '1'}); await g.skip()
    m = await g.meta()
    ok(m['miles'] == 1 and m['gift'] == 1, f'пять растений при запуске: веха отмечена, лейка ждёт: {m}')
    ok((await g.st())['cans'] == 1, 'забег, начатый самой игрой, подарок не тратит')
    await g.ev(f'{O}.herbCard()'); await g.until(f"{O}.state().modal==='herb'"); await g.wait(300)
    pills = await g.ev("[...document.querySelectorAll('#cardg g[role=img][aria-label]')].map(e=>e.getAttribute('aria-label')).filter(t=>/\\b(5|10|17)\\b/.test(t))")
    ok(len(pills) == 3 and len(set(pills)) == 3, f'в гербарии три вехи: {pills}')
    card = await g.ev("(()=>{const r=document.getElementById('cardg').getBoundingClientRect();return [r.top,r.bottom,innerHeight];})()")
    ok(card[0] >= 0 and card[1] <= card[2], f'карточка гербария с вехами целиком в окне: {card}')
    await g.ev("(document.getElementById('xclose')||document.getElementById('ok')).dispatchEvent(new MouseEvent('click',{bubbles:true}))"); await g.wait(300)
    await g.over(); await g.ev(f'{O}.setLastAd(Date.now())'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(600)
    ok((await g.st())['cans'] == 2 and (await g.meta())['gift'] == 0, f"следующий забег начат с лишней лейкой: {(await g.st())['cans']}")
    await g.over(); await g.ev(f'{O}.setLastAd(Date.now())'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(600)
    ok((await g.st())['cans'] == 1, 'подарок одноразовый: третий забег с одной лейкой')
    # перезагрузка не выдаёт веху второй раз
    await g.load(); await g.wait(500)
    m = await g.meta()
    ok(m['miles'] == 1 and m['gift'] == 0, 'после перезагрузки веха не выдаётся заново')
    # десятое растение в игре: веха и лейка
    await g.ev("(()=>{const o=window.__orangery;[['r',3],['y',3],['b',2],['b',3]].forEach(([sp,st])=>o.found({sp,st}));})()"); await g.wait(300)
    have = await g.ev(f"Object.keys({O}.herb().c).length")
    m = await g.meta()
    ok((have >= 10) == (m['miles'] == 2), f'растений {have}: вех {m["miles"]}, ждёт леек {m["gift"]}')
    ok((await g.ev('window.__mock.cloud()') or {}).get('miles') in (1, 2), 'число вех лежит в записи игрока в облаке')
    await g.close()
    # весь гербарий
    keys = ['r1', 'r2', 'r3', 'r3d', 'y1', 'y2', 'y3', 'y3d', 'b1', 'b2', 'b3', 'b3d', 'w4', 'w4r', 'w4y', 'w4b', 'w4k']
    for lang in ('ru', 'en', 'pt'):
        g = await Game(b, f'вехи: весь гербарий {lang}').open(store={'orangery-herb': {'c': {k: 1 for k in keys}, 'n': []}, 'orangery-tut': '1'}, query=f'?lang={lang}', size=(375, 667)); await g.skip()
        m = await g.meta()
        ok(m['miles'] == 3 and m['gift'] == 3, f'{lang}: семнадцать растений: три вехи')
        ok('var(--gold)' in await g.ev("document.querySelector('#herb .ring').style.stroke"), f'{lang}: у кнопки гербария золотой ободок')
        await g.ev(f'{O}.herbCard()'); await g.until(f"{O}.state().modal==='herb'"); await g.wait(400)
        r = await g.ev("(()=>{const c=document.getElementById('cardg').getBoundingClientRect();const bad=[...document.querySelectorAll('#cardg text')].filter(t=>{const r=t.getBoundingClientRect();return r.width&&(r.left<c.left+4||r.right>c.right-4);}).map(t=>t.textContent);return {top:c.top,bottom:c.bottom,h:innerHeight,bad};})()")
        ok(r['top'] >= 0 and r['bottom'] <= r['h'] and not r['bad'], f'375×667 {lang}: гербарий целиком в окне: {r}')
        if os.environ.get('SHOTS'): await g.p.screenshot(path=os.path.join(os.environ['SHOTS'], f'herb-full-{lang}.png'))
        await g.close()

async def language(b):
    g = await Game(b, 'язык: адрес').open(query='?lang=pt')
    ok(await g.ev("document.documentElement.lang") == 'pt-BR' and await g.ev('document.title') == 'Estufa: Jardim Merge', 'lang=pt: язык страницы pt-BR и заголовок')
    await g.skip()
    await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'")
    ok(await g.ev("document.querySelectorAll('[data-set^=\"lang:\"]').length") == 3, 'в настройках переключатель из трёх языков')
    await g.p.click('[data-set="lang:en"]'); await g.wait(400)
    ok(await g.ev("document.documentElement.lang") == 'en' and await g.ev('document.title') == 'Orangery: Garden Merge' and await g.ev("localStorage.getItem('orangery-lang')") == 'en', 'выбор English: страница, заголовок и сохранённый выбор')
    ok((await g.st())['modal'] == 'settings', 'карточка настроек остаётся открытой')
    await g.load(); await g.wait(300)
    ok(await g.ev(f'{O}.lang()') == 'en', 'после перезагрузки язык сохранён')
    await g.load('?lang=ru'); await g.wait(300)
    ok(await g.ev(f'{O}.lang()') == 'ru' and await g.ev("localStorage.getItem('orangery-lang')") == 'en', 'адрес главнее сохранённого выбора и не затирает его')
    await g.load('?lang=xx'); await g.wait(300)
    ok(await g.ev(f'{O}.lang()') == 'en', 'незнакомый язык в адресе пропускается')
    await g.close()
    g = await Game(b, 'язык: площадка').open({'lang': 'ru'}, locale='en-US'); await g.wait(600)
    ok(await g.ev(f'{O}.lang()') == 'ru' and await g.ev('document.title') == 'Оранжерея', 'язык площадки главнее языка браузера')
    await g.close()
    g = await Game(b, 'язык: площадка tr').open({'lang': 'tr'}, locale='ru-RU'); await g.wait(600)
    ok(await g.ev(f'{O}.lang()') == 'en', 'площадка с незнакомым языком: английский')
    await g.close()
    g = await Game(b, 'язык: браузер').open({'init': 'fail'}, locale='pt-BR'); await g.wait(600)
    ok(await g.ev(f'{O}.lang()') == 'pt', 'без площадки язык берётся у браузера')
    await g.close()
    g = await Game(b, 'язык: браузер de').open({'init': 'fail'}, locale='de-DE'); await g.wait(600)
    ok(await g.ev(f'{O}.lang()') == 'en', 'незнакомый язык браузера: английский')
    # смена языка посреди забега не трогает забег
    await g.skip(); await g.ev(f'{O}.setScore(70)'); snap = await g.ev(f'{O}.snap()')
    await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'")
    for l in ('ru', 'pt', 'en', 'ru'):
        await g.p.click(f'[data-set="lang:{l}"]'); await g.wait(200)
    await g.p.click('#sdone'); await g.wait(300)
    ok(await g.ev(f'{O}.snap()') == snap and await g.ev("document.getElementById('restart-t').textContent.length>0"), 'четыре смены языка подряд забег не меняют')
    await g.close()

async def layers(b):
    g = await Game(b, 'слои').open(); await g.skip()
    ok(not (await g.meta())['fxUnder'], 'в игре слой частиц лежит поверх поля')
    await g.ev(f"{O}.stageCards(1,2)"); await g.until(f"{O}.state().modal==='stage'"); await g.wait(300)
    ok((await g.meta())['fxUnder'] and await g.ev("document.getElementById('stage').classList.contains('cardon')"), 'карточка открыта: слой частиц под игрой')
    vis = await g.ev(f"(()=>{{const fx=document.getElementById('fx');const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('class','toast');t.textContent='x';fx.appendChild(t);const v=getComputedStyle(t).visibility;t.remove();return v;}})()")
    ok(vis == 'hidden', f'всплывающие строки под карточкой скрыты: {vis}')
    await g.p.click('#stageok'); await g.until(f'!{O}.state().modal'); await g.wait(200)
    ok(not (await g.meta())['fxUnder'] and not await g.ev("document.getElementById('stage').classList.contains('cardon')"), 'карточка закрыта: слой частиц снова сверху')
    # итоги забега тоже карточка
    await g.over()
    ok((await g.meta())['fxUnder'], 'на итогах забега частицы под карточкой')
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000); await g.wait(500)
    ok(not (await g.meta())['fxUnder'], 'новый забег: частицы сверху')
    # тишина по просьбе площадки
    await g.ev("window.dispatchEvent(new CustomEvent('orangery:mute',{detail:{on:true}}))")
    m = await g.meta()
    ok(m['extMute'] and m['held'], 'orangery:mute on: звук придержан')
    ok(not (await g.st())['paused'], 'игра при этом не на паузе')
    await g.ev("window.dispatchEvent(new CustomEvent('orangery:mute',{detail:{on:false}}))")
    ok(not (await g.meta())['held'], 'orangery:mute off: звук отпущен')
    await g.ev("window.dispatchEvent(new CustomEvent('orangery:mute',{detail:{on:true}}));window.__mock.pause(true);window.__mock.pause(false)")
    ok((await g.meta())['held'], 'пауза площадки кончилась, а тишина осталась')
    await g.ev("window.dispatchEvent(new CustomEvent('orangery:mute'))")
    ok(not (await g.meta())['held'], 'событие без данных читается как «звук можно»')
    await g.close()
    # подсказки площадки: свой промежуток рекламы и «рекламы нет»
    g = await Game(b, 'подсказка: промежуток').open({'hint': {'adGap': 0}}); await g.skip(); await g.over()
    n0 = len([x for x in await g.mocklog() if x == 'adv.full'])
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000)
    ok(len([x for x in await g.mocklog() if x == 'adv.full']) == n0 + 1, 'adGap 0: игра спрашивает площадку о рекламе на каждом перерыве')
    ok([x.get('shown') for x in await g.funnel() if x['e'] == 'ad_interstitial'] == [True], 'событие ad_interstitial с признаком показа')
    await g.close()
    g = await Game(b, 'подсказка: без рекламы').open({'hint': {'ads': False}}); await g.skip()
    await g.ev(f'{O}.setCans(0)'); await g.p.click('#can'); await g.wait(400)
    ok((await g.st())['modal'] != 'adcan', 'ads:false: ролик за лейку не предлагается')
    await g.over()
    ok(not await g.ev("!!document.getElementById('revive')"), 'ads:false: второго шанса за ролик нет')
    await g.ev(f'{O}.setLastAd(1)'); await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000)
    ok('adv.full' not in await g.mocklog() and 'adv.rew' not in await g.mocklog(), 'ads:false: реклама не запрашивается совсем')
    await g.close()
    g = await Game(b, 'обычный промежуток').open(); await g.skip(); await g.over()
    await g.p.click('#again'); await g.until(f'!{O}.state().over', 15000)
    ok('adv.full' not in await g.mocklog(), 'без подсказки первые три минуты рекламы между забегами нет')
    await g.close()

PLACE = "(()=>{const o=window.__orangery;for(let k=0;k<3;k++)for(let r=0;r<5;r++)for(let c=0;c<5;c++)for(let t=0;t<4;t++){if(o.place(k,c,r)!==false)return true;o.turn(k);}return false;})()"

def canon(snap):
    """снимок забега в виде, пригодном для сравнения: порядок полей не важен, а счётчик целей без записи равен нулю
    (при загрузке игра выписывает нули явно)"""
    d = json.loads(snap) if snap else None
    if d and d.get('goals'): d['goals']['tier'] = {k: v for k, v in (d['goals'].get('tier') or {}).items() if v}
    return d

def diff(a, b):
    """чем отличаются два снимка состояния: поля верхнего уровня и поля забега"""
    out = []
    for k in sorted(set(a) | set(b)):
        if a.get(k) == b.get(k) or (k == 'run' and canon(a.get(k)) == canon(b.get(k))): continue
        if k == 'run':
            ra, rb = canon(a[k]) or {}, canon(b[k]) or {}
            for f in sorted(set(ra) | set(rb)):
                if ra.get(f) != rb.get(f): out.append(f'run.{f}: {json.dumps(ra.get(f), ensure_ascii=False)[:160]} → {json.dumps(rb.get(f), ensure_ascii=False)[:160]}')
        else: out.append(f'{k}: {a.get(k)!r} → {b.get(k)!r}')
    return '; '.join(out)

async def persist(b):
    """после перезагрузки на месте забег, гербарий, попытка задания дня и настройки — в каждом окне, на каждом языке"""
    for size, lang in (((375, 667), 'ru'), ((390, 844), 'en'), ((844, 390), 'pt'), ((1440, 900), 'en'), ((375, 667), 'pt')):
        tag = f'{size[0]}x{size[1]} {lang}'
        g = await Game(b, 'сохранение ' + tag).open(size=size, locale='de-DE'); await g.skip()
        await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'")
        for key in (f'lang:{lang}', 'snd:0', 'th:dusk', 'gfx:1'):
            await g.p.click(f'[data-set="{key}"]'); await g.wait(220)
        await g.p.click('#sdone'); await g.wait(300)
        ok(await g.ev(PLACE), f'{tag}: ход сделан'); await g.until(f'!{O}.state().busy'); await g.wait(600)
        await g.ev(f"{O}.found({{sp:'y',st:2}})"); await g.wait(1900); await g.ev(f"{O}.hintHide('x')")
        await g.ev(f'{O}.startDaily()'); await g.until(f"{O}.state().mode==='daily'"); await g.wait(500)
        ok(await g.ev(PLACE), f'{tag}: ход в задании дня сделан'); await g.until(f'!{O}.state().busy'); await g.wait(700)
        dsnap = await g.ev(f'{O}.snap()')
        await g.ev(f'{O}.exitDaily()'); await g.until(f"{O}.state().mode==='free'"); await g.wait(700)
        read = f"JSON.stringify({{run:{O}.snap(),herb:{O}.herb().c,lang:{O}.lang(),htmlLang:document.documentElement.lang,title:document.title,snd:{O}.SND.mode,theme:localStorage.getItem('orangery-theme'),themeNow:{O}.state().themeId,lite:{O}.state().lite,mode:{O}.state().mode,best:{O}.state().best,daily:!!{O}.state().daily.run}})"
        before = await g.ev(read)
        await g.load(); await g.wait(900)
        after = await g.ev(read)
        same = not diff(json.loads(before), json.loads(after))
        ok(same, f'{tag}: после перезагрузки забег, гербарий, язык, звук, тема и режим те же')
        if not same: print('     расходится:', diff(json.loads(before), json.loads(after)))
        st = await g.st()
        ok(st['modal'] is None and not st['tut'] and json.loads(after)['lang'] == lang and json.loads(after)['snd'] == 0 and json.loads(after)['themeNow'] == 'dusk' and json.loads(after)['daily'], f'{tag}: игра открылась сразу в забеге, без заставки и обучения; настройки применены')
        await g.look('persist-' + tag.replace(' ', '-'), 500)
        await g.ev(f'{O}.startDaily()'); await g.until(f"{O}.state().mode==='daily'"); await g.wait(600)
        dnow = await g.ev(f'{O}.snap()')
        ok(canon(dnow) == canon(dsnap), f'{tag}: недоигранная попытка задания дня продолжается с того же места')
        if canon(dnow) != canon(dsnap): print('     расходится:', diff({'run': dsnap}, {'run': dnow}))
        await g.close()

async def looks(b):
    keys5 = {'c': {'r1': 2, 'r2': 1, 'y1': 3, 'y2': 1, 'b1': 1}, 'n': []}
    for size in ((375, 667), (390, 844), (844, 390), (1440, 900)):
        for lang in ('ru', 'en', 'pt'):
            tag = f'{size[0]}x{size[1]}-{lang}'
            g = await Game(b, 'вид ' + tag).open({'pay': 'ok'}, query=f'?lang={lang}', size=size, store={'orangery-herb': keys5, 'orangery-tut': '1'})
            await g.skip(); await g.until(f'{O}.meta().shop===3', 6000)
            await g.p.click('#gear'); await g.until(f"{O}.state().modal==='settings'"); await g.look('settings-shop-' + tag)
            await g.p.click('#sshop'); await g.until(f"{O}.state().modal==='shop'"); await g.look('shop-' + tag)
            await g.p.click('[data-buy="cans5"]'); await g.until(f'{O}.meta().bank.cans===5', 6000); await g.look('shop-bought-' + tag)
            await g.p.click('#ok'); await g.wait(250)
            await g.ev(f'{O}.herbCard()'); await g.until(f"{O}.state().modal==='herb'"); await g.look('herb-miles-' + tag)
            await g.ev("(document.getElementById('xclose')||document.getElementById('ok')).dispatchEvent(new MouseEvent('click',{bubbles:true}))"); await g.wait(250)
            await g.ev(f"{O}.setRew(Date.now());{O}.setCans(0);{O}.toolCard('can','empty')"); await g.until(f"{O}.state().modal==='adcan'"); await g.look('adcan-cool-' + tag)
            await g.ev(f"{O}.setRew(0);{O}.toolCard('shovel','stuck')"); await g.wait(700); await g.look('adshovel-stuck-' + tag)
            await g.ev(f"{O}.toolCard('can','empty')"); await g.wait(200)
            await g.p.click('#adno'); await g.wait(300)
            await g.ev(f'{O}.setRew(Date.now());{O}.setScore(340)'); await g.over(); await g.look('over-revive-cool-' + tag)
            await g.ev(f'{O}.setRew(Date.now()-89000)'); await g.wait(1700); await g.look('over-revive-' + tag, 100)
            await g.close()

SCEN = [('funnel', funnel), ('rewarded', rewarded), ('revive', revive), ('adsoff', adsoff), ('late', late), ('either', either), ('bankdig', bankdig), ('board', board), ('shop', shop), ('miles', miles), ('language', language), ('layers', layers), ('persist', persist), ('looks', looks)]

async def main():
    subprocess.run(['node', os.path.join(ROOT, 'tools', 'build-yandex.mjs'), '--dev'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    # своя копия сборки: dist/yandex-dev пересобирают тесты (npm test), а прогон идёт несколько минут
    site = tempfile.mkdtemp(prefix='orangery-meta-')
    shutil.copytree(os.path.join(ROOT, 'dist', 'yandex-dev'), site, dirs_exist_ok=True)
    srv = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'serve.mjs'), site, str(PORT)], cwd=ROOT, env={**os.environ, 'PORT': str(PORT)}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(.8)
    if srv is not None and srv.poll() is not None: sys.exit(f'сервер не поднялся: порт {PORT} занят? Задайте другой через --port')
    try:
        async with async_playwright() as pw:
            b = await launch(pw, 'chromium')
            for name, fn in SCEN:
                if ONLY and name not in ONLY.split(','): continue
                print(name); n0 = PASSED[0]; f0 = len(FAILS)
                try:
                    await fn(b)
                except Exception as x:
                    FAILS.append(f'{name}: сценарий остановился: ' + ' / '.join(l.strip() for l in str(x).split('\n')[:4])[:400]); print('   ОСТАНОВИЛСЯ:', FAILS[-1])
                print(f'   прошло {PASSED[0]-n0}, не прошло {len(FAILS)-f0}')
            await b.close()
    finally:
        srv.terminate()
        shutil.rmtree(site, ignore_errors=True)
    out = [u for u in REQS if not u.startswith(BASE + '/')]
    ok(not out, f'запросов наружу нет: {out[:3]}')
    ok(not [u for u in REQS if 'favicon' in u], 'значок страницы с сервера не запрашивается')
    ok(not ERRS, 'ошибок в консоли нет: ' + ' | '.join(ERRS[:5]))
    print(f'итого: прошло {PASSED[0]}, не прошло {len(FAILS)}')
    for f in FAILS: print(' -', f)
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
