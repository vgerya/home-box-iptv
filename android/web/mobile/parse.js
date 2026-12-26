/* Finds a link or a login in a pasted message. extractUrl and parseXtream are the same functions as in
   app/service/service.js (the TV's phone page uses them); tests/mobile/parse.test.js keeps the copies equal. */
(function () {
'use strict';
function extractUrl(raw) {
  var text = String(raw || '').slice(0, 20000).replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, '').replace(/&amp;/gi, '&');
  var found = text.match(/https?:\/\/[^\s<>"'`«»“”|\\]+/gi) || [];
  var i, pick = '';
  for (i = 0; i < found.length && !pick; i += 1) if (/get\.php|\.m3u8?|type=m3u/i.test(found[i])) pick = found[i];
  pick = pick || found[0] || '';
  if (!pick) {
    var bare = text.match(/(?:^|[\s"'«“(<:=])((?:[^\s:\/?#@"'«»“”<>()=,;]+:[^\s\/?#@"'«»“”<>]+@)?(?:(?:[a-z0-9а-яё](?:[a-z0-9а-яё-]*[a-z0-9а-яё])?\.)+(?:[a-zа-яё]{2,}|xn--[a-z0-9-]+)|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?(?:[\/?][^\s<>"'`«»“”|\\]*)?)/i);
    if (bare) pick = 'http://' + bare[1];
  }
  pick = pick.replace(/[.,;:!?\])}*]+$/, '');
  if (/^http:\/\/[^\/]+\.(m3u8?|txt|xml|gz)$/i.test(pick)) return '';       // a file name, not a site
  if (!/^https?:\/\/[^\/?#]*[^\/?#.:@]/i.test(pick) || pick.length > 4096) return '';
  return pick.replace(/^https?/i, function (m) { return m.toLowerCase(); });
}
function parseXtream(raw, findUrl) {
  var text = String(raw || '').slice(0, 20000).replace(/&amp;/gi, '&');
  // "username=" inside a link belongs to that link: links are taken out before looking for a login.
  var words = text.replace(/https?:\/\/[^\s<>"'`«»“”|\\]+/gi, ' ').split(/\s+/).filter(function (w) {
    var q = w.indexOf('?'), dot = w.indexOf('.');                        // the same without http://
    return !(dot >= 0 && dot < q && w.indexOf('=', q) > 0);
  }).join(' ');
  function field(names, from) {
    var m = from.match(new RegExp('(?:^|[^a-zа-яё])(?:' + names + ')\\s*(?:[:=]|\\s-|—|–)\\s*(\\S+)', 'i'));
    return m ? m[1].replace(/[,;]+$/, '') : '';
  }
  var url = findUrl(text), link = url.match(/^(https?:\/\/[^?#]*?)\/(?:get|player_api|xmltv)\.php\?(.*)$/i);
  if (link) {
    var q = {}, parts = link[2].split('#')[0].split('&');
    for (var i = 0; i < parts.length; i += 1) {
      var eq = parts[i].indexOf('=');
      try { q[parts[i].slice(0, eq).toLowerCase()] = decodeURIComponent(parts[i].slice(eq + 1).replace(/\+/g, ' ')); } catch (e) { /* skip */ }
    }
    if (q.username && q.password) return { server: link[1], user: q.username, pass: q.password, link: true };
    return null;
  }
  var user = field('user\\s?name|user|login|логин|пользователь|имя пользователя', words);
  var pass = field('password|pass|pwd|пароль', words);
  var server = findUrl(field('server(?: url)?|host(?: url)?|portal(?: url)?|url|dns|сервер|портал|хост|адрес', text)) || url;
  if (/\?|\.m3u8?$/i.test(server)) return null;                            // a complete link, not a server address
  if (server && user && pass) return { server: server.replace(/\/+$/, ''), user: user, pass: pass, link: false };
  return null;
}
function xtreamUrls(server, user, pass) {
  var url = extractUrl(server), u;
  if (!url || !user || !pass) return null;
  try { u = new URL(url); } catch (e) { return null; }
  var path = u.pathname.replace(/\/(get|player_api|xmltv)\.php$/i, '').replace(/\/(c|panel_api\.php)?\/*$/i, '');
  var root = u.protocol + '//' + u.host + path, auth = 'username=' + encodeURIComponent(user) + '&password=' + encodeURIComponent(pass);
  return { url: root + '/get.php?' + auth + '&type=m3u_plus&output=ts', epgUrl: root + '/xmltv.php?' + auth };
}
var api = { extractUrl: extractUrl, parseXtream: parseXtream, xtreamUrls: xtreamUrls,
  isPlaylist: function (text) { return /#EXTM3U|#EXTINF/i.test(String(text).slice(0, 65536)); },
  host: function (url) { return String(url).replace(/^https?:\/\/(?:[^\/@]*@)?(?:www\.)?/i, '').split(/[\/?#:]/)[0]; } };
if (typeof window !== 'undefined' && window.HB && HB.m) HB.m.parse = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
