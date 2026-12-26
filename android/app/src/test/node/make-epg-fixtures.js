/* What the TV service answers for the same XMLTV: expected results for EpgParityTest.
 * node make-epg-fixtures.js                                     the small committed cases (src/test/resources/epg)
 * node make-epg-fixtures.js <dir> <guides> <channels> <hours>   one big case, not for git */
'use strict';
const fs = require('fs'), path = require('path');
const { EpgCollector, limits } = require(path.join(__dirname, '../../../../../app/service/service.js')).internals;
const NOW = Date.UTC(2026, 0, 15, 18, 20, 0), H = 3600000;
const usual = Object.assign({}, limits);

const pad = (n) => ('0' + n).slice(-2);
function stamp(h, zone) {
  zone = zone === undefined ? 180 : zone;
  const d = new Date(NOW + h * H + zone * 60000), z = Math.abs(zone);
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + ' ' + (zone < 0 ? '-' : '+') + pad(z / 60 | 0) + pad(z % 60);
}
const show = (ch, a, b, title, more, zone) => `<programme start="${stamp(a, zone)}" stop="${stamp(b, zone)}" channel="${ch}"><title lang="ru">${title}</title>${more || ''}</programme>\n`;
const doc = (body, enc) => `<?xml version="1.0" encoding="${enc || 'UTF-8'}"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n<tv generator-info-name="x>y">\n${body}</tv>`;

function answer(xml, channels, chunk) {
  const c = new EpgCollector(channels, NOW);
  c.newFile();
  for (let i = 0; i < xml.length; i += chunk) c.write(xml.subarray(i, i + chunk));
  c.endFile();
  const g = c.finish(), out = [];
  for (let m = 0; m < g.map.length; m += 500) out.push(JSON.stringify({ m: Object.fromEntries(g.map.slice(m, m + 500)) }) + '\n');
  g.guides.forEach((id) => out.push(g.line(id)));
  out.push(JSON.stringify({ end: 1, from: g.from, to: g.to }) + '\n');
  return out;
}

function save(dir, xml, channels, lim) {
  Object.assign(limits, usual, lim || {});
  fs.mkdirSync(dir, { recursive: true });
  xml = Buffer.isBuffer(xml) ? xml : Buffer.from(xml);
  fs.writeFileSync(path.join(dir, 'guide.xml'), xml);
  fs.writeFileSync(path.join(dir, 'channels.ndjson'), channels.map((c) => JSON.stringify(c)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'limits.json'), JSON.stringify({ now: NOW, store: limits.epgStore, output: limits.epgOutput }));
  const t = process.hrtime.bigint(), lines = answer(xml, channels, 65536);
  const fd = fs.openSync(path.join(dir, 'expected.ndjson'), 'w');
  lines.forEach((l) => fs.writeSync(fd, l));
  fs.closeSync(fd);
  console.log(dir, 'node', Number(process.hrtime.bigint() - t) / 1e9, 's', lines.length, 'lines');
}

function many(N, CH, HOURS) {
  const parts = Array.from({ length: N }, (_, i) => `<channel id="c${i}.guide"><display-name>Канал ${i}</display-name></channel>`);
  for (let i = 0; i < N; i += 1) for (let h = -6; h < HOURS; h += 1) parts.push(show('c' + i + '.guide', h + 0.25, h + 1.25, 'Передача ' + i + ' & ' + h, `<desc lang="ru">${('Описание "' + h + '" передачи для зрителей 😀. ').repeat(4 + (i + h + 60) % 12)}</desc><category lang="ru">Кино</category>`));
  return [doc(parts.join('\n')), Array.from({ length: CH }, (_, i) => ({ id: 'id' + i.toString(36) + 'x', tvgId: i % 2 ? 'c' + (i % N) + '.guide' : '', name: 'Канал ' + (i % N) + ' HD' }))];
}

const args = process.argv.slice(2);
if (args.length) {
  const [xml, channels] = many(Number(args[1]), Number(args[2]), Number(args[3]));
  save(args[0], xml, channels);
} else {
  const to = path.join(__dirname, '../resources/epg');
  const CH = [{ id: 'c1', tvgId: ' perviy.RU ', name: 'x' }, { id: 'c2', name: 'Россия-1 FHD' }, { id: 'c3', tvgId: 'zzz', name: 'нет' }, { id: '__proto__', tvgId: 'a', name: '' },
    { id: 'c5', name: 'Звёздный (UHD) 50 fps', alt: 'Star' }, { id: 'c6', name: 'nothing', alt: 'Матч ТВ HD' }, { id: 'c7', tvgId: 'R1' }];
  const names = '<channel id="Perviy.ru"><display-name lang="ru">Первый канал</display-name><icon src="a"/></channel>\n<channel id="r1"><display-name>Россия 1 HD</display-name><display-name>Rossia</display-name></channel>\n' +
    '<channel id="a&amp;b"><display-name><![CDATA[Звездный]]></display-name></channel>';
  save(path.join(to, 'usual'), doc(names + show('Perviy.ru', -5, -4, 'Старое') + show('Perviy.ru', -1, 1, 'Новости &amp; погода 😀 "x" \\ /', '<desc>Главное <![CDATA[за <день> & ночь]]> &#1078;&#x436;&#x1F600;&nbsp; конец\t.</desc><category>Новости</category>') +
    show('Perviy.ru', 1, 2, 'Кино', '<desc>' + 'слово '.repeat(300) + '</desc>', -330) + show('Perviy.ru', 2, 3, 'Т'.repeat(300), '<desc>' + 'д'.repeat(500) + '</desc>') + show('Perviy.ru', 3, 4, 'x'.repeat(199) + '😀😀') +
    show('Perviy.ru', 60, 61, 'Далеко') + show('r1', 0, 1, 'Вести', '<desc>' + 'a'.repeat(398) + '😀 конец текста</desc>') + show('a&amp;b', -0.5, 5, 'Кино') + show('Матч ТВ', 0.1, 2, 'Хоккей') + show('other', 0, 1, 'Чужое')), CH);
  save(path.join(to, 'broken'), doc('<channel id="a"><display-name>A</display-name></channel><channel id="q"/>' +
    `<programme start="${stamp(0)}" stop="${stamp(1)}" channel="a"><title>Не закрыт` + show('a', 1, 2, 'Хорошая') + '<programme channel="a"/><!-- ' + show('a', 2, 3, 'В комментарии') + ' -->' +
    `<programme start="bad" channel="a"><title>Без времени</title></programme><programme start='${stamp(3)}' channel='a'><title>Без конца & с <b>тегом</b> &unknown; &#0;&#xD800;</title><desc/></programme>` +
    show('a', 5, 6, 'После') + show('a', 5, 6, 'Повтор') + show('a', 5.5, 7, 'Внахлёст') + show('a', 8, 9, '') + show('a', 10, 9, 'Наоборот') + show('a', 4.5, 4.9, 'Раньше') +
    '<programme start="20260115210000" channel="a"><title>Без зоны</title></programme><programme start="202601152230 +03:00" channel="a"><title>Без секунд</title></programme>').replace('</tv>', '<programme start="2026'), CH);
  const cp = (s) => Buffer.from([...s].map((c) => { const n = c.charCodeAt(0); return n >= 0x410 && n < 0x450 ? n - 0x410 + 0xc0 : c === 'ё' ? 0xb8 : c === 'Ё' ? 0xa8 : n; }));
  save(path.join(to, 'cp1251'), cp(doc('<channel id="п1"><display-name>Звёздный</display-name></channel>' + show('п1', 0, 1, 'Ёлка и ёж', '<desc>Привет</desc>') + show('Perviy.ru', 0, 1, 'Кино'), 'windows-1251')), CH);
  const [xml, channels] = many(12, 700, 30);
  save(path.join(to, 'tight-window'), xml, channels, { epgOutput: 60000 });
  save(path.join(to, 'tight-memory'), xml, channels, { epgStore: 50000 });
  fs.unlinkSync(path.join(to, 'tight-memory', 'guide.xml'));              // the same as in tight-window
}
