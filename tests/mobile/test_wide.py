"""Search and favourites: the picture on top, the list under it, a swipe goes through the visible list."""
import sys
from common import *
from playwright.sync_api import sync_playwright
bad = []
def ok(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c: bad.append(m)
OUT = sys.argv[1] if len(sys.argv) > 1 else None
srv = serve()
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for w, h, font in ((360, 740, 1), (412, 915, 1), (360, 640, 1.3), (800, 1280, 1)):
            errs = []; p = open_page(b, w, h, errs, font=font, scale=2); J = p.evaluate; n = '%dx%d@%s ' % (w, h, font)
            shot = lambda k: OUT and p.screenshot(path='%s/w%d-%s-%s.png' % (OUT, w, font, k))
            rect = lambda: J("HB.m.video.rect")
            hole = lambda: J("()=>{const r=HB.m.video.rect;return document.elementsFromPoint(r.x+r.w/2,r.y+r.h/2).filter(e=>{const s=getComputedStyle(e);let o=1;for(let q=e;q;q=q.parentElement)o*=+getComputedStyle(q).opacity;return o>.05&&s.visibility!='hidden'&&!/, 0\\)|transparent/.test(s.backgroundColor)}).map(e=>e.className)}")
            J("HB.m.video.halt();HB.m.video.paint();HB.m.go('search')"); p.wait_for_timeout(150)
            ok(not J("HB.m.wide") and J("document.querySelector('.search').getBoundingClientRect().top") < 5, n + 'nothing on: the list has the whole screen'); shot('0-idle')
            J("HB.m.lists.q.value='канал';HB.m.lists.run()"); p.wait_for_timeout(100)
            if J("HB.m.lists.res.items.length") < 4: J("HB.m.lists.q.value='а';HB.m.lists.run()"); p.wait_for_timeout(100)
            total = J("HB.m.lists.res.items.length"); row = p.locator('.search .row:visible').nth(2); row.tap(); p.wait_for_timeout(900)
            r = rect(); foot = J("document.querySelector('.wbar').getBoundingClientRect().bottom")
            ok(J("HB.m.wide") and r['x'] <= (w - r['w']) / 2 + 1 and r['y'] < 5 and r['w'] == w, n + 'the picture is on top, edge to edge %s' % r); ok(foot < h * .5, n + 'picture and name take %d%% of the screen' % (foot * 100 / h)); ok(hole() == [], n + 'nothing covers the video %s' % hole()); shot('1-search')
            ids = J("HB.m.lists.res.items.map(c=>c.id)"); at = lambda: ids.index(J("HB.m.video.ch.id"))
            ok(at() == 2 and J("HB.m.video.near(1).id") == ids[3], n + 'neighbours come from the results (%d)' % total)
            vis = "(()=>{var r=document.querySelector('%s .row.on'),b=r&&r.getBoundingClientRect(),n=document.querySelector('.nav').getBoundingClientRect().top;return !!b&&b.top>=document.querySelector('.wbar').getBoundingClientRect().bottom-2&&b.bottom<=n+2})()"
            for k in range(9): J("HB.m.video.step(1,true)")
            p.wait_for_timeout(500); ok(at() == 11 % total and J(vis % '.search'), n + 'the marked row stays in sight after 9 channels (%d)' % at())
            y = r['h'] / 2 + r['y']; i = at(); drag(p, w - 60, y, 50, y); p.wait_for_timeout(700); ok(at() == (i + 1) % total, n + 'a swipe on the picture opens the next result')
            p.locator('.wbar .ib').first.tap(); p.wait_for_timeout(700); ok(at() == i, n + 'the arrow opens the previous result')
            J("HB.m.lists.q.focus();HBMock.safe({top:0,bottom:0,left:0,right:0,keyboard:%d})" % (h // 3)); p.wait_for_timeout(700); t = rect()
            if J("HB.m.wide"): ok(t['w'] == 160 and hole() == [], n + 'typing: small picture %s %s' % (t, hole()))
            shot('2-typing'); room = J("(()=>{var a=document.querySelector('.sbox').getBoundingClientRect();return innerHeight-HB.m.kb-a.bottom})()"); ok(room > 100, n + 'room for results over the keyboard: %d px' % room)
            J("HB.m.lists.q.value='zzzz';HB.m.lists.run()"); ok(J("HB.m.video.near(1)") is None, n + 'no results: no neighbours'); shot('3-none')
            J("HB.m.lists.q.blur();HBMock.safe({top:0,bottom:0,left:0,right:0,keyboard:0})"); p.wait_for_timeout(300); ok(rect()['w'] == w, n + 'the picture is wide again')
            J("HB.store.favorites().slice().forEach(i=>HB.store.toggleFavorite(i));[3,9,14,20,25].forEach(n=>HB.store.toggleFavorite(HB.ui.data.byNum(n).id));HB.m.go('fav')"); p.wait_for_timeout(300)
            f = J("HB.ui.data.list('*fav').map(c=>c.id)"); ok(J("HB.m.wide") and rect()['w'] == w, n + 'favourites have the same layout'); p.wait_for_timeout(500); J("HB.m.video.step(1,true)"); p.wait_for_timeout(100)
            ok(J("HB.m.video.ch.id") in f, n + 'next goes to a favourite'); a = f.index(J("HB.m.video.ch.id")); J("HB.m.video.step(1,true)"); p.wait_for_timeout(500); ok(J("HB.m.video.ch.id") == f[(a + 1) % 5], n + 'and then to the next favourite'); p.wait_for_timeout(500); ok(hole() == [], n + 'favourites: nothing covers the video %s' % hole()); shot('4-fav')
            J("HB.m.video.full(true)"); p.wait_for_timeout(400); ok(J("HB.m.full.on"), n + 'full screen'); J("HBMock.back()"); p.wait_for_timeout(400); ok(J("HB.m.tab") == 'fav' and rect()['w'] == w, n + 'and back')
            J("HB.m.go('channels')"); p.wait_for_timeout(300); ok(not J("HB.m.wide") and rect()['w'] < w and J("document.querySelector('.info').offsetHeight") > 60, n + 'channels keep their look'); shot('5-channels')
            J("HB.m.lists.pick(HB.m.lists.sections()[3].key)"); p.wait_for_timeout(100); J("HB.m.video.set(HB.m.lists.list.items,1,true);HB.m.lists.pick(HB.m.lists.sections()[4].key)"); own = J("HB.m.video.ctx.list.map(c=>c.id)")
            J("HB.m.go('fav')"); J("HB.m.go('search')"); J("HB.m.go('channels')"); ok(J("HB.m.video.ctx.list.map(c=>c.id)") == own, n + 'Channels go on through their own list')
            J("HB.m.go('search');HB.m.lists.q.value='';HB.m.lists.run();HB.m.lists.res.set(HB.ui.data.list('*all'));HB.m.video.set(HB.m.lists.res.items,2,true)"); p.wait_for_timeout(300)
            a = J("HB.m.video.ch.id"); nxt = J("HB.m.video.near(1).id"); J("HB.m.video.step(1);HB.m.go('channels')"); p.wait_for_timeout(400); ok(J("HB.m.video.ch.id") == nxt, n + 'a tab change during the slide keeps the chosen channel')
            J("HB.m.go('search');HB.m.lists.q.value='';HB.m.lists.res.set(HB.ui.data.list('*all'));HB.m.video.set(HB.m.lists.res.items,2,true);HB.m.lists.ssc.scrollTop=0;HB.m.video.full(true)"); p.wait_for_timeout(200)
            if w >= 500: J("HB.m.full.set(false)")
            else:
                p.set_viewport_size({'width': h, 'height': w}); p.wait_for_timeout(300)
                for k in range(20): J("HB.m.video.step(1,true)")
                J("HB.m.full.set(false)"); p.wait_for_timeout(200); p.set_viewport_size({'width': w, 'height': h}); p.wait_for_timeout(500); ok(J("HB.m.wide") and J(vis % '.search'), n + 'the marked row is in sight after zapping on the side')
            J("HB.m.lists.q.focus();HBMock.safe({top:0,bottom:0,left:0,right:0,keyboard:220});HB.m.video.state='error';HB.m.video.info={code:'NET'};HB.m.video.paint()"); p.wait_for_timeout(200)
            if J("HB.m.wide"): ok(J("document.querySelector('.pcard.mid .pc-msg').offsetHeight") > 14, n + 'the error is readable in the small picture')
            shot('6-error'); J("HB.m.lists.q.blur();HBMock.safe({top:0,bottom:0,left:0,right:0,keyboard:0});HB.m.video.start()")
            J("HB.m.go('playlists')"); p.wait_for_timeout(300); ok(rect()['w'] == 98, n + 'mini player in settings')
            ok(not errs, n + 'no script errors %s' % errs[:2]); p.context.close()
finally: srv.terminate()
print('ALL OK' if not bad else 'FAILED %d' % len(bad)); sys.exit(bool(bad))
