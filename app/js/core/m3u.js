/* Home Box IPTV: M3U/M3U8 playlist parser. Time-sliced, tolerant to broken lists. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};

  function err(code, message) {
    var e = new Error(message || code);
    e.code = code;
    return e;
  }

  function now() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  }

  /* Give the main thread back. setTimeout is clamped to 4 ms after nesting, which is fine. */
  function pause() {
    return new Promise(function (r) { setTimeout(r, 0); });
  }

  /* 53-bit string hash (cyrb53), base 36: a stable id that is short to store */
  function hash(s) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57, i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  var URL_RE = /^(https?|rtsp|rtmps?|rtmpe|rtmpt|rtp|udp|mmsh?|srt|igmp|demo):\/\//i;
  var KEY_RE = /[\s,;]*([A-Za-z][\w-]*)=/y;
  var AFTER_RE = /\s*(?:$|,|[A-Za-z][\w-]*=)/y;

  /* Position of the quote that really closes a value: tvg-name="Some "best" TV" */
  function closingQuote(s, from, q) {
    var p = s.indexOf(q, from);
    while (p !== -1) {
      AFTER_RE.lastIndex = p + 1;
      if (AFTER_RE.test(s)) return p;
      p = s.indexOf(q, p + 1);
    }
    return -1;
  }

  /* key="value" pairs from s[pos...]. Returns the position where they end. */
  function readAttrs(s, pos, out) {
    var m, key, q, end, stop;
    for (;;) {
      KEY_RE.lastIndex = pos;
      m = KEY_RE.exec(s);
      if (!m) return pos;
      /* a comma before an unquoted pair means the title has begun: `-1,a=b` */
      if (out.title && m[0].indexOf(',') !== -1 && !/["']/.test(s.charAt(KEY_RE.lastIndex))) return pos;
      key = m[1].toLowerCase();
      pos = KEY_RE.lastIndex;
      q = s.charAt(pos);
      if (q === '"' || q === "'") {
        end = closingQuote(s, pos + 1, q);
        if (end === -1) {
          /* never closed: the value runs up to the last comma */
          end = s.lastIndexOf(',');
          if (end <= pos) end = s.length;
          out.attrs[key] = s.slice(pos + 1, end).replace(/["']+$/, '').trim();
          return end;
        }
        out.attrs[key] = s.slice(pos + 1, end).trim();
        pos = end + 1;
      } else {
        stop = pos;
        while (stop < s.length && s.charAt(stop) !== ',' && s.charAt(stop) > ' ') stop++;
        out.attrs[key] = s.slice(pos, stop);
        pos = stop;
      }
    }
  }

  function parseExtinf(line) {
    var out = { attrs: {}, name: '', title: true };
    var pos = 8, comma, m;
    m = /^\s*-?\d*(?:\.\d+)?/.exec(line.slice(8, 40));
    if (m) pos += m[0].length;
    pos = readAttrs(line, pos, out);
    comma = line.indexOf(',', pos);
    if (comma === -1) out.name = line.slice(pos);
    else {
      out.name = line.slice(comma + 1);
      /* junk between attributes and the comma may hold more pairs after a stray quote */
      if (comma - pos > 3 && line.slice(pos, comma).indexOf('=') !== -1) {
        m = /([A-Za-z][\w-]*)="([^"]*)"/g;
        var part = line.slice(pos), a;
        while ((a = m.exec(part))) {
          if (!(a[1].toLowerCase() in out.attrs)) out.attrs[a[1].toLowerCase()] = a[2].trim();
          if (m.lastIndex + pos > comma) {
            comma = line.indexOf(',', m.lastIndex + pos);
            if (comma === -1) comma = line.length;
            out.name = line.slice(comma + 1);
          }
        }
      }
    }
    return out;
  }

  var ENT = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  function clean(s) {
    if (!s) return '';
    if (s.indexOf('&') !== -1) {
      s = s.replace(/&(?:(amp|quot|apos|lt|gt|nbsp)|#(\d{2,6}));/g, function (all, n, d) {
        if (n) return ENT[n];
        try { return String.fromCodePoint(+d); } catch (e) { return all; }
      });
    }
    /* control characters, zero-width and bidi marks break rows and matching */
    return s.replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, ' ')
      .replace(/\s{2,}/g, ' ').trim();
  }

  function decode(s) {
    try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; }
  }

  function nameFromUrl(url) {
    var path = url.replace(/[?#].*$/, '').replace(URL_RE, '').split('/');
    var last = path.length > 1 ? path[path.length - 1] : '';
    if (/^(index|playlist|mono|master|stream|live|video)?(\.\w+)?$/i.test(last)) {
      last = path.length > 2 ? path[path.length - 2] : '';
    }
    return clean(decode(last).replace(/\.(m3u8?|ts|mpd|mp4|mkv)$/i, ''));
  }

  function setHeader(h, key, value) {
    value = (value || '').trim().replace(/^"(.*)"$/, '$1');
    if (!value) return h;
    key = key.toLowerCase();
    var f = key === 'user-agent' || key === 'http-user-agent' ? 'userAgent'
      : /^(http-)?(referr?er)$/.test(key) ? 'referrer' : '';
    if (!f) return h;
    h = h || {};
    h[f] = value;
    return h;
  }

  /* First address of a list like "http://a/epg.xml.gz,http://b/epg.xml" stays with the rest */
  function epgFrom(attrs) {
    var v = attrs['url-tvg'] || attrs['x-tvg-url'] || attrs['tvg-url'] || attrs['url-epg'] || '';
    var good = v.split(/[,;]\s*(?=https?:)|\s+(?=https?:)/).map(function (s) { return s.trim(); })
      .filter(function (s) { return /^https?:\/\/[^\s]+$/i.test(s); });
    return good.join(',');
  }

  function groupsOf(channels) {
    var map = new Map(), list = [], i, g, e;
    for (i = 0; i < channels.length; i++) {
      g = channels[i].group;
      e = map.get(g);
      if (!e) { e = { name: g, count: 0 }; map.set(g, e); list.push(e); }
      e.count++;
    }
    return list;
  }

  function parse(text, opts) {
    opts = opts || {};
    return run(String(text == null ? '' : text), opts);
  }

  async function run(text, opts) {
    var slice = opts.sliceMs || 12;
    var len = text.length, pos = 0, channels = [], epgUrl = '';
    var groupNames = new Map(), seen = new Map(), ids = new Set();
    var cur = null, pendingGroup = '', pendingHeaders = null, marker = false;
    var started, n = 0, nl, cr, line, c, head, key;

    while (pos < len && (text.charCodeAt(pos) <= 32 || text.charCodeAt(pos) === 0xfeff)) pos++;
    if (pos >= len) throw err('EMPTY');
    c = text.charAt(pos);
    if (c === '<' || c === '{' || c === '[') throw err('NOT_M3U');
    head = text.substr(pos, 4096);
    /* a single HLS stream, not a list of channels */
    if (/^#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/m.test(head)) throw err('NOT_M3U');

    /* old Mac lists have bare CR; accept both line ends without a full split */
    var bareCr = text.indexOf('\n', pos) === -1;
    started = now();

    while (pos < len) {
      if ((++n & 63) === 0 && now() - started > slice) {
        if (opts.onProgress) { try { opts.onProgress(pos / len, channels.length); } catch (e) { /* ui */ } }
        await pause();
        if (opts.signal && opts.signal.cancelled) throw err('CANCELLED');
        started = now();
      }
      nl = text.indexOf(bareCr ? '\r' : '\n', pos);
      if (nl === -1) nl = len;
      cr = nl;
      while (cr > pos && text.charCodeAt(cr - 1) <= 32) cr--;
      while (pos < cr && (text.charCodeAt(pos) <= 32 || text.charCodeAt(pos) === 0xfeff)) pos++;
      line = cr - pos > 16384 ? '' : text.slice(pos, cr); /* absurdly long lines are junk */
      pos = nl + 1;
      if (!line) continue;

      if (line.charCodeAt(0) === 35 /* # */) {
        key = line.slice(0, 11).toUpperCase();
        if (key.indexOf('#EXTINF:') === 0) {
          marker = true;
          cur = parseExtinf(line);
        } else if (key.indexOf('#EXTM3U') === 0) {
          marker = true;
          if (!epgUrl) {
            var h = { attrs: {} };
            readAttrs(line, 7, h);
            epgUrl = epgFrom(h.attrs);
          }
        } else if (key.indexOf('#EXTGRP:') === 0) {
          pendingGroup = line.slice(8);
        } else if (key === '#EXTVLCOPT:') {
          c = line.indexOf('=');
          if (c > 0) pendingHeaders = setHeader(pendingHeaders, line.slice(11, c).trim(), line.slice(c + 1));
        } else if (key.indexOf('#EXTHTTP:') === 0) {
          try {
            var o = JSON.parse(line.slice(9));
            Object.keys(o).forEach(function (k) { pendingHeaders = setHeader(pendingHeaders, k, String(o[k])); });
          } catch (e) { /* ignore a broken line */ }
        }
        continue;
      }
      if (!URL_RE.test(line)) continue;

      channels.push(makeChannel(line));
      cur = null;
      pendingGroup = '';
      pendingHeaders = null;
    }

    if (!channels.length) throw err(marker ? 'EMPTY' : 'NOT_M3U');
    if (opts.onProgress) { try { opts.onProgress(1, channels.length); } catch (e) { /* ui */ } }
    return { channels: channels, groups: groupsOf(channels), epgUrl: epgUrl };

    function makeChannel(url) {
      var a = cur ? cur.attrs : {}, headers = pendingHeaders, bar = url.indexOf('|');
      if (bar > 0 && url.indexOf('=', bar) !== -1) {
        url.slice(bar + 1).split('&').forEach(function (p) {
          var eq = p.indexOf('=');
          if (eq > 0) headers = setHeader(headers, p.slice(0, eq).trim(), decode(p.slice(eq + 1)));
        });
        url = url.slice(0, bar).trim();
      }
      if (a['http-user-agent'] || a['user-agent']) headers = setHeader(headers, 'user-agent', a['http-user-agent'] || a['user-agent']);
      if (a['http-referrer'] || a['http-referer']) headers = setHeader(headers, 'referrer', a['http-referrer'] || a['http-referer']);

      var tvgId = clean(a['tvg-id']), tvgName = clean(a['tvg-name']);
      var name = clean(cur && cur.name) || tvgName || tvgId || nameFromUrl(url) || 'IPTV ' + (channels.length + 1);
      if (name.length > 200) name = name.slice(0, 200);

      var raw = a['group-title'] || pendingGroup || '', group = groupNames.get(raw);
      if (group === undefined) {
        group = clean(raw.split(';').filter(function (s) { return s.trim(); })[0] || '');
        groupNames.set(raw, group);
      }

      var base = tvgId + '|' + name + '|' + group, dup = seen.get(base) || 0, id;
      seen.set(base, dup + 1);
      id = hash(base + '|' + dup);
      while (ids.has(id)) id = hash(id + '~');
      ids.add(id);

      var logo = a['tvg-logo'] || a.logo || '';
      var ch = {
        id: id, name: name, url: url,
        logo: /^(https?:\/\/|data:image\/)/i.test(logo) ? logo : '',
        group: group, tvgId: tvgId,
        tvgName: tvgName === name ? name : tvgName,
        num: channels.length + 1
      };
      var catchup = a.catchup || a['catchup-type'];
      if (catchup) ch.catchup = catchup;
      if (headers) ch.headers = headers;
      return ch;
    }
  }

  HB.m3u = { parse: parse, groupsOf: groupsOf, hash: hash, _err: err, _pause: pause, _now: now };
  if (typeof module !== 'undefined' && module.exports) module.exports = HB.m3u;
})(typeof window !== 'undefined' ? window : global);
