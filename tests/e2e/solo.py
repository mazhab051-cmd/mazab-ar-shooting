# Browser test. Start a server in the game folder first: python3 -m http.server 8765
# Needs: pip install playwright && playwright install chromium. Screenshots go to ./test-shots/
import asyncio
from playwright.async_api import async_playwright
ARGS=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']
AIM = """(i) => { const M = window.__MAZAB, t = M.G.solo.targets.filter(x=>!x.dead && x.kind==='drone')[i] || M.G.solo.targets.filter(x=>!x.dead)[0];
  const p = t.obj.getWorldPosition(new (M.stage.camera.position.constructor)()); M.aim.dragYaw = Math.atan2(-p.x, -p.z); M.aim.dragPitch = Math.atan2(p.y, Math.hypot(p.x, p.z)); return t.kind; }"""
import os; os.makedirs("test-shots", exist_ok=True)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=ARGS)
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        await ctx.grant_permissions(['camera'])
        pg = await ctx.new_page()
        errs=[]
        pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type=='error' else None)
        pg.on('pageerror', lambda e: errs.append('PAGEERROR '+str(e)))
        await pg.goto('http://localhost:8765/?test=1&net=local&slot=s')
        await pg.wait_for_selector('#menu.on', timeout=20000)
        await pg.click('#menu [data-act=solo][data-mode=practice]')
        await pg.wait_for_selector('#game.on')
        await pg.wait_for_timeout(1200)
        for i in range(10):
            await pg.evaluate(AIM, 0); await pg.evaluate("window.__MAZAB.tryFire()"); await pg.wait_for_timeout(300)
            if i == 4: await pg.screenshot(path='test-shots/03_practice_hit.png')
        print('practice', await pg.evaluate("window.__MAZAB.G.solo.hud()"), 'drones killed', await pg.evaluate("window.__MAZAB.G.solo.drones"))
        await pg.evaluate("window.__MAZAB.G.solo.time = 0.5")
        await pg.wait_for_selector('#results.on', timeout=8000)
        await pg.wait_for_timeout(400)
        await pg.screenshot(path='test-shots/04_results_practice.png')
        print('xp after practice', await pg.evaluate("window.__MAZAB.profile.d.xp"), await pg.evaluate("window.__MAZAB.profile.d.claimed.length"))
        # Survival
        await pg.click('[data-act=again]')
        await pg.wait_for_selector('#game.on'); await pg.wait_for_timeout(3500)
        await pg.evaluate("window.__MAZAB.selectWeapon('rifle')")
        hits=0
        for i in range(40):
            k = await pg.evaluate(AIM, 0); await pg.evaluate("window.__MAZAB.tryFire()"); await pg.wait_for_timeout(160)
            if i == 12: await pg.screenshot(path='test-shots/05_survival.png')
        h = await pg.evaluate("window.__MAZAB.G.solo.hud()")
        print('survival', h, 'drones', await pg.evaluate("window.__MAZAB.G.solo.drones"))
        await pg.evaluate("window.__MAZAB.G.solo.hurt(999)")
        await pg.wait_for_selector('#results.on', timeout=8000); await pg.wait_for_timeout(300)
        await pg.screenshot(path='test-shots/06_results_survival.png')
        st = await pg.evaluate("window.__MAZAB.profile.d.stats")
        print('stats', st)
        # reload -> progress persists
        await pg.reload(); await pg.wait_for_selector('#menu.on', timeout=20000)
        print('persisted xp', await pg.evaluate("window.__MAZAB.profile.d.xp"), await pg.evaluate("window.__MAZAB.profile.d.stats.bestWave"))
        print('\n'.join(errs[:20]))
        await b.close()
asyncio.run(main())
