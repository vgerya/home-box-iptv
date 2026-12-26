"""Shared by the mobile tests: dev server (mock of the Android app) plus the demo channels."""
import pathlib, subprocess, time, urllib.request
ROOT = pathlib.Path(__file__).resolve().parents[2]
PORT = 9217
BASE = 'http://127.0.0.1:%d' % PORT
DEMO = (ROOT/'demo/demo-data.js').read_text()
def serve():
    p = subprocess.Popen(['node', str(ROOT/'android/web/dev/serve.js'), str(PORT)], stdout=subprocess.DEVNULL)
    for _ in range(60):
        try: urllib.request.urlopen(BASE + '/mobile.html').read(); return p
        except OSError: time.sleep(.1)
    raise SystemExit('dev server did not start')
def open_page(browser, w, h, errs, demo=True, font=1, lang=None, query='', scale=1, wait=True):
    c = browser.new_context(viewport={'width': w, 'height': h}, has_touch=True, is_mobile=True, device_scale_factor=scale, locale='ru-RU')
    c.add_init_script('window.HB_FONT=%s;%s' % (font, "window.HB_LANG='%s';" % lang if lang else ''))
    p = c.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); p.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Failed to load' not in m.text else None)
    if demo:
        def route(r):
            res = r.fetch(); r.fulfill(response=res, body=res.text().replace('<script src="js/ui/base.js">', '<script>' + DEMO + '</script>\n<script src="js/ui/base.js">'))
        p.route('**/mobile.html*', route)
    p.goto(BASE + '/mobile.html' + (query or '?') + '&font=%s' % font)
    if wait: p.wait_for_function("document.body.classList.contains('ready')", timeout=15000); p.wait_for_timeout(500)
    return p
def drag(p, x0, y0, x1, y1, steps=8, ms=12, hold=0):
    """a real touch through the DevTools protocol"""
    s = p.context.new_cdp_session(p); pt = lambda x, y: [{'x': x, 'y': y}]
    s.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(x0, y0)}); p.wait_for_timeout(hold or 1)
    for i in range(1, steps + 1): s.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)}); p.wait_for_timeout(ms)
    s.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
