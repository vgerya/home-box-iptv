'use strict';
var test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
var root = path.join(__dirname, '../..'), X = require(path.join(root, 'android/web/mobile/parse.js'));
function fn(file, name) { var s = fs.readFileSync(path.join(root, file), 'utf8'), i = s.indexOf('\nfunction ' + name + '('); return s.slice(i + 1, s.indexOf('\n}\n', i) + 2); }
test('link parsing is the same as on the TV service', function () {
  ['extractUrl', 'parseXtream'].forEach(function (n) { assert.strictEqual(fn('android/web/mobile/parse.js', n), fn('app/service/service.js', n)); });
});
test('login becomes playlist and guide links', function () {
  assert.deepStrictEqual(X.xtreamUrls('tv.example.com:8080/c/', 'a b', 'p&1'), { url: 'http://tv.example.com:8080/get.php?username=a%20b&password=p%261&type=m3u_plus&output=ts', epgUrl: 'http://tv.example.com:8080/xmltv.php?username=a%20b&password=p%261' });
  assert.strictEqual(X.xtreamUrls('', 'a', 'b'), null);
});
