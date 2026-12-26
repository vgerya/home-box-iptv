"""Key navigation, 20 000 channels, real service. python3 tests/ui/test_ui.py"""
import http.server, json, os, pathlib, subprocess, threading, time, functools, urllib.request
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parents[2]
PORT = 9177
BIG = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="b%d" tvg-logo="http://127.0.0.1:%d/logo/%d.png" group-title="Группа %d",Канал %d%s\nhttp://127.0.0.1:%d/s/%d.mp4\n' % (i, PORT, i, i % 120, i, ' <b>x</b>' if i % 50 == 0 else '', PORT, i) for i in range(1, 20001))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == '/big.m3u':
            b = BIG.encode(); self.send_response(200); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b); return
        if self.path.startswith('/slow.m3u'):
            time.sleep(1.2); b = b'#EXTM3U\n#EXTINF:-1 group-title="S",Slow one\nhttp://127.0.0.1:1/1\n'
            try: self.send_response(200); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
            except OSError: pass
            return
        if self.path.startswith(('/logo/', '/s/')): 
            try: self.send_error(404)
            except OSError: pass
            return
        return super().do_GET()
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(H, directory=str(R))); threading.Thread(target=srv.serve_forever, daemon=True).start()
fails = []
def ok(c, m): print(('ok   ' if c else 'FAIL ') + m); None if c else fails.append(m)
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--allow-file-access-from-files'])
    def page(url, errs):
        c = b.new_context(viewport={'width': 1920, 'height': 1080}, locale='ru-RU'); c.add_init_script('window.HB_LINK_PORT=8975'); p = c.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); p.goto(url); return p
    errs = []
    s = (R/'demo/demo.html').read_text().replace('<link rel="stylesheet" href="demo.css">', '').replace('class="demo"', 'class="tv"').replace('<script src="demo-remote.js"></script>', '')
    t = R/'demo/_t.html'; t.write_text(s)
    p = page('http://127.0.0.1:%d/demo/_t.html' % PORT, errs); t2 = t
    p.wait_for_function("HB.ui.current&&HB.ui.current()&&HB.ui.current().id=='home'"); p.wait_for_timeout(500); t2.unlink()
    J, K = p.evaluate, p.keyboard
    H = "HB.ui.screens.home"; F = "HB.ui.screens.full"; cur = lambda: J("HB.ui.current().id")
    def press(k, n=1):
        for _ in range(n): K.press(k); p.wait_for_timeout(25)
    press('ArrowDown', 5); ok(J(H+".list.index") == 5, 'down moves focus')
    n0 = J("HB.store.favorites().length"); K.down('Enter'); p.wait_for_timeout(300)
    for _ in range(6): K.down('Enter'); p.wait_for_timeout(60)
    K.up('Enter'); ok(J("HB.store.favorites().length") == n0+1 and cur() == 'home', 'hold OK toggles favourite and does not open')
    press('F3'); ok(J("HB.store.favorites().length") == n0, 'yellow toggles favourite')
    press('ArrowLeft'); press('ArrowDown'); ok(J(H+".group") == 'g:Новости', 'group follows focus')
    press('ArrowRight'); press('ArrowDown', 3); press('ArrowLeft'); press('ArrowDown'); press('ArrowRight'); press('ArrowDown', 2); press('ArrowLeft'); press('ArrowUp'); press('ArrowRight')
    ok(J(H+".list.index") == 3, 'position remembered per group')
    press('ArrowRight'); ok(J(H+".col") == 'side', 'right opens programmes'); press('ArrowDown', 2); press('Escape'); ok(J(H+".col") == 'list', 'back returns to list')
    press('Enter'); ok(cur() == 'full', 'OK opens full screen'); id0 = J("HB.ui.win.ch.id")
    press('ArrowRight', 2); ok(J("HB.ui.win.ch.id") == id0 and J(F+".mode") == 'strip', 'browsing the strip keeps the channel')
    ok(J("document.querySelectorAll('.card').length") == 7, 'strip has 7 nodes')
    p.wait_for_timeout(250); press('Enter'); ok(J("HB.ui.win.ch.id") != id0, 'OK in strip switches'); id1 = J("HB.ui.win.ch.id")
    press('Escape'); ok(cur() == 'full', 'back hides the sheet'); press('PageUp'); ok(J("HB.ui.win.ch.id") != id1, 'CH+ changes'); press('ArrowUp'); ok(J("HB.ui.win.ch.id") == id1 and cur() == 'full', 'CH+ then up returns')
    n1 = J("HB.ui.win.ch.num"); press('ArrowDown'); ok(J("HB.ui.win.ch.num") == n1 + 1, '13 down = next channel, as in the list'); press('PageDown'); ok(J("HB.ui.win.ch.num") == n1, '13 CH- = previous')
    press('Escape', 2); ok(cur() == 'home' and J(H+".list.item().id") == id1, 'home stands on the playing channel')
    p.wait_for_timeout(500); ok(J("JSON.stringify(HB.player.getRect())") == '{"x":1204,"y":128,"w":656,"h":369}', 'picture returns to the window')
    press('3'); press('2'); p.wait_for_timeout(1700); ok(J(H+".list.item().num") == 32, 'digits jump to the number')
    press('ArrowLeft'); press('Home'); J("HB.ui.screens.home.select('*fav')"); press('ArrowRight'); a = J("HB.store.favorites()"); press('F1'); press('ArrowDown'); press('Enter')
    z = J("HB.store.favorites()"); ok(cur() == 'home' and z[0] == a[1] and z[1] == a[0], 'favourites can be rearranged')
    while J("HB.store.favorites().length"): press('F3')
    ok(J(H+".col") == 'groups', 'last favourite removed: focus goes to groups, not lost')
    press('F4'); press('Enter'); press('Enter'); ok(J("HB.ui.screens.search.q") == 'аа', 'keyboard types'); press('F1'); J("for(const c of 'fhtyf')HB.ui.screens.search.press({ch:c})"); ok('Арена 1' in J("HB.ui.screens.search.items.map(c=>c.name)"), 'wrong layout or translit finds')
    press('ArrowRight', 6); ok(J("HB.ui.screens.search.col") == 'res', 'right reaches results'); press('Enter'); ok(cur() == 'full', 'result opens'); press('Escape', 2); ok(cur() == 'search', 'back to search'); press('Escape', 2); ok(cur() == 'home', 'back to home')
    J(H+".select('*all');"+H+".focus('list')"); press('Escape', 2); ok(J(H+".col") == 'nav' and not J("HB.ui.overlayOpen()"), 'back from groups opens the menu above'); press('Escape'); ok(J("HB.ui.overlayOpen()") and cur() == 'home', 'then asks before exit'); press('Escape'); ok(not J("HB.ui.overlayOpen()"), 'back closes the question')
    # ---- regressions from the UX judge and the functional tester
    vis = "getComputedStyle(HB.ui.shell).visibility+HB.ui.win.full"
    reset = lambda: (J("HB.ui.closeDialogs();HB.ui.go('home',{},'all')"), J(H+".select('*all');"+H+".focus('list')"), p.wait_for_timeout(60))
    def favs(*nums): J("n=>{HB.store.favorites().slice().forEach(i=>HB.store.toggleFavorite(i));n.forEach(x=>HB.store.toggleFavorite(HB.ui.data.byNum(x).id))}", list(nums))
    reset(); favs(3, 9, 14, 20); J(H+".select('*fav');"+H+".focus('list')")
    press('4'); press('F1'); press('5'); p.wait_for_timeout(1700)
    ok(J(H+".group") == '*fav' and J(H+".reorder") and J(H+".list.items.length") == 4, '1 digits do not leave the favourites while rearranging')
    J(H+".select('*all')"); ok(not J(H+".reorder") and not J("document.querySelector('.col-list').classList.contains('moving')"), '1 changing the group ends rearranging')
    J(H+".select('*fav');"+H+".focus('list')"); press('ArrowUp'); press('ArrowRight', 2); press('Enter'); ok(J(H+".reorder"), '6 rearranging starts from the menu above, no colour keys'); press('Escape')
    # D: a favourite of another playlist sits between two visible ones
    J("()=>{const f=HB.store.favorites();HB.store.toggleFavorite('ghost');for(let i=0;i<9&&HB.store.favorites().indexOf('ghost')>1;i++)HB.store.moveFavorite('ghost',-1)}")
    J(H+".select('*fav');"+H+".focus('list')"); held = J(H+".list.items[0].num"); J(H+".list.to(0)"); press('F1'); press('ArrowDown')
    ok(J(H+".list.items.map(c=>c.num)") == [9, 3, 14, 20] and J(H+".list.item().num") == held == 3, 'D one press moves past a hidden favourite and keeps the channel'); press('Enter'); J("HB.store.toggleFavorite('ghost')")
    for col in ('groups', 'nav'):
        reset(); J(H+".focus('groups')"); (J(H+".toNav()") if col == 'nav' else None); J("HB.ui.go('settings')"); p.wait_for_timeout(50); press('Escape'); p.wait_for_timeout(1000)
        ok(cur() == 'home' and J("HB.ui.win.state") == 'playing', '2 preview is alive after settings, focus on ' + col)
    reset(); n = J("HB.store.playlists().length"); act = J("HB.store.activeId"); slow = 'http://127.0.0.1:%d/slow.m3u' % PORT
    J("u=>{HB.ui.addPlaylist({name:'Slow',source:{type:'url',url:u}}).catch(()=>{})}", slow); p.wait_for_timeout(250)
    ok(J("HB.ui.busy") and 'отменить' in J("HB.ui.busyHint.textContent"), '3 loading says how to cancel'); p.screenshot(path='/tmp/shots/ux-busy.png'); press('Escape')
    ok(not J("HB.ui.busy") and not J("HB.ui.overlayOpen()"), '3 back closes the busy screen without an error'); p.wait_for_timeout(1900)
    ok(J("HB.store.playlists().length") == n and J("HB.store.activeId") == act and cur() == 'home', '3 the late result is neither saved nor opened')
    reset(); J("()=>{const h=%s;h.focus('groups');h.select('g:Новости');h.list.to(4);h.memo['g:Новости']=h.list.item().id}" % H); keep = J(H+".list.item().id")
    J("()=>{for(let i=0;i<4;i++)HB.ui.down('down',true)}"); p.wait_for_timeout(200); J("()=>{for(let i=0;i<4;i++)HB.ui.down('up',true)}"); p.wait_for_timeout(200); J("HB.ui.up('up')")
    ok(J(H+".group") == 'g:Новости' and J(H+".list.item().id") == keep, '4 channel of a group survives fast scrolling')
    press('ArrowDown'); p.wait_for_timeout(100); ok(J("HB.ui.side.ch.id") == J(H+".list.item().id") and J("HB.ui.win.tag.textContent").startswith('Сейчас играет'), '11 description follows the group, picture is labelled'); p.wait_for_timeout(300); p.screenshot(path='/tmp/shots/ux-groups.png')
    for col in ('groups', 'list', 'side'):
        reset(); J(H+".focus('%s')" % col); J(H+".toNav()"); press('ArrowDown'); ok(J(H+".col") == col, '5 down from the menu returns to ' + col)
    reset(); J("HB.ui.askUrl()"); p.wait_for_timeout(50); press('F2'); ok('example.com' in J("document.querySelector('.field-err').textContent"), '10 bare http:// asks for the full address')
    J("()=>{for(const c of 'tv.example')HB.ui.screens.input.press({ch:c})}"); press('Escape'); J("HB.ui.askUrl()"); ok(J("HB.ui.screens.input.v") == 'http://tv.example', '9 typed address is kept'); press('Escape')
    J("HB.ui.go('settings')"); press('Enter'); ok('Обновить' not in J("document.querySelector('.dlg-list').textContent"), '12 a file playlist offers no refresh'); press('Escape')
    for to in ("HB.ui.press('green')", "HB.ui.go('add')", "HB.ui.askUrl('x')"):
        reset(); press('Enter'); ok(cur() == 'full', 'A full'); J(to); p.wait_for_timeout(250); ok(J(vis) == 'visiblefalse', 'A screen visible after full screen: ' + cur())
    reset(); press('Enter'); press('Escape'); press('ArrowDown'); p.wait_for_timeout(1300); want = J("HB.ui.win.ch.id")
    ok(J("HB.store.get('lastChannel:'+HB.ui.data.playlist.id)") == want, 'B zapped channel saved within a second')
    press('ArrowDown'); J("window.dispatchEvent(new Event('pagehide'))"); ok(J("HB.store.get('lastChannel:'+HB.ui.data.playlist.id)") == J("HB.ui.win.ch.id") != want, 'B and at once when the app goes away')
    reset(); press('ArrowDown', 3); p.wait_for_timeout(1300); ok(J("HB.store.get('lastChannel:'+HB.ui.data.playlist.id)") == J(H+".list.item().id"), 'B saved from the list too')
    press('Enter'); ch = J("HB.ui.win.ch.id"); J("u=>{HB.ui.command({type:'add',id:77,name:'С телефона',source:{type:'url',url:u}})}", slow); p.wait_for_timeout(300)
    ok(cur() == 'full' and not J("HB.ui.busy"), 'C phone playlist loads without covering the picture'); p.wait_for_timeout(1900)
    ok(cur() == 'full' and J("HB.ui.win.ch.id") == ch and J("HB.ui.pending&&HB.ui.pending.name") == 'С телефона', 'C full screen goes on when it is ready'); p.screenshot(path='/tmp/shots/ux-pending.png')
    press('Escape', 2); ok(cur() == 'home' and J("HB.ui.overlayOpen()"), 'C offered on the way home'); p.wait_for_timeout(250); p.screenshot(path='/tmp/shots/ux-offer.png'); press('Enter'); p.wait_for_timeout(500); ok(J("HB.ui.data.playlist.name") == 'С телефона', 'C opens on request')
    J("id=>HB.ui.openPlaylist(id)", act); p.wait_for_timeout(300)
    J("()=>{window.said=[];HB.link.report=s=>{said.push(s.code||s.status);return Promise.resolve()};HB.ui.go('add')}"); J("u=>{HB.ui.command({type:'add',id:78,name:'Z',source:{type:'url',url:u+'?2'}})}", slow); p.wait_for_timeout(150); press('Escape'); p.wait_for_timeout(50); ok('CANCELLED' in J("said"), 'phone is told about a cancelled load')
    J("()=>{HB.ui.go('home',{},'all');HB.ui.data.byNum(1).name='Очень длинное название канала о природе и путешествиях по северным морям HD';HB.ui.screens.home.select('*all');HB.ui.screens.home.list.to(0);HB.ui.screens.home.focus('list')}"); p.wait_for_timeout(900); p.screenshot(path='/tmp/shots/ux-long.png')
    J("HB.epg.next=()=>[]"); press('Enter'); p.wait_for_timeout(700); p.screenshot(path='/tmp/shots/ux-long-full.png')
    J("()=>{HB.ui.win.state='error';HB.ui.win.info={code:'STALL'};HB.ui.win.paint();HB.ui.screens.full.show('info')}"); ok('Повторить' in J("document.querySelector('.sheet-foot').textContent"), '7 error footer says try again'); p.wait_for_timeout(300); p.screenshot(path='/tmp/shots/ux-error.png'); press('Escape', 2)
    favs(3, 9, 14); J(H+".select('*fav');"+H+".focus('list')"); J(H+".startReorder()"); p.wait_for_timeout(300); p.screenshot(path='/tmp/shots/ux-reorder.png'); press('Escape'); press('F4'); J("for(const c of 'аре')HB.ui.screens.search.press({ch:c})"); p.wait_for_timeout(300); p.screenshot(path='/tmp/shots/ux-search.png'); reset()
    import random; random.seed(4); keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'PageUp', 'PageDown', 'F1', 'F2', 'F3', 'F4', 'i', '7']
    for _ in range(500): K.press(random.choice(keys))
    p.wait_for_timeout(400)
    foc = J("[].filter.call(document.querySelectorAll('.on'),e=>e.offsetParent&&getComputedStyle(e).visibility!='hidden').length"); ok(foc > 0 or cur() == 'full', '500 random keys: focus is still somewhere (%s)' % cur()); ok(not errs, 'no script errors %s' % errs[:3])
    p.context.close()

    # real app + real service + 20 000 channels
    sv = subprocess.Popen(['node', str(R/'app/service/service.js')], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=dict(os.environ, HB_PORT='8975')); time.sleep(1.2); errs = []
    try:
        p = page('http://127.0.0.1:%d/app/index.html' % PORT, errs); J, K = p.evaluate, p.keyboard
        p.wait_for_function("HB.ui.screens.add.info", timeout=12000); info = J("HB.ui.screens.add.info"); p.wait_for_timeout(300); p.screenshot(path='/tmp/shots/real-add.png')
        req = urllib.request.Request('http://127.0.0.1:%d/api/add' % info['port'], json.dumps({'key': info['key'], 'k': info['key'], 'name': 'Большой', 'url': 'http://127.0.0.1:%d/big.m3u' % PORT}).encode(), {'Content-Type': 'application/json', 'X-Key': info['key']})
        try: print('phone add:', urllib.request.urlopen(req).read()[:200])
        except Exception as e: print('phone add failed', e, getattr(e, 'read', lambda: b'')()[:200]); J("HB.ui.addPlaylist({name:'Большой',source:{type:'url',url:'http://127.0.0.1:%d/big.m3u'}}).catch(()=>{})" % PORT)
        t0 = time.time(); p.wait_for_function("HB.ui.current().id=='home'", timeout=60000); print('20k from command to home: %.1fs' % (time.time()-t0))
        ok(J("HB.ui.data.channels.length") == 20000, '20 000 channels loaded'); ok(J("document.querySelectorAll('.crow').length") <= 20, 'row nodes bounded: %d' % J("document.querySelectorAll('.home .crow').length"))
        ok(J("document.querySelector('.r-name b')===null"), 'names are escaped')
        m = J("""async()=>{const a=[],b=[];for(let i=0;i<300;i++){const t=performance.now();document.dispatchEvent(Object.assign(new KeyboardEvent('keydown',{key:'ArrowDown',keyCode:40,repeat:i>0,bubbles:true})));a.push(performance.now()-t);const f=performance.now();await new Promise(r=>requestAnimationFrame(r));b.push(performance.now()-f)}
          a.sort((x,y)=>x-y);b.sort((x,y)=>x-y);return {med:a[150],p99:a[297],max:a[299],frame:b[150],frame99:b[297],idx:HB.ui.screens.home.list.index}}""")
        print('key->focus ms', {k: round(v, 2) for k, v in m.items()}); ok(m['idx'] == 300 and m['p99'] < 8, 'holding down: p99 under 8 ms')
        ts = J("""()=>{const o=[];for(const q of ['к','ка','канал','канал 19','rfyfk','zzz']){const t=performance.now();HB.ui.screens.home;HB.search.query(q,300);o.push(+(performance.now()-t).toFixed(1))}const t=performance.now();HB.ui.setSort('name');HB.ui.data.list('*all');o.push('sort '+(performance.now()-t).toFixed(0));HB.ui.setSort('num');return o}"""); print('search ms', ts)
        p.keyboard.press('F4'); p.wait_for_timeout(50); J("HB.ui.screens.search.press({ch:'к'})"); d = J("()=>{const t=performance.now();HB.ui.screens.search.press({ch:'а'});return performance.now()-t}"); ok(d < 100, 'search keystroke with render %.0f ms' % d)
        p.reload(); t0 = time.time(); p.wait_for_function("window.HB&&HB.ui&&HB.ui.current&&HB.ui.current()&&HB.ui.current().id=='home'", timeout=20000); print('warm start %.2fs' % (time.time()-t0)); ok(J(  "HB.ui.screens.home.list.index") == 300, 'last channel restored after restart'); p.wait_for_timeout(300); p.screenshot(path='/tmp/shots/real-20k.png')
        ok(not errs, 'no script errors %s' % errs[:3])
    finally: sv.terminate()
    b.close()
print('FAILED: %d' % len(fails) if fails else 'ALL OK'); raise SystemExit(bool(fails))
