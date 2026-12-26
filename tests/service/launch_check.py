"""link.js against a fake `tizen`: launch order, fallback to launch(), null after about 8 s, late start of the service."""
import functools, http.client, http.server, os, subprocess, tempfile, threading, time
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PORT = 8977
quiet = type('H', (http.server.SimpleHTTPRequestHandler,), {'log_message': lambda *a: None})
site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(quiet, directory=tempfile.mkdtemp()))
threading.Thread(target=site.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    page = pw.chromium.launch().new_page()
    page.goto('http://localhost:%d/' % site.server_port)
    FAKE = """port => { window.HB_LINK_PORT = port; window.calls = []; window.cmds = [];
      window.webapis = { network: { getIp: () => '127.0.0.1' } };
      window.tizen = { ApplicationControlData: function (k, v) { this.key = k; this.value = v; }, ApplicationControl: function (op, u, m, c, d) { this.op = op; this.data = d; }, application: {
        getCurrentApplication: () => ({ appInfo: { packageId: 'HmBoxIPTV1' } }),
        launchAppControl: (c, id, ok, fail) => { calls.push(['control', c.op, id, !!c.data]); fail(new Error('x')); },
        launch: (id) => { calls.push(['launch', id]); } } }; }"""
    page.evaluate(FAKE, PORT)
    page.add_script_tag(path=ROOT + '/app/js/core/link.js')
    t = time.time()
    assert page.evaluate('HB.link.start(c => cmds.push(c))') is None
    waited = time.time() - t
    assert 7.5 < waited < 11, waited
    calls = page.evaluate('calls')
    assert calls[:3] == [['control', 'http://tizen.org/appcontrol/operation/service', 'HmBoxIPTV1.Service', d] for d in (True, False)] + [['launch', 'HmBoxIPTV1.Service']], calls
    service = subprocess.Popen(['node', ROOT + '/app/service/service.js'], env=dict(os.environ, HB_PORT=str(PORT), HB_KEY='123456'), stdout=subprocess.DEVNULL)
    try:
        page.wait_for_function("cmds.some(c => c.type === 'link' && c.info.key === '123456') && HB.link.available", timeout=25000)
        # 100 wrong codes from many addresses: the QR code on the TV must follow the new one
        for i in range(100):
            c = http.client.HTTPConnection('127.0.0.1', PORT, source_address=('127.0.1.%d' % (i + 1), 0))
            c.request('GET', '/api/state', headers={'X-Key': '000000'}); c.getresponse().read(); c.close()
        page.wait_for_function("cmds.some(c => c.type === 'link' && c.info.key !== '123456') && HB.link.info.key !== '123456' && HB.link.info.url.endsWith(HB.link.info.key)", timeout=5000)
        service.kill(); service.wait()
        # the service is still running and guarded by the secret of the previous start of the app: no launch needed
        token = page.evaluate("localStorage.getItem('homebox.token')")
        host = '''global.tizen = {application: {getCurrentApplication: () => ({getRequestedAppControl: () => ({appControl: {data: [{key: 'homebox.token', value: [process.argv[1]]}]}})})}};
          const s = require(process.argv[2]); s.onStart(); s.onRequest();'''
        service = subprocess.Popen(['node', '-e', host, token, ROOT + '/app/service/service.js'], env=dict(os.environ, HB_PORT=str(PORT)))
        time.sleep(.5)
        for _ in range(2):
            page.reload()
            page.evaluate(FAKE, PORT)
            page.add_script_tag(path=ROOT + '/app/js/core/link.js')
            assert page.evaluate('HB.link.start(c => cmds.push(c))'), 'guarded service must accept the app'
            assert page.evaluate('calls') == []
        code = page.evaluate("p => fetch('http://127.0.0.1:' + p + '/tv/info').then(r => r.status)", PORT)
        assert code == 403, code
        print('ok, null after %.1f s, then connected' % waited)
    finally:
        service.kill()
