"""Built demo on phone and desktop sizes: no requests, touch works. python3 tests/ui/demo_shots.py"""
import pathlib
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parents[2]; OUT = pathlib.Path('/tmp/shots'); OUT.mkdir(exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch(); bad = []
    for n, w, h, touch in [('port', 360, 740, True), ('land', 740, 360, True), ('desk', 1366, 768, False)]:
        c = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, device_scale_factor=2 if touch else 1); p = c.new_page()
        p.on('pageerror', lambda e: bad.append(str(e))); p.on('request', lambda r: bad.append(r.url[:80]) if not r.url.startswith(('data:', 'file:')) else None)
        p.goto((R/'demo/dist/index.html').as_uri()); p.wait_for_timeout(1800)
        assert p.evaluate("document.documentElement.scrollWidth") <= w, 'sideways scroll'
        hit = p.locator('.pad .d').bounding_box(); assert hit['width'] >= 44 and hit['height'] >= 40
        for _ in range(3): p.locator('.pad .d').click()
        assert p.evaluate("HB.ui.screens.home.list.index") == 3
        # hold OK on the remote = favourite, stays on Home
        bb = p.locator('.pad .ok').bounding_box(); before = p.evaluate("HB.store.favorites().length")
        p.mouse.move(bb['x']+20, bb['y']+20); p.mouse.down(); p.wait_for_timeout(750); p.mouse.up()
        assert p.evaluate("HB.store.favorites().length") == before+1 and p.evaluate("HB.ui.current().id") == 'home'
        # rows on the TV react to a tap: first focuses, second opens
        row = p.locator('.crow').nth(1); row.click(); row.click(); p.wait_for_timeout(500)
        assert p.evaluate("HB.ui.current().id") == 'full'
        p.locator('.pad .ok').click(); p.wait_for_timeout(400); p.screenshot(path=str(OUT/f'demo-{n}.png'))
        # phone flow
        p.evaluate("HB.ui.go('add')"); p.wait_for_timeout(200); p.locator('.add .btn').first.click(); p.wait_for_timeout(3500)
        assert p.evaluate("HB.ui.current().id") == 'home' and p.evaluate("HB.store.playlists().length") == 2
        p.screenshot(path=str(OUT/f'demo-{n}-2.png')); c.close()
    print('bad:', bad); b.close(); assert not bad
