/* The Android page in a desktop browser: node android/web/dev/serve.js [port 9200]
 *   http://127.0.0.1:9200/index.html?mode=tv    the TV page as the app shows it
 *   http://127.0.0.1:9200/mobile.html           the touch page (?safe=1 for a notch)
 *   http://127.0.0.1:9200/sample/200.m3u        a made-up playlist of 200 channels (any number)
 * android/web lies over app/, exactly as Gradle packs them. */
'use strict';
var http = require('http'), fs = require('fs'), path = require('path');
var WEB = path.join(__dirname, '..'), APP = path.join(WEB, '../../app');
var TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', json: 'application/json' };

/* the same change as in android/app/build.gradle.kts (tvPage) */
function tvPage(html) {
  return html.replace(/<script src="\$WEBAPIS[^>]*><\/script>\s*/, '')
    .replace('<script src="js/core/link.js"></script>', '<script src="js/core/link.js"></script>\n<script src="native.js"></script>');
}
function sample(n) {
  var g = ['Новости', 'Кино', 'Спорт', 'Детям', 'Музыка', 'Познавательные'], out = ['#EXTM3U url-tvg="http://mock/epg.xml"'], i;
  for (i = 1; i <= n; i++) out.push('#EXTINF:-1 tvg-id="m' + i + '" group-title="' + g[i % 6] + '",' + g[i % 6] + ' ' + i, 'http://mock/' + i + '.m3u8');
  return out.join('\n');
}
var server = http.createServer(function (req, res) {
  var p = decodeURIComponent(req.url.split('?')[0]), m = /^\/sample\/(\d{1,6})\.m3u$/.exec(p), f;
  if (m) { res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' }); return res.end(sample(+m[1])); }
  if (p === '/') p = '/mobile.html';
  f = [WEB, APP].map(function (d) { return path.join(d, path.normalize(p)); })
    .filter(function (x) { return (x.indexOf(WEB) === 0 || x.indexOf(APP) === 0) && fs.existsSync(x) && fs.statSync(x).isFile(); })[0];
  if (!f) { res.writeHead(404); return res.end(); }
  var body = fs.readFileSync(f), ext = path.extname(f).slice(1);
  if (ext === 'html') {
    body = String(body);
    if (p === '/index.html') body = tvPage(body);
    body = body.replace(/<head>/i, '<head>\n<script src="dev/native-mock.js"></script>');
  }
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(body);
});
if (require.main === module) {
  var port = +process.argv[2] || 9200;
  server.listen(port, '127.0.0.1', function () { console.log('http://127.0.0.1:' + port + '/'); });
}
module.exports = server;
