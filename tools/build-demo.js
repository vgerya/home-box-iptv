/* node tools/build-demo.js -> demo/dist/index.html: one file, no requests. */
'use strict';
var fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..'), demo = path.join(root, 'demo'), out = path.join(demo, 'dist');
var html = fs.readFileSync(path.join(demo, 'demo.html'), 'utf8');
function css(file) {
  var dir = path.dirname(file), s = fs.readFileSync(file, 'utf8');
  /* the demo needs only basic Cyrillic and Latin */
  if (/fonts\.css$/.test(file)) s = s.split('\n').filter(function (l) { return !/-ext-/.test(l); }).join('\n');
  return s.replace(/url\(([^)]+)\)/g, function (m, u) {
    u = u.replace(/['"]/g, ''); if (/^data:/.test(u)) return m;
    return 'url(data:font/woff2;base64,' + fs.readFileSync(path.join(dir, u)).toString('base64') + ')';
  });
}
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, function (m, f) { return '<style>\n' + css(path.join(demo, f)) + '</style>'; });
html = html.replace(/<script src="([^"]+)"><\/script>/g, function (m, f) { return '<script>\n' + fs.readFileSync(path.join(demo, f), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>'; });
var bad = [[/<(?:link|script)\b[^>]*\s(?:src|href)=/i, 'external file'], [/<object/i, '<object>'], [/\b(?:alert|confirm)\(/, 'alert/confirm'], [/url\((?!data:)[^)]*\)/, 'css url']].filter(function (b) { return b[0].test(html); });
if (bad.length) { console.error('Not self-contained: ' + bad.map(function (b) { return b[1]; }).join(', ')); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('demo/dist/index.html ' + Math.round(html.length / 1024) + ' KB');
