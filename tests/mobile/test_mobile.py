"""Touch interface against the mock of the Android app. python3 tests/mobile/test_mobile.py"""
from playwright.sync_api import sync_playwright
from common import *
fails = []
def ok(c, m): print(('ok   ' if c else 'FAIL ') + m); None if c else fails.append(m)
BIG = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="b%d" group-title="Группа %d",Канал %d%s\nhttp://mock/%d.m3u8\n' % (i, i % 300, i, ' <b>x</b>' if i % 50 == 0 else '', i) for i in range(1, 20001))
srv = serve(); errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        p = open_page(b, 360, 740, errs, query='?safe=1'); J = p.evaluate
        rect = lambda: J("(({x,y,w,h})=>({x,y,w,h}))(HBMock.rect)"); st = lambda: J("HB.m.video.state"); num = lambda: J("HB.m.video.ch.num"); full = lambda: J("HB.m.full.on")
        named = lambda n: J("n=>HBMock.calls.filter(c=>c[0]===n).map(c=>c[1])", n)
        hole = lambda: J("()=>{const r=HBMock.rect;return document.elementsFromPoint(r.x+r.w/2,r.y+r.h/2).filter(e=>{const s=getComputedStyle(e);let o=1;for(let q=e;q;q=q.parentElement)o*=+getComputedStyle(q).opacity;return o>.05&&s.visibility!='hidden'&&!/, 0\\)|transparent/.test(s.backgroundColor)}).map(e=>e.className)}")
        ok(st() == 'idle' and not named('play'), 'nothing plays before a tap')
        p.locator('.pcard.mid').tap(); p.wait_for_timeout(700); r = rect(); f = J("(b=>({x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}))(document.querySelector('.win').getBoundingClientRect())")
        ok(st() == 'playing' and r == f and r['y'] >= 44, 'preview plays inside the window, below the notch %s' % r); ok(hole() == [], 'page is transparent over the video %s' % hole())
        n0 = num(); x = r['x'] + r['w'] / 2; y = r['y'] + r['h'] / 2; c0 = len(named('setRect'))
        drag(p, x + 60, y, x - 100, y); ok(len(named('setRect')) == c0, 'the video is not moved while swiping'); p.wait_for_timeout(1100); ok(num() == n0 + 1 and st() == 'playing', 'swipe left = next channel')
        drag(p, x - 60, y, x + 100, y); p.wait_for_timeout(1100); ok(num() == n0, 'swipe right = previous')
        drag(p, x, y, x - 30, y, ms=60); p.wait_for_timeout(400); ok(num() == n0 and not J("HB.m.video.moving"), 'a short swipe springs back'); ok(not full(), 'a swipe is not a tap')
        k = len(named('play')); [J("HB.m.video.step(1,true)") for _ in range(5)]; p.wait_for_timeout(900); ok(len(named('play')) == k + 1 and num() == n0 + 5, 'five quick flips open one stream')
        i0 = J("HB.m.lists.sc.scrollTop"); drag(p, 180, 560, 180, 250, ms=8); p.wait_for_timeout(900); ok(J("HB.m.lists.sc.scrollTop") > i0 + 150, 'list scrolls natively'); ok(rect() == r, 'the window stays while scrolling')
        row = p.locator('.list .row:visible', has_text='Деловой час'); J("HB.m.lists.sc.scrollTop=250"); p.wait_for_timeout(200); row.tap(); p.wait_for_timeout(600); ok(num() == 4 and not full(), 'tap starts the preview')
        row.tap(); p.wait_for_timeout(400); ok(full() and named('orientation')[-1] == 'landscape' and named('immersive')[-1] is True, 'second tap = full screen'); ok(rect() == {'x': 0, 'y': 0, 'w': 360, 'h': 740}, 'picture fills the screen')
        J("HB.m.full.hide()"); p.wait_for_timeout(250); ok(hole() == [], 'full screen is clear %s' % hole()); n = num(); drag(p, 180, 500, 180, 300); p.wait_for_timeout(700); ok(num() == n + 1, 'swipe up = next channel'); drag(p, 180, 300, 180, 500); p.wait_for_timeout(700); ok(num() == n, 'swipe down = previous')
        J("HBMock.back()"); p.wait_for_timeout(200); ok(not full() and named('orientation')[-1] == 'auto', 'Back leaves full screen'); ok(rect() == r, 'picture returns to the window')
        fav = J("HB.store.favorites().length"); p.locator('.list .row:visible .heart').nth(2).tap(); ok(J("HB.store.favorites().length") != fav and num() == n, 'heart does not switch the channel')
        bb = p.locator('.list .row:visible').nth(3).bounding_box(); drag(p, 120, bb['y'] + 30, 120, bb['y'] + 30, steps=1, hold=650); p.wait_for_timeout(350); ok(p.locator('.sheet').count() == 1 and num() == n, 'long press opens the menu only'); J("HBMock.back()"); p.wait_for_timeout(350); ok(p.locator('.sheet').count() == 0, 'Back closes the sheet')
        p.locator('.nv').nth(1).tap(); J("HB.store.favorites().slice().forEach(i=>HB.store.toggleFavorite(i));[3,9,14,20].forEach(n=>HB.store.toggleFavorite(HB.ui.data.byNum(n).id));HB.store.toggleFavorite('ghost')"); J("HB.m.lists.setEdit(true);HB.m.lists.sc.scrollTop=0"); p.wait_for_timeout(150)
        J("HB.m.lists.sc.scrollTop=300"); p.wait_for_timeout(200); g = p.locator('.list .row:visible .grip'); a = g.nth(0).bounding_box(); z = g.nth(2).bounding_box(); drag(p, a['x'] + 24, a['y'] + 24, z['x'] + 24, z['y'] + 26, steps=14, ms=16); p.wait_for_timeout(200)
        ok(J("HB.ui.data.list('*fav').map(c=>c.num)") == [9, 14, 3, 20] and J("HB.store.favorites().includes('ghost')"), 'favourites are dragged into a new order %s' % J("HB.ui.data.list('*fav').map(c=>c.num)")); J("HBMock.back()"); p.wait_for_timeout(80); ok(not J("HB.m.lists.edit"), 'Back ends rearranging')
        p.locator('.nv').nth(2).tap(); p.wait_for_timeout(400); m = rect(); ok(m['w'] == 98 and m['y'] > 400, 'mini player in search %s' % m); ok(hole() == [], 'mini player is transparent %s' % hole()); p.fill('.s-in', 'fhtyf'); p.wait_for_timeout(100); ok('Арена 1' in J("HB.m.lists.res.items.map(c=>c.name)"), 'search understands the wrong layout'); p.locator('.search .row:visible').first.tap(); p.wait_for_timeout(500); ok(J("HB.m.video.ch.name").startswith('Арена'), 'result plays')
        J("HBMock.back()"); p.wait_for_timeout(100); ok(J("HB.m.tab") == 'channels', 'Back returns to channels'); J("HBMock.back()"); p.wait_for_timeout(100); ok(len(named('exit')) == 1, 'Back on channels closes the app')
        J("HBMock.share('Смотри https://tv.example.com/list.m3u?x=1')"); p.wait_for_timeout(200); ok(J("HB.m.add.url.value").startswith('Смотри') and 'tv.example.com' in p.locator('.pan .hint').first.text_content(), 'shared link opens the form'); ok('add' in hole(), 'the form covers the picture')
        J("HBMock.back()"); p.wait_for_timeout(100); J("HBMock.shareFile('#EXTM3U\\n#EXTINF:-1,Один\\nhttp://mock/1.m3u8','Дача.m3u')"); p.wait_for_timeout(300); ok(p.locator('.drop-t').text_content() == 'Дача.m3u', 'shared file is ready to add'); p.locator('.add .cta').tap(); p.wait_for_timeout(900); ok(J("HB.ui.data.playlist.name") == 'Дача' and J("HB.m.tab") == 'channels', 'file becomes a playlist')
        J("HB.m.add.show()"); p.locator('.paste').tap(); ok(J("HB.m.add.url.value") == 'http://example.com/playlist.m3u', 'paste button reads the clipboard'); J("HB.m.add.take('Сервер: http://tv.example.com:8080\\nЛогин: ivan\\nПароль: X-1y')"); ok(J("HB.m.add.tab") == 'login' and J("HB.m.add.usr.value") == 'ivan', 'message with a login fills the login tab'); J("HB.m.add.choose('link');HB.m.add.url.value='%s/sample/30.m3u'" % BASE); p.locator('.add .cta').tap(); p.wait_for_timeout(900); ok(J("HB.ui.data.channels.length") == 30, 'link is downloaded through the app')
        J("HB.m.add.show();HB.m.add.url.value='http://127.0.0.1:1/x.m3u'"); p.locator('.add .cta').tap(); p.wait_for_timeout(700); ok(p.locator('.sheet').count() == 1 and J("HB.m.addOpen()"), 'error keeps the form'); J("HB.m.closeAll();HB.m.add.hide()")
        J("HB.m.video.start()"); p.wait_for_timeout(500); J("HBMock.pip(true)"); p.set_viewport_size({'width': 240, 'height': 135}); p.wait_for_timeout(150); J("HBMock.pip(false)"); p.set_viewport_size({'width': 360, 'height': 740}); p.wait_for_timeout(300); ok(rect() == r and not full(), 'layout survives the small window')
        k = num(); J("HBMock.key('chup')"); p.wait_for_timeout(100); ok(num() == k + 1 or num() == 1, 'media key next')
        p.wait_for_timeout(700); p.set_viewport_size({'width': 740, 'height': 360}); p.wait_for_timeout(300); ok(full(), 'turning the phone opens full screen'); J("HB.m.full.set(false)"); p.wait_for_timeout(100); ok(not full() and J("HB.m.split"), 'and it can be left while lying'); p.set_viewport_size({'width': 360, 'height': 740}); p.wait_for_timeout(200); ok(not full() and rect() == r, 'turning back')
        J("HB.m.add.show();HB.m.add.url.focus();HBMock.safe({top:44,bottom:0,left:0,right:0,keyboard:300})"); p.wait_for_timeout(150); bb = p.locator('.add .cta').bounding_box(); ok(bb['y'] + bb['height'] <= 440, 'the add button stays above the keyboard'); J("HBMock.safe({top:44,bottom:34,left:0,right:0,keyboard:0});HB.m.add.hide()")
        J("HB.store.playlists().reduce((q,x)=>q.then(()=>HB.store.remove(x.id)),Promise.resolve())"); p.context.close()

        # 20 000 channels
        p = open_page(b, 412, 915, errs); J = p.evaluate
        J("t=>HB.m.addPlaylist({name:'Большой',source:{type:'text'},text:t})", BIG); p.wait_for_timeout(400); ok(J("HB.m.lists.list.items.length") == 20000 and J("document.querySelectorAll('.list .row').length") <= 60, '20 000 channels, %d rows, %d chips' % (J("document.querySelectorAll('.list .row').length"), J("document.querySelectorAll('.chip').length")))
        m = J("""async()=>{const s=HB.m.lists.sc,d=[];let last=performance.now(),blank=0;for(let i=0;i<150;i++){s.scrollTop+=i<75?140:2600;await new Promise(r=>requestAnimationFrame(r));const n=performance.now();d.push(n-last);last=n;await new Promise(r=>setTimeout(r,0));const v=HB.m.lists.list,t=Math.ceil((s.scrollTop-v.offset())/HB.m.rowH);if(!v.rows.some(r=>r.i===t+3))blank++}d.sort((a,b)=>a-b);return {med:d[75],p95:d[142],blank}}"""); print('scroll frame ms', m); ok(m['blank'] == 0 and m['med'] < 20, 'rows keep up with scrolling')
        draw = J("()=>{const v=HB.m.lists.list,a=[];for(let i=0;i<60;i++){v.sc.scrollTop+=9000;const t=performance.now();v.draw();a.push(performance.now()-t)}a.sort((x,y)=>x-y);return [a[30],a[57]]}"); print('full redraw ms', draw)
        J("HB.m.lists.sc.scrollTop=4000"); p.wait_for_timeout(200); tb = p.locator('.list .thumb').bounding_box(); drag(p, tb['x'] + 30, tb['y'] + 28, tb['x'] + 30, tb['y'] + 250, steps=12); p.wait_for_timeout(200); ok(J("HB.m.lists.sc.scrollTop") > 300000, 'the thumb crosses the list')
        ok(J("document.querySelector('.r-n b')===null"), 'names are escaped'); p.context.close()

        # sizes, languages, big font: nothing sticks out, targets are large enough
        for w, h, font, lang in ((360, 740, 1.3, 'ru'), (360, 740, 1, 'en'), (412, 915, 1, 'ru'), (915, 412, 1, 'ru'), (915, 412, 1.3, 'ru'), (1280, 800, 1, 'en'), (800, 1280, 1.3, 'ru')):
            p = open_page(b, w, h, errs, font=font, lang=lang); J = p.evaluate; bad = []
            chk = """()=>{const o=[];document.querySelectorAll('button').forEach(e=>{const b=e.getBoundingClientRect(),s=getComputedStyle(e);if(!b.width||s.visibility=='hidden'||e.closest('.chips,.f-strip,[aria-hidden=true]'))return;const n=(e.className+' '+e.textContent).trim().slice(0,40);if(b.width<44||b.height<(e.matches('.nbb')?44:47.5))o.push(n+' '+Math.round(b.width)+'x'+Math.round(b.height));if(b.left<-1||b.right>innerWidth+1)o.push('out '+n);if(!e.getAttribute('aria-label')&&!e.textContent.trim())o.push('no label '+n)});document.querySelectorAll('.nv-l,.tab .lbl,.cta .lbl').forEach(e=>{const b=e.getBoundingClientRect();if(b.width&&(b.left<0||b.right>innerWidth||e.scrollWidth>e.parentNode.clientWidth+1))o.push('text '+e.textContent)});if(document.documentElement.scrollWidth>innerWidth)o.push('page scrolls');return o}"""
            for act in ("1", "HB.m.go('fav')", "HB.m.go('search')", "HB.m.go('playlists')", "HB.m.add.show()", "HB.m.add.choose('login')", "HB.m.add.hide();HB.m.go('channels');HB.m.video.full(true)"): J(act); p.wait_for_timeout(120); bad += J(chk)
            ok(not bad, '%dx%d font %s %s %s' % (w, h, font, lang, sorted(set(bad))[:6])); p.context.close()
        ok(not errs, 'no script errors %s' % errs[:4]); b.close()
finally: srv.terminate()
print('FAILED: %d' % len(fails) if fails else 'ALL OK'); raise SystemExit(bool(fails))
