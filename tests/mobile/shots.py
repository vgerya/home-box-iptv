"""Screenshots of the touch interface. python3 tests/mobile/shots.py [filter]"""
import sys
from playwright.sync_api import sync_playwright
from common import *
OUT = pathlib.Path('/tmp/mshots'); OUT.mkdir(exist_ok=True); F = sys.argv[1] if len(sys.argv) > 1 else ''
srv = serve(); errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        def run(tag, w, h, **k):
            if F and F not in tag: return
            p = open_page(b, w, h, errs, scale=1.5 if w < 1000 else 1, **k); J = p.evaluate
            def shot(n, ms=450): p.wait_for_timeout(ms); p.screenshot(path=str(OUT/('%s-%s.png' % (tag, n))))
            J("HB.ui.data"); shot('1-start'); p.locator('.pcard.mid').tap(); shot('2-playing', 900)
            J("HB.m.lists.sc.scrollTop=260"); shot('3-scrolled'); p.locator('.row:visible').nth(3).tap(); shot('4-other', 700)
            J("HB.m.go('fav')"); shot('5-fav'); J("HB.m.lists.setEdit(true)"); shot('6-edit', 150); J("HB.m.lists.setEdit(false)")
            J("HB.m.go('search')"); J("HB.m.lists.q.value='ар';HB.m.lists.run()"); shot('7-search'); J("HB.m.go('playlists')"); shot('8-playlists')
            J("HB.m.go('channels');HB.m.guide(HB.m.video.ch)"); shot('9-guide'); J("HB.m.closeAll()"); p.wait_for_timeout(300)
            r = p.locator('.row:visible').nth(2); r.dispatch_event('contextmenu'); shot('a-menu'); J("HB.m.closeAll()"); p.wait_for_timeout(260)
            J("HB.m.add.show()"); shot('b-add', 200); J("HB.m.add.take('Сервер: http://tv.example.com:8080 Логин: ivan Пароль: x1')"); shot('c-login', 200); J("HB.m.add.choose('file')"); shot('d-file', 200); J("HB.m.add.hide()")
            J("HB.m.add.show(true)"); shot('e-welcome', 200); J("HB.m.add.hide()"); J("HB.m.video.full(true)"); shot('f-full', 600); J("HB.m.full.hide()"); shot('g-full-clean', 300)
            p.context.close()
        run('p360', 360, 740, query='?safe=1'); run('p412', 412, 915); run('land', 915, 412); run('tab', 1280, 800); run('big', 360, 740, font=1.3); run('bigland', 740, 360, font=1.3); run('bigtab', 1280, 800, font=1.3); run('en', 412, 915, lang='en')
        b.close(); print('errors', errs[:5])
finally: srv.terminate()
