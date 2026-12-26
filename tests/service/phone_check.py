"""Phone page + link.js + the real TV app in Chromium. python3 tests/service/phone_check.py [screenshot dir]"""
import http.server, os, subprocess, sys, threading, time, urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else '/tmp/phone-shots'
os.makedirs(SHOTS, exist_ok=True)
KEY, WEB, SVC = '482913', int(os.environ.get('WEB_PORT', 8080)), int(os.environ.get('HB_PORT', 8899))
release = threading.Event()          # /slow links answer when it is set
M3U = '#EXTM3U\n' + ''.join('#EXTINF:-1 group-title="Новости",Канал %d\nhttp://127.0.0.1:1/%d\n' % (i, i) for i in range(1248))


class Provider(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if '/slow' in self.path:
            release.wait(60)
        ok = '/slow' in self.path or '/good' in self.path or 'get.php' in self.path
        body = (M3U if ok else 'no').encode()
        self.send_response(200 if ok else 403)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except OSError:
            pass

    def log_message(self, *a):
        pass


provider = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=provider.serve_forever, daemon=True).start()
SITE = 'http://127.0.0.1:%d' % provider.server_port


def dev():
    p = subprocess.Popen(['node', ROOT + '/tools/dev.js'], env=dict(os.environ, HB_KEY=KEY, HB_PORT=str(SVC), PORT=str(WEB)), stdout=subprocess.DEVNULL)
    for _ in range(50):
        try:
            urllib.request.urlopen('http://127.0.0.1:%d/' % SVC).read()
            return p
        except OSError:
            time.sleep(.1)
    raise SystemExit('service did not start')


server = dev()
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []
        phone_ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='ru-RU')
        phone = phone_ctx.new_page()
        phone.on('pageerror', lambda e: errors.append('phone: %s' % e))
        big = phone.locator('#big')
        n = [0]

        def shot(name, full=False):
            n[0] += 1
            phone.wait_for_timeout(450)
            assert phone.evaluate('document.documentElement.scrollWidth') <= 390, name + ': sideways scroll'
            phone.screenshot(path='%s/%02d-%s.png' % (SHOTS, n[0], name), full_page=full)

        base = 'http://127.0.0.1:%d/' % SVC
        phone.goto(base)
        expect(phone.locator('#gateTitle')).to_have_text('Введите код с телевизора')
        shot('gate')
        phone.fill('#code', '000000')
        expect(phone.locator('#gateTitle')).to_have_text('Код больше не подходит')
        shot('old-code')
        phone.goto(base + '?k=' + KEY)
        expect(big).to_have_text('Откройте Home Box IPTV на телевизоре')
        assert phone.url == base, 'code must leave the address bar'
        shot('tv-closed')

        tv = browser.new_context(viewport={'width': 1920, 'height': 1080}, locale='ru-RU').new_page()
        tv.add_init_script('window.HB_LINK_PORT = %d' % SVC)
        tv.on('pageerror', lambda e: errors.append('tv: %s' % e))
        tv.goto('http://localhost:%d/' % WEB)
        tv.wait_for_function('window.HB && HB.link && HB.link.available', timeout=15000)
        expect(big).to_have_text('Телевизор на связи', timeout=8000)
        shot('ready')
        phone.reload()
        expect(big).to_have_text('Телевизор на связи', timeout=8000)

        phone.click('#send')
        expect(phone.locator('#urlHint')).to_have_text('Вставьте ссылку на плейлист')
        phone.fill('#url', 'Здравствуйте! Ваш плейлист: %s/good.m3u8?token=s3cret, приятного просмотра' % SITE)
        expect(phone.locator('#urlHint')).to_have_text('Нашли ссылку: 127.0.0.1')
        phone.click('#more')
        phone.fill('#name', 'Домашний')
        shot('link', True)
        phone.click('#send')
        expect(big).to_have_text('1\u00a0248 каналов', timeout=15000)
        expect(phone.locator('.item .name')).to_have_text('Домашний')
        shot('done', True)
        assert 's3cret' not in phone.content()

        phone.fill('#url', SITE + '/closed.m3u')
        phone.click('#send')
        expect(big).to_have_text('Сервер запретил доступ', timeout=15000)
        shot('error-403')

        phone.fill('#url', 'Сервер: %s\nЛогин: ivan\nПароль: X-1y' % SITE)
        expect(phone.locator('#server')).to_have_value(SITE)
        assert phone.input_value('#pass') == 'X-1y'
        shot('login', True)
        phone.click('#send')
        expect(big).to_have_text('1\u00a0248 каналов', timeout=15000)

        phone.click('#tab-file')
        phone.set_input_files('#file', {'name': 'bad.m3u', 'mimeType': 'text/plain', 'buffer': b'<html>'})
        expect(phone.locator('#fileHint')).to_contain_text('Это не плейлист')
        phone.set_input_files('#file', {'name': 'Дача.m3u', 'mimeType': 'audio/x-mpegurl', 'buffer': '#EXTM3U\n#EXTINF:-1,Первый\nhttp://a.tv/1\n'.encode('cp1251')})
        expect(phone.locator('#fileName')).to_have_text('Дача.m3u')
        shot('file', True)
        phone.click('#send')
        expect(big).to_have_text('1 канал', timeout=15000)
        row = phone.locator('.item', has_text='Дача')
        expect(row).to_have_count(1)

        row.get_by_text('Переименовать').click()
        shot('rename', True)
        phone.locator('.item input').fill('Дача летом')
        phone.get_by_text('Сохранить').click()
        expect(phone.locator('.item', has_text='Дача летом')).to_have_count(1, timeout=8000)
        tv.wait_for_function("HB.store.playlists().some(p => p.name === 'Дача летом')")
        phone.locator('.item', has_text='Дача летом').get_by_text('Удалить').click()
        shot('remove', True)
        phone.locator('.item .del').click()
        expect(phone.locator('.item', has_text='Дача летом')).to_have_count(0, timeout=8000)
        tv.wait_for_function("!HB.store.playlists().some(p => p.name === 'Дача летом')")

        phone.click('#lang')
        expect(phone.locator('#send')).to_have_text('Send to TV')
        shot('english', True)

        phone.click('#lang')
        names = lambda: tv.evaluate('HB.store.playlists().map(p => p.name)')

        # the TV app is started again while it loads: the add survives, without a twin
        phone.click('#tab-link')
        phone.fill('#url', SITE + '/slow/1.m3u?username=joe&password=pw1')
        phone.click('#more'); phone.fill('#name', 'Медленный')
        phone.click('#send')
        expect(big).to_have_text('Телевизор загружает каналы', timeout=8000)
        expect(phone.locator('#send')).to_be_disabled()
        tv.reload()
        tv.wait_for_function('window.HB && HB.link && HB.link.available', timeout=15000)
        phone.wait_for_timeout(1500)
        release.set()
        expect(big).to_have_text('1\u00a0248 каналов', timeout=15000)
        expect(phone.locator('#send')).to_be_enabled()
        assert names().count('Медленный') == 1, names()
        assert tv.evaluate("HB.store.playlists().some(p => /slow\\/1.m3u\\?username=joe&password=pw1$/.test(p.source.url))"), 'link changed'

        # cancelled on the TV
        release.clear()
        phone.fill('#url', SITE + '/slow/2.m3u')
        phone.click('#send')
        expect(big).to_have_text('Телевизор загружает каналы', timeout=8000)
        phone.wait_for_timeout(1200)
        tv.evaluate("HB.link.report({status: 'error', code: 'CANCELLED'})")
        expect(big).to_have_text('Загрузку отменили', timeout=8000)
        expect(phone.locator('#send')).to_be_enabled()
        shot('cancelled')

        # the service is started again during an add: the form is free after the new code and the result arrives
        phone.fill('#url', SITE + '/slow/3.m3u')
        phone.click('#send')
        expect(big).to_have_text('Телевизор загружает каналы', timeout=8000)
        phone.wait_for_timeout(1200)
        server.terminate(); server.wait()
        release.set()                        # the app finishes while nobody listens
        KEY = '333444'
        server = dev()
        expect(phone.locator('#gateTitle')).to_have_text('Код больше не подходит', timeout=20000)
        tv.wait_for_function("HB.link.info && HB.link.info.key === '333444'", timeout=30000)
        phone.fill('#code', KEY)
        expect(phone.locator('#send')).to_be_enabled(timeout=8000)
        expect(big).to_have_text('1\u00a0248 каналов', timeout=15000)
        # an add that nobody knows any more
        phone.route('**/api/add', lambda r: r.fulfill(json={'id': 5, 'tv': True}))
        phone.fill('#url', SITE + '/good.m3u')
        phone.click('#send')
        expect(big).to_have_text('Плейлист не дошёл', timeout=10000)
        expect(phone.locator('#send')).to_be_enabled()
        phone.unroute('**/api/add')
        shot('lost-add')
        left = len(names())

        # short phone
        phone.set_viewport_size({'width': 360, 'height': 640})
        phone.fill('#url', 'Сервер: http://tv.example.com:8080 Логин: ivan Пароль: X-1y')
        assert phone.get_attribute('#more', 'aria-expanded') == 'false'
        box = phone.locator('#send').bounding_box()
        assert box['y'] + box['height'] <= 640, box
        shot('short-login')
        phone.click('#more')
        assert phone.get_attribute('#more', 'aria-expanded') == 'true'
        shot('short-more', True)
        phone.click('#more')
        phone.set_viewport_size({'width': 390, 'height': 844})
        phone.click('#lang')

        # service restart: the TV finds it again, the phone sees "lost" or a new code
        server.terminate(); server.wait()
        expect(big).to_have_text('Can’t reach the TV', timeout=15000)
        shot('lost')
        KEY = '111222'
        server = dev()
        expect(phone.locator('#gateTitle')).to_have_text('This code no longer works', timeout=15000)
        tv.wait_for_function("HB.link.info && HB.link.info.key === '111222'", timeout=30000)
        phone.fill('#code', KEY)
        phone.wait_for_timeout(2500)
        expect(phone.locator('.item')).to_have_count(left, timeout=10000)
        small = browser.new_context(viewport={'width': 320, 'height': 568}, locale='en-US').new_page()
        small.goto(base + '?k=' + KEY)
        expect(small.locator('#big')).to_have_text('TV connected', timeout=8000)
        assert small.evaluate('document.documentElement.scrollWidth') <= 320
        small.screenshot(path=SHOTS + '/small.png')
        assert not errors, errors
        print('ok, screenshots in', SHOTS)
finally:
    server.terminate()
