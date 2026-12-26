'use strict';
const test = require('node:test'), assert = require('node:assert');
const H = require('./helpers');
test('codes, names, digits, fields', () => {
  const K = H.fresh(['keys']).keys, m = (keyCode, x) => K.map(Object.assign({ keyCode }, x));
  assert.deepEqual([37, 38, 39, 40, 13, 10009, 427, 428, 403, 406, 457, 458, 10073, 415, 19, 10252, 413, 10225, 33, 112, 73].map((c) => m(c)),
    ['left', 'up', 'right', 'down', 'ok', 'back', 'chup', 'chdown', 'red', 'blue', 'info', 'guide', 'list', 'play', 'pause', 'playpause', 'stop', 'search', 'chup', 'red', 'info']);
  assert.deepEqual([m(48), m(57), m(101), m(0, { key: 'ChannelUp' }), m(0, { key: '7' }), m(65), m(82, { ctrlKey: true }), K.map(null)], ['digit:0', 'digit:9', 'digit:5', 'chup', 'digit:7', null, null, null]);
  const target = { tagName: 'INPUT', type: 'text' };
  assert.deepEqual([m(8, { target }), m(53, { target }), m(73, { target }), m(37, { target }), m(10009, { target }), m(65385, { target }), m(65376, { target }), m(40, { target })], [null, null, null, null, 'back', 'back', 'ok', 'down']);
});
test('register survives unknown keys and no tizen', () => {
  delete global.tizen;
  let K = H.fresh(['keys']).keys;
  assert.deepEqual(K.register(), []);
  const reg = [];
  global.tizen = { tvinputdevice: { getSupportedKeys() { throw new Error(); }, registerKey(n) { if (n === 'Search') throw new Error(); reg.push(n); } } };
  K = H.fresh(['keys']).keys;
  assert.equal(K.register().length, K.NAMES.length - 1);
  assert.ok(reg.includes('ColorF0Red'));
  delete global.tizen;
});
