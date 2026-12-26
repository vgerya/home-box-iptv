"""Draws app/icon.png (512x423). python3 tools/make-icon.py"""
import pathlib
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parents[1]
html = '''<link rel=stylesheet href="%s"><style>body{margin:0;width:512px;height:423px;background:#1d1426;position:relative;overflow:hidden}svg{position:absolute;left:146px;top:42px;width:220px;height:220px}
p{position:absolute;left:0;right:0;top:284px;margin:0;text-align:center;font:500 47px/1.2 Unbounded;color:#fff3df}</style>
<svg viewBox="0 0 48 48"><path d="M10 17 24 4l14 13" fill="none" stroke="#fff3df" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 17h30a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V21a4 4 0 0 1 4-4z" fill="#fff3df"/><path d="M13 23h22a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2V25a2 2 0 0 1 2-2z" fill="#ffb14a"/></svg><p>Home Box</p>''' % (R / 'app/css/fonts.css').as_uri()
tmp = R / 'tools/_icon.html'; tmp.write_text(html)
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--allow-file-access-from-files']); p = b.new_page(viewport={'width': 512, 'height': 423}); p.goto(tmp.as_uri()); p.wait_for_timeout(300)
    p.screenshot(path=str(R / 'app/icon.png')); b.close()
tmp.unlink()
