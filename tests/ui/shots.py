"""Screenshots of every screen. python3 tests/ui/shots.py [outdir] [name-filter]"""
import sys, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'); OUT.mkdir(exist_ok=True)
FILT = sys.argv[2] if len(sys.argv) > 2 else ''
# TV layout: demo data without the stage scaling and the remote
TV = "window.addEventListener('DOMContentLoaded',()=>{},true)"
def tv_html():
    s = (ROOT/'demo/demo.html').read_text()
    s = s.replace('<link rel="stylesheet" href="demo.css">', '').replace('<body class="demo">', '<body class="tv">').replace('<script src="demo-remote.js"></script>', '')
    p = ROOT/'demo/_tv.html'; p.write_text(s); return p
def main():
    p0 = tv_html()
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--allow-file-access-from-files'])
        errs = []
        def page():
            c = b.new_context(viewport={'width': 1920, 'height': 1080}); p = c.new_page()
            p.on('pageerror', lambda e: errs.append(str(e))); p.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            return p
        p = page(); p.goto(p0.as_uri()); p.wait_for_timeout(1700)
        K = p.keyboard
        def press(k, n=1, w=60):
            for _ in range(n): K.press(k); p.wait_for_timeout(w)
        def shot(n, w=700):
            p.wait_for_timeout(w)
            if FILT in n: p.screenshot(path=str(OUT/(n+'.png')))
        shot('01-home'); press('ArrowDown', 6); shot('02-home-scrolled', 1100)
        press('ArrowLeft'); press('ArrowDown', 2); shot('03-groups'); press('ArrowRight'); press('ArrowRight'); press('ArrowDown'); shot('04-programmes', 900)
        press('i'); shot('05-dialog', 300); press('Escape'); press('Escape')
        press('Enter'); shot('06-full-info', 900); press('Enter'); shot('07-strip', 500); press('ArrowRight', 2); shot('08-strip-moved', 400)
        press('ArrowDown'); shot('09-menu', 300); press('Escape'); shot('10-full-clean', 300); press('4'); press('2'); shot('11-number', 200); p.wait_for_timeout(1700)
        press('Escape', 2); shot('12-home-back', 900)
        press('F4'); shot('13-search-empty', 400)
        p.evaluate("for (const c of 'дом') HB.ui.screens.search.press({ch:c})"); shot('14-search'); p.evaluate("HB.ui.screens.search.focus('res')"); shot('15-search-results', 1000)
        p.evaluate("HB.ui.screens.search.press({a:'clear'});for (const c of 'щщщ') HB.ui.screens.search.press({ch:c})"); shot('16-search-none')
        press('Escape', 2); press('F2'); shot('17-settings'); press('Enter'); shot('18-pl-menu', 300); press('ArrowDown', 3); press('Enter'); shot('19-delete', 300); press('Escape')
        press('ArrowDown'); press('Enter'); shot('20-add', 500); press('ArrowDown'); press('Enter'); shot('21-input', 400)
        p.evaluate("HB.link.start=()=>Promise.resolve(null);HB.ui.back();HB.ui.screens.add.start()"); shot('22-add-none', 400)
        press('Escape', 2); p.wait_for_timeout(400)
        p.evaluate("HB.store.favorites().forEach(i=>HB.store.toggleFavorite(i))"); p.evaluate("HB.ui.screens.home.select('*fav');HB.ui.screens.home.focus('groups')"); shot('23-empty-fav', 500)
        p.evaluate("HB.ui.screens.home.openFull(HB.ui.data.channels.find(c=>/fail/.test(c.url)))"); shot('24-reconnect', 1800)
        p.evaluate("HB.ui.win.state='error';HB.ui.win.paint();HB.ui.screens.full.hide()"); shot('25-error', 300); press('Escape')
        p.evaluate("HB.ui.confirmExit()"); shot('26-exit', 300)
        p.evaluate("HB.i18n.set('en');HB.ui.setBusy(HB.i18n.t('loadingPl'))"); shot('27-busy', 300)
        print('errors:', errs)
        b.close()
    p0.unlink()
main()
