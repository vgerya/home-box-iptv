"""link.js against a fake `tizen`: launch order, fallback to launch(), null after about 8 s, late start of the service."""
import os, subprocess, time
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PORT = 8977
with sync_playwright() as pw:
    page = pw.chromium.launch().new_page()
    page.evaluate("""port => { window.HB_LINK_PORT = port; window.calls = []; window.cmds = [];
      window.webapis = { network: { getIp: () => '127.0.0.1' } };
      window.tizen = { ApplicationControl: function (op) { this.op = op; }, application: {
        getCurrentApplication: () => ({ appInfo: { packageId: 'HmBoxIPTV1' } }),
        launchAppControl: (c, id, ok, fail) => { calls.push(['control', c.op, id]); fail(new Error('x')); },
        launch: (id) => { calls.push(['launch', id]); } } }; }""", PORT)
    page.add_script_tag(path=ROOT + '/app/js/core/link.js')
    t = time.time()
    assert page.evaluate('HB.link.start(c => cmds.push(c))') is None
    waited = time.time() - t
    assert 7.5 < waited < 11, waited
    calls = page.evaluate('calls')
    assert calls[:2] == [['control', 'http://tizen.org/appcontrol/operation/service', 'HmBoxIPTV1.Service'], ['launch', 'HmBoxIPTV1.Service']], calls
    service = subprocess.Popen(['node', ROOT + '/app/service/service.js'], env=dict(os.environ, HB_PORT=str(PORT), HB_KEY='123456'), stdout=subprocess.DEVNULL)
    try:
        page.wait_for_function("cmds.some(c => c.type === 'link' && c.info.key === '123456') && HB.link.available", timeout=25000)
        print('ok, null after %.1f s, then connected' % waited)
    finally:
        service.kill()
