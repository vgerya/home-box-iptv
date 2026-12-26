/* Development in a desktop browser: node tools/dev.js
 * Static server for app/ on http://localhost:8080 plus the TV service on 8899.
 * The service is restarted when service.js or phone.html changes. HB_KEY=123456 fixes the code. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const root = path.join(__dirname, '..', 'app'), PORT = Number(process.env.PORT) || 8080;
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff: 'font/woff', woff2: 'font/woff2', m3u: 'text/plain; charset=utf-8'
};

http.createServer((req, res) => {
  let file;
  try { file = path.normalize(path.join(root, decodeURIComponent(req.url.split('?')[0]))); } catch (e) { file = ''; }
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  if (file.endsWith(path.sep) || file === root) file = path.join(file, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) {
      // $WEBAPIS/webapis/webapis.js exists only on a TV
      const isScript = file.endsWith('webapis.js');
      res.writeHead(isScript ? 200 : 404, { 'Content-Type': isScript ? TYPES.js : 'text/plain' });
      return res.end(isScript ? '' : 'Not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => console.log('App: http://localhost:' + PORT));

let child = null, timer = null;
function startService() {
  if (fs.existsSync(path.join(root, 'service', 'phone.html'))) execFileSync(process.execPath, [path.join(__dirname, 'inline-phone.js')]);
  child = spawn(process.execPath, [path.join(root, 'service', 'service.js')], { stdio: 'inherit', env: Object.assign({ HB_ALLOW_LOOPBACK: '1' }, process.env) });
}
function stop() { if (child) child.kill(); process.exit(); }
startService();
['service.js', 'phone.html'].forEach((name) => fs.watchFile(path.join(root, 'service', name), { interval: 1000 }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => { child.once('exit', startService); child.kill(); }, 200);
}));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
