/* Home Box IPTV: remote control keys -> logical names. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {};

  var NAMES = ['ChannelUp', 'ChannelDown', 'ChannelList', 'Info', 'Guide', 'ColorF0Red', 'ColorF1Green',
    'ColorF2Yellow', 'ColorF3Blue', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
    'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'Search'];

  var CODES = {
    37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 10009: 'back', 27: 'back', 8: 'back',
    427: 'chup', 428: 'chdown', 33: 'chup', 34: 'chdown', 10073: 'list', 457: 'info', 458: 'guide',
    403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 112: 'red', 113: 'green', 114: 'yellow', 115: 'blue',
    415: 'play', 19: 'pause', 10252: 'playpause', 413: 'stop', 10225: 'search', 73: 'info', 71: 'guide'
  };

  /* used when keyCode is missing (synthetic events, some emulators) */
  var KEYS = {
    ArrowLeft: 'left', ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', Enter: 'ok',
    XF86Back: 'back', Escape: 'back', Backspace: 'back', GoBack: 'back',
    ChannelUp: 'chup', ChannelDown: 'chdown', XF86RaiseChannel: 'chup', XF86LowerChannel: 'chdown',
    PageUp: 'chup', PageDown: 'chdown', ChannelList: 'list', XF86ChannelList: 'list',
    Info: 'info', XF86Info: 'info', Guide: 'guide', XF86ChannelGuide: 'guide',
    ColorF0Red: 'red', ColorF1Green: 'green', ColorF2Yellow: 'yellow', ColorF3Blue: 'blue',
    XF86Red: 'red', XF86Green: 'green', XF86Yellow: 'yellow', XF86Blue: 'blue',
    F1: 'red', F2: 'green', F3: 'yellow', F4: 'blue',
    MediaPlay: 'play', MediaPause: 'pause', MediaPlayPause: 'playpause', MediaStop: 'stop',
    XF86AudioPlay: 'play', XF86AudioPause: 'pause', XF86PlayBack: 'playpause', XF86AudioStop: 'stop',
    Search: 'search', XF86Search: 'search', i: 'info', I: 'info', g: 'guide', G: 'guide'
  };

  function editable(t) {
    if (!t || !t.tagName) return false;
    var tag = String(t.tagName).toUpperCase();
    if (tag === 'TEXTAREA' || t.isContentEditable) return true;
    return tag === 'INPUT' && !/^(button|checkbox|radio|range|submit)$/i.test(t.type || '');
  }

  function map(e) {
    if (!e) return null;
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    var code = e.keyCode || e.which || 0, key = e.key, name = null, digit = -1;
    if (code >= 48 && code <= 57 && !e.shiftKey) digit = code - 48;
    else if (code >= 96 && code <= 105) digit = code - 96;
    else if (!code && /^\d$/.test(key || '')) digit = +key;

    /* typing in a field: only leave it, never steal letters, digits or the caret */
    if (editable(e.target)) {
      if (code === 65376) return 'ok';                     /* Samsung IME "Done" */
      if (code === 65385 || code === 10009 || code === 27) return 'back'; /* IME "Cancel" */
      name = CODES[code] || (code ? null : KEYS[key]) || null;
      return name === 'up' || name === 'down' || name === 'ok' ? name : null;
    }
    if (digit >= 0) return 'digit:' + digit;
    if (CODES.hasOwnProperty(code)) return CODES[code];
    if (code === 65376) return 'ok';
    if (code === 65385) return 'back';
    return key && KEYS.hasOwnProperty(key) ? KEYS[key] : null;
  }

  /* Returns the names that this TV accepted. One unknown key must not lose the others. */
  function register() {
    var t = root.tizen, ok = [], known = null;
    if (!t || !t.tvinputdevice) return ok;
    var dev = t.tvinputdevice;
    try {
      known = {};
      dev.getSupportedKeys().forEach(function (k) { known[k.name] = true; });
    } catch (e) { known = null; }
    NAMES.forEach(function (n) {
      if (known && !known[n]) return;
      try { dev.registerKey(n); ok.push(n); } catch (e) { /* not on this remote */ }
    });
    return ok;
  }

  HB.keys = { register: register, map: map, NAMES: NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = HB.keys;
})(typeof window !== 'undefined' ? window : global);
