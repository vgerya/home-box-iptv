"""The TV page and the bridge in Chromium with the mock app. python3 tests/android/web_test.py"""
import json, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parents[2]
PORT = int(__import__("os").environ.get("HB_PORT", 9237))
srv = subprocess.Popen(['node', str(R / 'android/web/dev/serve.js'), str(PORT)], stdout=subprocess.PIPE); srv.stdout.readline()
fails = []
def ok(c, m): print(('ok   ' if c else 'FAIL ') + m); None if c else fails.append(m)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--no-proxy-server']); errs = []
        p = b.new_context(viewport={'width': 1920, 'height': 1080}, locale='ru-RU').new_page()
        p.on('pageerror', lambda e: errs.append(str(e)))
        base = 'http://127.0.0.1:%d' % PORT
        p.goto(base + '/index.html?mode=tv')
        p.wait_for_function("HB.ui.screens.add.info && HB.ui.screens.add.info.key==='482913'", timeout=5000)
        ok(True, 'QR address comes from the app')
        p.evaluate("u=>HBMock.phone({type:'add',name:'Проба',source:{type:'url',url:u}})", base + '/sample/3000.m3u')
        p.wait_for_function("HB.ui.current().id==='home'", timeout=8000)
        ok(p.evaluate("HB.ui.data.channels.length") == 3000, 'playlist from the phone is loaded through the app')
        p.wait_for_function("HB.player.getState()==='playing'", timeout=5000)
        ok(p.evaluate("getComputedStyle(HB.ui.video).backgroundColor") == 'rgba(0, 0, 0, 0)', 'page is transparent over the video')
        r = p.evaluate("HBMock.rect"); ok((r['x'], r['w'], r['vw']) == (1204, 656, 1920), 'preview rectangle')
        p.wait_for_function("HB.epg.status==='ready'", timeout=5000); ok(p.evaluate("!!HB.epg.now(HB.ui.data.channels[0])"), 'guide through the app')
        n = p.evaluate("HBMock.calls.filter(c=>c[0]==='play').length")
        p.evaluate("HBMock.key('ok')"); p.wait_for_timeout(800)
        ok(p.evaluate("HB.ui.win.full") and p.evaluate("HBMock.rect.w") == 1920, 'OK opens full screen')
        ok(p.evaluate("HBMock.calls.filter(c=>c[0]==='play').length") == n, 'without restarting the stream')
        p.evaluate("HBMock.key('chup')"); p.wait_for_timeout(700)
        ok(p.evaluate("HB.player.channel.num") != 1, 'channel key zaps')
        p.evaluate("HBMock.back()"); p.wait_for_timeout(300); p.evaluate("HB.ui.win.full&&HBMock.back()"); p.wait_for_timeout(500); ok(not p.evaluate("HB.ui.win.full"), 'Back leaves full screen')
        fav = p.evaluate("HB.store.favorites().length")
        p.evaluate("()=>{const k=(d,r)=>HB.native._emit('key',JSON.stringify({name:'ok',down:d,repeat:r}));k(true,false);let i=0;const t=setInterval(()=>{if(++i<12)k(true,true);else{clearInterval(t);k(false,false)}},60)}")
        p.wait_for_timeout(1200)
        ok(p.evaluate("HB.store.favorites().length") == fav + 1 and not p.evaluate("HB.ui.win.full"), 'long OK adds a favourite')
        # stale and out-of-order events
        s = p.evaluate("""()=>{const l=[];const off=HB.player.on('state',(s,i)=>l.push(s+(i.code||'')));const c=HB.ui.data.channels;
          HB.player.play(c[5]);const g=JSON.parse(HBMock.calls.filter(x=>x[0]==='play').pop()[1]).gen;HB.player.play(c[6]);
          HB.native._emit('player',JSON.stringify({gen:g,state:'error',code:'NET'}));HB.native._emit('player',JSON.stringify({gen:g+1,state:'ended'}));off();return l}""")
        ok(s == ['loading', 'loading', 'idle'], 'events of a left channel are ignored %s' % s)
        c = p.evaluate("""async()=>{const s={cancelled:false};const p=HB.store.addPlaylist({source:{type:'url',url:location.origin+'/sample/100.m3u'},signal:s});s.cancelled=true;try{await p}catch(e){return e.code}}""")
        ok(c == 'CANCELLED', 'cancel')
        c = p.evaluate("async()=>{try{await HB.store.addPlaylist({source:{type:'url',url:location.origin+'/nothing.m3u'}})}catch(e){return e.code}}"); ok(c == 'HTTP_404', 'error code from the app ' + str(c))
        k = p.evaluate("""()=>new Promise(r=>{HBMock.shareFile('#EXTM3U','a.m3u');setTimeout(()=>{const off=HB.native.on("shared",d=>{off();HB.native.readText(d.token).then(r)})},100)})"""); ok(k == '#EXTM3U', 'a shared file waits for its listener')
        n = p.evaluate("()=>{HB.player.play(HB.ui.data.channels[0])}"); p.evaluate("HBMock.noAudio()"); p.wait_for_timeout(200)
        ok('звук' in p.evaluate("HB.ui.toastEl.textContent"), 'toast about sound that cannot be played')
        c = p.evaluate("async()=>{HB.native._emit('shared',JSON.stringify({token:'zz',name:'a',size:7e7}));try{await HB.native.readFile('zz')}catch(e){return e.code}}"); ok(c == 'TOO_BIG', 'too big a file')
        ok(p.evaluate("()=>{HB.native._emit('reader',{reader:true});return HB.native.info.reader}"), 'TalkBack is passed on')
        p.evaluate("HB.ui.go('settings',{},'all')"); p.wait_for_timeout(200)
        i = p.evaluate("HB.ui.screens.settings.op.items.findIndex(x=>x.v==='Для пульта')"); p.evaluate("i=>HB.ui.screens.settings.op.items[i].f()", i)
        ok(p.evaluate("HBMock.calls.some(c=>c[0]==='setMode'&&c[1]==='touch')"), 'way back to the touch page')
        ok(not errs, 'no script errors %s' % errs)
        b.close()
finally: srv.terminate()
print('ALL OK' if not fails else 'FAILED %d' % len(fails)); sys.exit(bool(fails))
