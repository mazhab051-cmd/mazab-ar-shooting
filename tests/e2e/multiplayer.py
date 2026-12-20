# Browser test. Start a server in the game folder first: python3 -m http.server 8765
# Needs: pip install playwright && playwright install chromium. Screenshots go to ./test-shots/
import asyncio, json
from playwright.async_api import async_playwright
ARGS=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']
# Fake detector: one person standing in the middle, wearing window.__fakeColor
FAKE = "window.__MAZAB_FAKE_DETECTOR = (v) => window.__fakeColor === undefined ? [] : [{ bbox: [v.videoWidth*0.35, v.videoHeight*0.3, v.videoWidth*0.3, v.videoHeight*0.65], score: 0.9, class: 'person', color: window.__fakeColor }];"
async def page(ctx, slot, name, errs):
    pg = await ctx.new_page()
    pg.on('console', lambda m: errs.append(f'[{slot}] {m.type}: {m.text}') if m.type=='error' else None)
    pg.on('pageerror', lambda e: errs.append(f'[{slot}] PAGEERROR {e}'))
    await pg.add_init_script(FAKE)
    await pg.goto(f'http://localhost:8765/?test=1&net=local&slot={slot}')
    await pg.wait_for_selector('#menu.on', timeout=20000)
    await pg.evaluate(f"window.__MAZAB.profile.name = '{name}'")
    return pg
snap = "(() => { const s = window.__MAZAB.G.snap; return s && { phase: s.phase, players: s.players.map(p => [p.name, p.color, p.health, p.alive, p.kills, p.deaths, p.connected, p.ready]) }; })()"
import os; os.makedirs("test-shots", exist_ok=True)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=ARGS)
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, has_touch=True, is_mobile=True)
        await ctx.grant_permissions(['camera'])
        errs=[]
        A = await page(ctx, 'hosta', 'Mazab', errs)
        B = await page(ctx, 'guestb', 'Rahul', errs)
        await A.evaluate("window.__MAZAB.profile.color='red'"); await B.evaluate("window.__MAZAB.profile.color='blue'")
        # A creates a room with a low score limit
        await A.click('#menu [data-act=createMenu]'); await A.wait_for_selector('#create.on')
        await A.select_option('#cScore', '5'); await A.select_option('#cHealth', '60')
        await A.click('#createBtn'); await A.wait_for_selector('#lobby.on', timeout=10000)
        code = (await A.inner_text('#lCode')).strip(); print('room code', code)
        # B joins by code
        await B.click('#menu [data-go=join]'); await B.fill('#jCode', code); await B.click('#joinBtn')
        await B.wait_for_selector('#lobby.on', timeout=10000); await B.wait_for_timeout(600)
        print('A sees', await A.evaluate(snap)); print('B sees', await B.evaluate(snap))
        await B.click('[data-act=prepCam]'); await B.wait_for_timeout(800)
        await B.click('#lReady'); await A.click('[data-act=prepCam]'); await A.wait_for_timeout(800)
        await A.screenshot(path='test-shots/07_lobby_host.png')
        await A.click('#lStart'); await A.wait_for_selector('#game.on', timeout=10000)
        await B.wait_for_selector('#game.on', timeout=10000)
        await B.screenshot(path='test-shots/08_countdown.png')
        await A.wait_for_timeout(5300)   # countdown + spawn protection
        print('phase', await A.evaluate("window.__MAZAB.G.snap.phase"))
        # A aims at B (blue top) and fires
        await A.evaluate("window.__fakeColor = 'blue'"); await A.wait_for_timeout(400)
        await A.screenshot(path='test-shots/09_target_lock.png')
        for i in range(3):
            await A.evaluate("window.__MAZAB.tryFire()"); await A.wait_for_timeout(330)
        await B.wait_for_timeout(300)
        print('after 3 shots A', await A.evaluate(snap)); print('after 3 shots B', await B.evaluate(snap))
        await B.screenshot(path='test-shots/10_b_hurt.png')
        # Duplicate shot replay must not double count
        dup = await A.evaluate("(() => { const r = window.__MAZAB.G.room; r.server.fire(r.pid, {shotId:'same-1', weapon:'pistol', hit:{color:'blue'}}); return r.server.fire(r.pid, {shotId:'same-1', weapon:'pistol', hit:{color:'blue'}}).error; })()")
        print('duplicate shot ->', dup)
        await A.wait_for_timeout(350)
        await A.evaluate("window.__MAZAB.tryFire()"); await A.wait_for_timeout(600)
        print('B after kill', await B.evaluate(snap))
        await B.screenshot(path='test-shots/11_b_dead.png')
        # B disconnects (tab closed) and comes back
        await B.close(); await A.wait_for_timeout(7000)
        print('A sees B offline', await A.evaluate(snap))
        B = await page(ctx, 'guestb', 'Rahul', errs)
        await B.click('#menu [data-go=join]'); await B.fill('#jCode', code); await B.click('#joinBtn')
        await B.wait_for_selector('#game.on', timeout=12000); await B.wait_for_timeout(800)
        print('after rejoin A', await A.evaluate(snap))
        # B gets revenge: shoots A (red) until match ends by score limit (5)
        await B.evaluate("window.__fakeColor = 'red'")
        await A.evaluate("window.__fakeColor = undefined")
        for i in range(200):
            ph = await B.evaluate("window.__MAZAB.G.snap.phase")
            if ph == 'ended': break
            await B.evaluate("window.__MAZAB.tryFire()"); await B.wait_for_timeout(300)
        await B.wait_for_selector('#results.on', timeout=15000); await A.wait_for_selector('#results.on', timeout=15000)
        await B.wait_for_timeout(500)
        await A.screenshot(path='test-shots/12_results_host.png'); await B.screenshot(path='test-shots/13_results_guest.png')
        print('results', await A.evaluate("JSON.stringify(window.__MAZAB.G.snap.results.rank.map(r=>[r.name,r.score,r.kills,r.deaths,r.accuracy]))"), await A.evaluate("window.__MAZAB.G.snap.results.winner === window.__MAZAB.profile.id"))
        print('rewards A', await A.evaluate("JSON.stringify(window.__MAZAB.profile.d.stats)"))
        print('rewards B', await B.evaluate("JSON.stringify(window.__MAZAB.profile.d.stats)"))
        # Host returns everyone to the lobby
        await A.click('#rLobby'); await A.wait_for_selector('#lobby.on', timeout=5000); await B.wait_for_selector('#lobby.on', timeout=5000)
        print('back in lobby', await B.evaluate("window.__MAZAB.G.snap.phase"))
        # Host leaves -> guest told
        await A.click('[data-act=leaveRoom]'); await A.click('#modalBody [data-i="0"]')
        await B.wait_for_selector('#modal.on', timeout=5000); print('guest modal:', (await B.inner_text('#modalBody'))[:60])
        print('ERRORS:\n' + '\n'.join(errs[:20]))
        await b.close()
asyncio.run(main())
