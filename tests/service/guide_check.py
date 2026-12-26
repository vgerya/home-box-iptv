"""How long does HB.link.fetchEpg hold the UI? 4 000 guides, 20 000 channels, slowed-down Chromium.
python3 tests/service/guide_check.py [cpu slowdown, default 1 4]"""
import http.server, os, subprocess, sys, tempfile, threading, time, functools
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PORT, N, CH = 8978, 4000, 20000
folder = tempfile.mkdtemp()
now = datetime.now(timezone.utc)
stamp = lambda h: (now + timedelta(hours=h)).strftime('%Y%m%d%H%M%S +0000')
with open(folder + '/guide.xml', 'w') as f:
    f.write('<tv>')
    shows = ''.join('<programme start="%s" stop="%s" channel="{0}"><title>Передача номер %d</title><desc>%s</desc></programme>' % (stamp(h + .3), stamp(h + 1.3), h, 'Описание передачи. ' * 25) for h in range(-4, 30))
    for i in range(N):
        f.write(shows.replace('{0}', 'c%d.guide' % i))
    f.write('</tv>')
quiet = type('H', (http.server.SimpleHTTPRequestHandler,), {'log_message': lambda *a: None})
site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(quiet, directory=folder))
threading.Thread(target=site.serve_forever, daemon=True).start()
service = subprocess.Popen(['node', ROOT + '/app/service/service.js'], env=dict(os.environ, HB_PORT=str(PORT), HB_ALLOW_LOOPBACK='1'), stdout=subprocess.DEVNULL)
try:
    time.sleep(.5)
    with sync_playwright() as pw:
        page = pw.chromium.launch().new_page()
        url = 'http://localhost:%d/' % site.server_port
        page.goto(url)
        page.evaluate('p => { window.HB_LINK_PORT = p; }', PORT)
        page.add_script_tag(path=ROOT + '/app/js/core/link.js')
        assert page.evaluate('HB.link.start(() => {})')
        cdp = page.context.new_cdp_session(page)
        for rate in [int(a) for a in sys.argv[1:]] or [1, 4]:
            cdp.send('Emulation.setCPUThrottlingRate', {'rate': rate})
            r = page.evaluate("""async ([url, CH, N]) => {
              const ch = Array.from({length: CH}, (_, i) => ({id: 'ch' + i, tvgId: 'c' + (i % N) + '.guide', name: 'Канал ' + i}));
              const t0 = performance.now(), gaps = [], tasks = [], real = window.setTimeout;
              const po = new PerformanceObserver(l => l.getEntries().forEach(e => tasks.push([Math.round(e.startTime - t0), Math.round(e.duration)])));
              po.observe({entryTypes: ['longtask']});     // anything over 50 ms, also outside our own code
              // what a key press would feel: how late does a message to ourselves arrive?
              const ch2 = new MessageChannel(); let last = performance.now(), longest = 0, on = true;
              ch2.port1.onmessage = () => { const t = performance.now(); if (t - last > 12) gaps.push([Math.round(last - t0), Math.round(t - last)]); longest = Math.max(longest, t - last); last = t; if (on) ch2.port2.postMessage(0); };
              ch2.port2.postMessage(0);
              const g = await HB.link.fetchEpg(url, ch);
              const total = Math.round(performance.now() - t0);
              on = false;
              await new Promise(r => real(r, 100));
              po.disconnect();
              const now = Date.now();
              const ok = Object.values(g.shows).every(l => { const a = l.filter(p => p[1] > now); return a[0][3].length > 350 && a[1][3].length > 350; });
              return {longest: +longest.toFixed(1), total, gaps, longTasks: tasks, channels: Object.keys(g.map).length, guides: Object.keys(g.shows).length, ok, hours: (g.to - now) / 36e5 | 0};
            }""", [url + 'guide.xml', CH, N])
            print('CPU /%d:' % rate, r)
            assert r['channels'] == CH and r['guides'] == N and r['ok']
            if rate == 1:
                assert r['longest'] < 100, r        # single pauses of 50 ms are garbage collection
finally:
    service.kill()
