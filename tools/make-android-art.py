"""Launcher icon (adaptive, monochrome, old PNG sizes), TV banner and splash icon. python3 tools/make-android-art.py"""
import pathlib
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parents[1]; RES = R / 'android/app/src/main/res'
ROOF, BOX, LAMP = 'M10 17 24 4l14 13', 'M9 17h30a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V21a4 4 0 0 1 4-4z', 'M13 23h22a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2V25a2 2 0 0 1 2-2z'
def w(name, s): p = RES / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text('<?xml version="1.0" encoding="utf-8"?>\n<!-- made by tools/make-android-art.py -->\n' + s)
def vector(size, scale, mono=False):
    off = (108 - 48 * scale) / 2
    # one colour: the lamp becomes a hole in the box
    body = f'<path android:pathData="{ROOF}" android:strokeColor="#fff3df" android:strokeWidth="4.5" android:strokeLineCap="round" android:strokeLineJoin="round" />\n        ' + (
        f'<path android:fillColor="#fff3df" android:fillType="evenOdd" android:pathData="{BOX}{LAMP}" />' if mono else f'<path android:fillColor="#fff3df" android:pathData="{BOX}" />\n        <path android:fillColor="#ffb14a" android:pathData="{LAMP}" />')
    return f'''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="{size}dp" android:height="{size}dp" android:viewportWidth="108" android:viewportHeight="108">
    <group android:scaleX="{scale}" android:scaleY="{scale}" android:translateX="{off:g}" android:translateY="{off:g}">
        {body}
    </group>
</vector>
'''
w('drawable/ic_launcher_foreground.xml', vector(108, 1.06)); w('drawable/ic_launcher_mono.xml', vector(108, 1.06, True)); w('drawable/splash_icon.xml', vector(288, 1.2))
w('mipmap-anydpi-v26/ic_launcher.xml', '''<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/room" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_mono" />
</adaptive-icon>
''')
def mark(x, y, s): return f'<svg style="position:absolute;left:{x}px;top:{y}px;width:{s}px;height:{s}px" viewBox="0 0 48 48"><path d="{ROOF}" fill="none" stroke="#fff3df" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="{BOX}" fill="#fff3df"/><path d="{LAMP}" fill="#ffb14a"/></svg>'
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--allow-file-access-from-files']); tmp = R / 'tools/_art.html'
    def shot(out, w_, h_, k, body, clear):
        out = RES / out; out.parent.mkdir(parents=True, exist_ok=True)
        tmp.write_text('<link rel=stylesheet href="%s"><style>body{margin:0}</style>%s' % ((R / 'app/css/fonts.css').as_uri(), body))
        c = b.new_context(viewport={'width': w_, 'height': h_}, device_scale_factor=k); p = c.new_page(); p.goto(tmp.as_uri()); p.evaluate('document.fonts.ready'); p.wait_for_timeout(150); p.screenshot(path=str(out), omit_background=clear); c.close()
    for d, k in (('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)):
        shot(f'mipmap-{d}/ic_launcher.png', 48, 48, k, '<div style="position:absolute;left:3px;top:3px;width:42px;height:42px;border-radius:10px;background:#1d1426"></div>' + mark(10, 9, 28), True)
    banner = '<div style="position:absolute;left:0;top:0;width:320px;height:180px;background:#1d1426"></div>' + mark(24, 50, 76) + '<div style="position:absolute;left:116px;top:55px;font:500 27px/35px Unbounded;color:#fff3df;white-space:nowrap">Home Box<br><span style="color:#ffb14a">IPTV</span></div>'
    for d, k in (('xhdpi', 1), ('xxxhdpi', 2)): shot(f'drawable-{d}/banner.png', 320, 180, k, banner, False)
    b.close(); tmp.unlink()
