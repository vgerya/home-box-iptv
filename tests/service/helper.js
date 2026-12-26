'use strict';
// SERVICE_NODE=/path/to/node4 runs the service under an old Node, as on a 2018-2020 TV.
const { spawn } = require('child_process');
const http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const SERVICE = path.join(__dirname, '..', '..', 'app', 'service', 'service.js');
const KEY = '482913';
let port = 9100 + (process.pid % 400) * 10;

async function startService(limits, env) {
  port += 1;
  const child = spawn(process.env.SERVICE_NODE || process.execPath, [SERVICE], {
    env: Object.assign({}, process.env, { HB_PORT: String(port), HB_KEY: KEY, HB_ALLOW_LOOPBACK: '1', HB_TEST_LIMITS: JSON.stringify(limits || {}) }, env),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const s = { port, child, out: '', base: 'http://127.0.0.1:' + port };
  child.stderr.on('data', (d) => { s.out += d; });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { s.out += d; if (/service: http/.test(s.out)) resolve(); });
    child.on('exit', (c) => reject(new Error('service exited ' + c + ' ' + s.out)));
  });
  s.peakMb = () => Number(/VmHWM:\s+(\d+)/.exec(fs.readFileSync('/proc/' + child.pid + '/status', 'utf8'))[1]) / 1024;
  s.stop = () => new Promise((r) => { child.once('exit', r); child.kill(); });
  s.alive = () => child.exitCode === null;
  return s;
}

function call(s, method, url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const headers = Object.assign({}, opts.headers);
    if (opts.key !== null && /^\/api/.test(url)) headers['X-Key'] = opts.key || KEY;
    let body = opts.body;
    if (body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body)) { body = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const req = http.request({ host: opts.host || '127.0.0.1', port: s.port, method, path: url, headers, agent: false }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('aborted', () => reject(new Error('aborted')));
      res.on('end', () => {
        const buf = Buffer.concat(parts);
        let json = null;
        try { json = JSON.parse(buf); } catch (e) { /* not json */ }
        resolve({ status: res.statusCode, headers: res.headers, buf, json });
      });
    });
    req.on('error', reject);
    if (opts.onReq) opts.onReq(req);
    req.end(body);
  });
}

function upstream(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port,
      close: () => { server.closeAllConnections(); server.close(); }
    }));
  });
}

const pad = (n) => ('0' + n).slice(-2);
function stamp(ms, zone) {              // zone in minutes -> "20260101120000 +0300"
  const d = new Date(ms + (zone || 0) * 60000), z = Math.abs(zone || 0);
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) +
    ' ' + ((zone || 0) < 0 ? '-' : '+') + pad(Math.floor(z / 60)) + pad(z % 60);
}
const lan = () => [].concat(...Object.values(os.networkInterfaces())).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address)[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { startService, call, upstream, stamp, lan, sleep, KEY, SERVICE };
