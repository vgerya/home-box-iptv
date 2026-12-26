/* Home Box IPTV: instant channel search (RU/EN, wrong layout, transliteration, number). */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};

  var EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  var RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
  var toRu = {}, toEn = {}, i;
  for (i = 0; i < EN.length; i++) { toRu[EN[i]] = RU[i]; toEn[RU[i]] = EN[i]; }
  toRu['{'] = 'х'; toRu['}'] = 'ъ'; toRu[':'] = 'ж'; toRu['"'] = 'э'; toRu['<'] = 'б'; toRu['>'] = 'ю'; toRu['~'] = 'ё';

  function layout(s) {
    s = s.toLowerCase();
    var map = /[а-яё]/.test(s) ? toEn : /[a-z]/.test(s) ? toRu : null, out = '', k;
    if (!map) return '';
    for (k = 0; k < s.length; k++) out += map[s[k]] || s[k];
    return out;
  }

  /* lower case, ё=е, accents off, punctuation -> space, letters and digits apart: "Россия1" = "Россия 1" */
  function norm(s) {
    s = s.toLowerCase();
    if (/[ё\u00c0-\u024f]/.test(s)) {
      s = s.replace(/ё/g, 'е').replace(/[\u00c0-\u024f]+/g, function (m) {
        return m.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      });
    }
    return s.replace(/[\u0000-\u002f\u003a-\u0060\u007b-\u00bf\u2000-\u2bff\u3000-\u303f]+/g, ' ')
      .replace(/([^\d\s])(?=\d)|(\d)(?=[^\d\s])/g, '$1$2 ')
      .trim();
  }

  var LAT = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y',
    'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
    'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sh', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e',
    'ю': 'yu', 'я': 'ya', 'і': 'i', 'ї': 'yi', 'є': 'e', 'ґ': 'g', 'ў': 'u',
    'қ': 'k', 'ғ': 'g', 'ү': 'u', 'ұ': 'u', 'ң': 'n', 'ө': 'o', 'ә': 'a', 'һ': 'h'
  };

  /* Both alphabets fold to one sound-like key, so "pervyi", "perviy" and "Первый" are equal */
  function skelWord(w) {
    var s = '', k, c;
    for (k = 0; k < w.length; k++) { c = LAT[w[k]]; s += c === undefined ? w[k] : c; }
    if (!/[a-z]/.test(s)) return s;
    return s
      .replace(/shch|sch/g, 'sh').replace(/tch/g, 'ch').replace(/ch/g, '4')
      .replace(/ck|q/g, 'k').replace(/x/g, 'ks').replace(/ph/g, 'f').replace(/kh/g, 'h').replace(/w/g, 'v')
      .replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/t[sz]/g, 'c')
      .replace(/^eu/, 'ev')
      .replace(/[yj]u/g, 'u').replace(/[yj]a/g, 'a').replace(/[yj]o/g, 'o').replace(/[yj]e/g, 'e')
      .replace(/[yj]/g, 'i').replace(/o/g, 'a')
      .replace(/([a-z4])\1+/g, '$1');
  }

  function skel(n, memo) {
    if (!n) return '';
    var words = n.split(' '), k, v;
    for (k = 0; k < words.length; k++) {
      v = memo.get(words[k]);
      if (v === undefined) { v = skelWord(words[k]); memo.set(words[k], v); }
      words[k] = v;
    }
    return words.join(' ');
  }

  var list = [], names = [], skels = [], done = 0, memo = new Map(), gen = 0;

  function indexUntil(end) {
    var n;
    for (; done < end; done++) {
      n = norm(list[done].name);
      names[done] = ' ' + n + ' ';
      skels[done] = ' ' + skel(n, memo) + ' ';
    }
  }

  /* Returns at once; the index is filled in slices. An early query finishes it. */
  function build(channels) {
    var mine = ++gen;
    list = channels || [];
    names = new Array(list.length);
    skels = new Array(list.length);
    done = 0;
    memo = new Map();
    return new Promise(function (resolve) {
      (function step() {
        if (mine !== gen) return resolve(false);
        var t = Date.now();
        while (done < list.length && Date.now() - t < 8) indexUntil(Math.min(done + 100, list.length));
        if (done < list.length) return setTimeout(step, 0);
        memo = new Map();
        resolve(true);
      })();
    });
  }

  /* 0 exact, 1 starts with the whole phrase, 2 starts with, 3 phrase at a word start,
     4 every word is a word start, 5 every word is somewhere inside, -1 no */
  function tier(hay, q, loose) {
    var p = hay.indexOf(q.text);
    if (p !== -1) {
      if (p === 1 && hay.charCodeAt(0) === 32) {
        if (hay.length === q.text.length + 2) return 0;
        return hay.charCodeAt(1 + q.text.length) === 32 ? 1 : 2;
      }
      if (hay.charCodeAt(p - 1) === 32 || hay.indexOf(' ' + q.text) !== -1) return 3;
    }
    var k, words = q.words, inside = false;
    for (k = 0; k < words.length; k++) {
      if (hay.indexOf(words[k].start) !== -1) continue;
      if (!loose || words[k].digit || hay.indexOf(words[k].text) === -1) return -1;
      inside = true;
    }
    return inside ? 5 : 4;
  }

  function prepare(text) {
    if (!text) return null;
    return {
      text: text,
      words: text.split(' ').map(function (w) { return { text: w, start: ' ' + w, digit: /^\d+$/.test(w) }; })
    };
  }

  function query(text, limit) {
    limit = limit || 300;
    var raw = String(text == null ? '' : text).trim().slice(0, 80);
    if (!raw || !list.length) return [];
    if (done < list.length) indexUntil(list.length);

    var m = new Map(), direct = prepare(norm(raw)), swapped = layout(raw);
    var other = swapped ? prepare(norm(swapped)) : null;
    var sk = direct ? prepare(skel(direct.text, m)) : null;
    var skOther = other ? prepare(skel(other.text, m)) : null;
    if (!direct && !other) return [];
    if (skOther && skOther.text.length < 3) skOther = null;
    if (sk && !/[a-z4]/.test(sk.text)) sk = null;
    /* the sound-like key drops repeated letters, so "zzz" would become "z" and find half of the list */
    if (/([^\d\s])\1\1/i.test(raw)) sk = skOther = null;
    if (sk && direct.text.length > 1 && sk.text.length < 2) sk = null;

    var isNum = /^\d{1,6}$/.test(raw), num = isNum ? +raw : 0;
    var size = (direct || other).text.length, loose = size >= 2, looseAlt = size >= 3;
    /* order: number, direct prefixes, layout/translit prefixes, direct inside, the rest inside */
    var buckets = [], k, t, b, n, s;
    for (k = 0; k < 16; k++) buckets.push([]);

    for (k = 0; k < list.length; k++) {
      n = names[k]; s = skels[k];
      b = -1;
      t = direct ? tier(n, direct, loose) : -1;
      if (isNum && list[k].num === num) b = 0;
      else if (t >= 0) b = t < 5 ? 1 + t : 11;
      if (b === -1 || b === 11) {
        t = other ? tier(n, other, looseAlt) : -1;
        if (t >= 0 && t < 5) b = 6 + (t >> 1);
        else {
          if (t === 5 && b === -1) b = 12;
          t = sk ? tier(s, sk, looseAlt) : -1;
          if (t >= 0 && t < 5) b = 6 + (t >> 1);
          else {
            if (t === 5 && b === -1) b = 13;
            t = skOther ? tier(s, skOther, true) : -1;
            if (t >= 0 && t < 5) b = 9 + (t > 2 ? 1 : 0);
            else if (t === 5 && b === -1) b = 14;
          }
        }
      }
      if (b >= 0) buckets[b].push(k);
    }

    var out = [];
    for (b = 0; b < buckets.length && out.length < limit; b++) {
      for (k = 0; k < buckets[b].length && out.length < limit; k++) out.push(list[buckets[b][k]]);
    }
    if (!out.length) out = glued(direct, sk, limit);
    return out;
  }

  /* last chance: "музтв" for "МУЗ-ТВ", "нтвплюс" for "НТВ Плюс" */
  function glued(direct, sk, limit) {
    var a = direct ? direct.text.replace(/ /g, '') : '', b = sk ? sk.text.replace(/ /g, '') : '', out = [], k;
    if (a.length < 3) return out;
    for (k = 0; k < list.length && out.length < limit; k++) {
      if (names[k].replace(/ /g, '').indexOf(a) !== -1 ||
        (b.length > 2 && skels[k].replace(/ /g, '').indexOf(b) !== -1)) out.push(list[k]);
    }
    return out;
  }

  HB.search = { build: build, query: query, _norm: norm, _skel: function (s) { return skel(norm(s), new Map()); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = HB.search;
})(typeof window !== 'undefined' ? window : global);
