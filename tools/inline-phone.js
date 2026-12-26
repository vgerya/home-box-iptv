/* Puts app/service/phone.html into app/service/service.js (the service must be one file on the TV).
 * node tools/inline-phone.js          write
 * node tools/inline-phone.js --check  exit 1 when service.js is out of date */
'use strict';
var fs = require('fs'), path = require('path');
var dir = path.join(__dirname, '..', 'app', 'service');
var file = path.join(dir, 'service.js');
var html = fs.readFileSync(path.join(dir, 'phone.html'), 'utf8').replace(/\r\n/g, '\n');
var source = fs.readFileSync(file, 'utf8');
var lines = html.split('\n').map(function (l) {
  return '  ' + JSON.stringify(l + '\n').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
});
var block = '/*PHONE_PAGE_BEGIN*/\nvar PHONE_PAGE = [\n' + lines.join(',\n') + "\n].join('');\n/*PHONE_PAGE_END*/";
var result = source.replace(/\/\*PHONE_PAGE_BEGIN\*\/[\s\S]*?\/\*PHONE_PAGE_END\*\//, function () { return block; });
if (process.argv[2] === '--check') {
  if (result !== source) { console.error('service.js is out of date: run node tools/inline-phone.js'); process.exit(1); }
} else if (result !== source) fs.writeFileSync(file, result);
