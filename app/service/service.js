/* Home Box IPTV: background service on the TV.
 *
 * Serves the page a phone opens from the QR code, hands playlists to the TV app (long poll) and streams the
 * XMLTV programme guide so the web app never holds the whole file.
 *
 * Runs on Node 4.4 (Tizen 4-5.5) up to Node 20 (Tizen 10): ES5, built-in modules only, ONE file, everything in a
 * function, no __dirname (the Tizen 10 runtime has none).
 * The phone page between the PHONE_PAGE markers is generated from phone.html by tools/inline-phone.js.
 */
(function (hostRequire, hostModule) {
'use strict';

var http = hostRequire('http');
var https = hostRequire('https');
var urlLib = hostRequire('url');
var zlib = hostRequire('zlib');
var os = hostRequire('os');
var crypto = hostRequire('crypto');

var ENV = (typeof process !== 'undefined' && process.env) || {};
var VERSION = '1.0.2';
var PORT_FIRST = 8899, PORT_LAST = 8909;

var MB = 1024 * 1024;
var LIMITS = {
  jsonBody: 256 * 1024,            // rename, remove, add by link
  textBody: 60 * MB,               // playlist file from the phone
  textKeep: 16 * MB,               // a file up to this size is kept until the app has saved it
  tvBody: 16 * MB,                 // channel list / state from the app
  queue: 20,                       // commands waiting for the TV
  wrongKeys: 8, lockMs: 5 * 60 * 1000,
  wrongTotal: 100, pauseMs: 60 * 1000,   // from all addresses together: then a new code and a pause for everybody
  pollMs: 25000,
  redirects: 5,
  idleMs: 20000,                   // no bytes from the remote server
  totalMs: 10 * 60 * 1000,
  epgRaw: 400 * MB, epgUnpacked: 2048 * MB,
  fetchBytes: 60 * MB,
  epgStore: 24 * MB, epgOutput: 12 * MB  /* bytes */,
  exitIdleMs: 10 * 60 * 1000       // the app is gone: stop the service
};
(function () {                     // tests shorten the timers
  try {
    var over = ENV.HB_TEST_LIMITS ? JSON.parse(ENV.HB_TEST_LIMITS) : {};
    Object.keys(over).forEach(function (k) { if (k in LIMITS) LIMITS[k] = over[k]; });
  } catch (e) { /* defaults */ }
})();

var USER_AGENT = 'Mozilla/5.0 (SMART-TV; Linux; Tizen) HomeBoxIPTV/' + VERSION;

/* Node 4 on older sets ships 2016 root certificates: Let's Encrypt and Google roots are missing there.
 * Used only as a second try after a certificate error, still with full verification. */
var EXTRA_CA = [
  // ISRG Root X1
  ['-----BEGIN CERTIFICATE-----',
   'MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw',
   'TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh',
   'cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4',
   'WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu',
   'ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY',
   'MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc',
   'h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+',
   '0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U',
   'A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW',
   'T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH',
   'B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC',
   'B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv',
   'KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn',
   'OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn',
   'jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw',
   'qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI',
   'rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV',
   'HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq',
   'hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL',
   'ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ',
   '3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK',
   'NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5',
   'ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur',
   'TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC',
   'jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc',
   'oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq',
   '4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA',
   'mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d',
   'emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=',
   '-----END CERTIFICATE-----'].join('\n'),
  // ISRG Root X2
  ['-----BEGIN CERTIFICATE-----',
   'MIICGzCCAaGgAwIBAgIQQdKd0XLq7qeAwSxs6S+HUjAKBggqhkjOPQQDAzBPMQsw',
   'CQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJuZXQgU2VjdXJpdHkgUmVzZWFyY2gg',
   'R3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBYMjAeFw0yMDA5MDQwMDAwMDBaFw00',
   'MDA5MTcxNjAwMDBaME8xCzAJBgNVBAYTAlVTMSkwJwYDVQQKEyBJbnRlcm5ldCBT',
   'ZWN1cml0eSBSZXNlYXJjaCBHcm91cDEVMBMGA1UEAxMMSVNSRyBSb290IFgyMHYw',
   'EAYHKoZIzj0CAQYFK4EEACIDYgAEzZvVn4CDCuwJSvMWSj5cz3es3mcFDR0HttwW',
   '+1qLFNvicWDEukWVEYmO6gbf9yoWHKS5xcUy4APgHoIYOIvXRdgKam7mAHf7AlF9',
   'ItgKbppbd9/w+kHsOdx1ymgHDB/qo0IwQDAOBgNVHQ8BAf8EBAMCAQYwDwYDVR0T',
   'AQH/BAUwAwEB/zAdBgNVHQ4EFgQUfEKWrt5LSDv6kviejM9ti6lyN5UwCgYIKoZI',
   'zj0EAwMDaAAwZQIwe3lORlCEwkSHRhtFcP9Ymd70/aTSVaYgLXTWNLxBo1BfASdW',
   'tL4ndQavEi51mI38AjEAi/V3bNTIZargCyzuFJ0nN6T5U6VR5CmD1/iQMVtCnwr1',
   '/q4AaOeMSQ+2b1tbFfLn',
   '-----END CERTIFICATE-----'].join('\n'),
  // GTS Root R1
  ['-----BEGIN CERTIFICATE-----',
   'MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQsw',
   'CQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEU',
   'MBIGA1UEAxMLR1RTIFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAw',
   'MDAwWjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZp',
   'Y2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjEwggIiMA0GCSqGSIb3DQEBAQUA',
   'A4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreVp0A8of2C+X0yBoJx9vaMf/vo',
   '27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4IyfLpLGcY9vXmX7w',
   'Cl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/SCYe7zUjw',
   'TcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl',
   'qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaH',
   'szVsrBhQf4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8',
   'Y/kB+Xj9e1x3+naH+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmk',
   'MiVOKvFlRNACzqrOSbTqn3yDsEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92',
   'wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97PtbfkSIS5r762DL8EGMUUXLeXdYWk70p',
   'aDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmxlbCluQ0WEdrHbEg8QOB+DVrN',
   'VjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACYPTrIrnqYNxgFlQID',
   'AQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4E',
   'FgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb',
   'C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEe',
   'QkEzCzc9zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuy',
   'h6f88/qBVRRiClmpIgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM4',
   '7HLwEXWdyzRSjeZ2axfG34arJ45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8J',
   'ZgfIPxz88NtFMN9iiMG1D53Dn0reWVlHxYciNuaCp+0KueIHoI17eko8cdLiA6Ef',
   'MgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/bal8xa5meLMFrUKTX5hgUvYU/',
   'Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAbd03OIozUhfJFfbdT',
   '6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLsQBqvFAnZ',
   '0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm',
   '2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bb',
   'bP6MvPJwNQzcmRk13NfIRmPVNnGuV/u3gm3c',
   '-----END CERTIFICATE-----'].join('\n'),
  // GTS Root R4
  ['-----BEGIN CERTIFICATE-----',
   'MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD',
   'VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG',
   'A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw',
   'WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz',
   'IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi',
   'AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi',
   'QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR',
   'HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW',
   'BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D',
   '9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8',
   'p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD',
   '-----END CERTIFICATE-----'].join('\n')
];

/*PHONE_PAGE_BEGIN*/
var PHONE_PAGE = [
  "<!DOCTYPE html>\n",
  "<html lang=\"ru\">\n",
  "<head>\n",
  "<meta charset=\"utf-8\">\n",
  "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n",
  "<meta name=\"theme-color\" content=\"#1d1426\">\n",
  "<meta name=\"format-detection\" content=\"telephone=no\">\n",
  "<title>Home Box IPTV</title>\n",
  "<link rel=\"icon\" href=\"data:,\">\n",
  "<style>\n",
  ":root{--room:#1d1426;--panel:#2a1e36;--raised:#3a2b49;--line:#4b3a5c;--text:#f6eefb;--muted:#b9a7c7;--lamp:#ffb14a;--focus:#fff3df;--heart:#ff6b7d}\n",
  "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}\n",
  "html{-webkit-text-size-adjust:100%;background:var(--room)}\n",
  "body{margin:0;background:var(--room);color:var(--text);font:17px/1.45 -apple-system,\"SamsungOne\",Roboto,\"Segoe UI\",sans-serif;min-height:100vh}\n",
  "[hidden]{display:none!important}\n",
  ".page{max-width:520px;margin:0 auto;padding:14px 20px 40px;padding-top:calc(14px + env(safe-area-inset-top));padding-bottom:calc(40px + env(safe-area-inset-bottom))}\n",
  "button,input,textarea{font:inherit;color:inherit;margin:0}\n",
  "button{padding:0;border:0;background:none;cursor:pointer;touch-action:manipulation}\n",
  "button:focus-visible,.file:focus-within{outline:3px solid var(--lamp);outline-offset:2px}\n",
  "header{display:flex;align-items:center;justify-content:space-between;height:44px}\n",
  ".brand{font-weight:700;font-size:18px;letter-spacing:-.01em}\n",
  "#lang{color:var(--muted);min-width:44px;height:44px;text-align:right;font-size:15px}\n",
  "\n",
  "/* the TV: a lit window in a dark room */\n",
  ".tv{position:relative;margin:8px 0 34px}\n",
  ".screen{position:relative;overflow:hidden;min-height:168px;padding:22px 22px 24px;border-radius:14px;background:var(--panel);border:2px solid var(--line);display:flex;flex-direction:column;justify-content:flex-end;transition:border-color .4s,box-shadow .4s}\n",
  ".tv:after{content:\"\";position:absolute;left:50%;bottom:-12px;width:96px;height:4px;margin-left:-48px;border-radius:2px;background:var(--line)}\n",
  ".tv.lit .screen{border-color:#8d6a4b;box-shadow:0 0 44px rgba(255,177,74,.15)}\n",
  ".tv.done .screen{border-color:var(--lamp);box-shadow:0 0 64px rgba(255,177,74,.32)}\n",
  ".tv.bad .screen{border-color:var(--heart)}\n",
  ".big{font-size:26px;line-height:1.18;font-weight:700;letter-spacing:-.015em;overflow-wrap:break-word}\n",
  ".tv.done .big{font-size:38px;color:var(--lamp)}\n",
  ".small{margin-top:8px;color:var(--muted);overflow-wrap:break-word}\n",
  ".bar{position:absolute;left:0;right:0;bottom:0;height:5px;background:var(--raised);overflow:hidden}\n",
  ".bar i{display:block;height:100%;width:100%;background:var(--lamp);transform-origin:0 50%;transform:scaleX(0);transition:transform .2s}\n",
  ".bar.run i{width:40%;transform:none;animation:run 1.3s ease-in-out infinite}\n",
  "@keyframes run{from{transform:translateX(-100%)}to{transform:translateX(250%)}}\n",
  "\n",
  ".tabs{display:flex;background:var(--panel);border-radius:14px;padding:4px;margin-bottom:18px}\n",
  ".tabs button{flex:1;height:46px;border-radius:11px;color:var(--muted);font-weight:600}\n",
  ".tabs button[aria-selected=true]{background:var(--raised);color:var(--text)}\n",
  ".field{display:block;margin-bottom:14px}\n",
  ".field span{display:block;margin-bottom:6px;color:var(--muted);font-size:15px}\n",
  ".field input,.field textarea{display:block;width:100%;min-height:56px;padding:14px 16px;border-radius:12px;border:2px solid var(--line);background:var(--panel);outline:0;-webkit-appearance:none;appearance:none}\n",
  ".field textarea{resize:none;height:112px;line-height:1.4;overflow-wrap:break-word}\n",
  ".field input:focus,.field textarea:focus{border-color:var(--lamp)}\n",
  "::placeholder{color:#8f7ea0;opacity:1}\n",
  ".hint{margin:-4px 0 14px;font-size:15px;color:var(--muted);overflow-wrap:break-word}\n",
  ".hint:empty{display:none}\n",
  ".hint.good{color:var(--lamp)}\n",
  ".hint.wrong{color:var(--heart)}\n",
  ".main{display:block;width:100%;min-height:60px;padding:12px 16px;border-radius:14px;background:var(--focus);color:var(--room);font-weight:700;font-size:18px}\n",
  ".main:active{transform:scale(.985)}\n",
  ".main:disabled{background:var(--raised);color:var(--muted)}\n",
  ".more{display:block;width:100%;min-height:48px;margin:0 0 6px;text-align:left;color:var(--muted);font-size:16px}\n",
  ".more b{font-weight:400}\n",
  ".more b:after{content:\"\";display:inline-block;width:8px;height:8px;margin:0 4px 3px 12px;border:solid var(--lamp);border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .2s}\n",
  ".more[aria-expanded=true] b:after{transform:translateY(4px) rotate(225deg)}\n",
  ".file{display:flex;flex-direction:column;justify-content:center;min-height:128px;margin-bottom:14px;padding:18px;border-radius:14px;border:2px dashed var(--line);background:var(--panel);text-align:center;position:relative;overflow-wrap:anywhere}\n",
  ".file input{position:absolute;top:0;left:0;width:100%;height:100%;opacity:0}\n",
  ".file strong{font-size:18px}\n",
  ".file span{color:var(--muted);font-size:15px;margin-top:4px}\n",
  "\n",
  "h2{font-size:20px;margin:38px 0 4px;letter-spacing:-.01em}\n",
  ".item{padding:14px 0 10px;border-bottom:1px solid var(--line)}\n",
  ".item:last-child{border-bottom:0}\n",
  ".item .name{font-weight:600;overflow-wrap:break-word}\n",
  ".item .about{color:var(--muted);font-size:15px;overflow-wrap:break-word}\n",
  ".acts{display:flex;margin-top:4px}\n",
  ".acts button{min-height:44px;margin-right:24px;color:var(--muted);font-size:16px}\n",
  ".acts .go{color:var(--text);font-weight:600}\n",
  ".acts .del{color:var(--heart);font-weight:600}\n",
  ".item input{width:100%;height:52px;margin-top:4px;padding:0 14px;border-radius:12px;border:2px solid var(--lamp);background:var(--panel);outline:0}\n",
  "\n",
  ".gate h1{font-size:30px;line-height:1.15;letter-spacing:-.02em;margin:48px 0 12px}\n",
  ".gate p{margin:0 0 26px;color:var(--muted)}\n",
  ".gate input{text-align:center;font-size:32px;letter-spacing:.24em;padding-left:.24em;height:76px;font-weight:600;font-variant-numeric:tabular-nums}\n",
  "/* short phones: the send button stays in sight */\n",
  "@media (max-height:720px){\n",
  ".page{padding-top:calc(4px + env(safe-area-inset-top))}\n",
  ".tv{margin:2px 0 24px}\n",
  ".screen{min-height:96px;padding:12px 16px 14px}\n",
  ".big{font-size:21px}.tv.done .big{font-size:28px}\n",
  ".small{margin-top:4px;font-size:15px;line-height:1.35}\n",
  ".tabs{margin-bottom:10px}.tabs button{height:42px}\n",
  ".field{margin-bottom:8px}.field span{margin-bottom:3px;font-size:14px}\n",
  ".field input{min-height:46px;padding:9px 14px}.field textarea{height:92px;padding:10px 14px}\n",
  ".hint{margin:0 0 6px;font-size:14px;line-height:1.3}\n",
  ".more{min-height:40px;margin-bottom:2px}\n",
  ".main{min-height:52px;padding:8px 16px}\n",
  ".gate h1{margin-top:20px}\n",
  ".gate .field input{min-height:64px;height:64px}\n",
  "}\n",
  "@media (prefers-reduced-motion:reduce){*{transition:none!important}.bar.run i{animation-duration:4s}}\n",
  "</style>\n",
  "</head>\n",
  "<body>\n",
  "<div class=\"page\">\n",
  "  <header><div class=\"brand\">Home Box IPTV</div><button id=\"lang\" type=\"button\"></button></header>\n",
  "\n",
  "  <main id=\"gate\" class=\"gate\" hidden>\n",
  "    <h1 id=\"gateTitle\"></h1>\n",
  "    <p id=\"gateText\"></p>\n",
  "    <form id=\"gateForm\" novalidate>\n",
  "      <label class=\"field\"><span data-t=\"code\"></span><input id=\"code\" inputmode=\"numeric\" pattern=\"[0-9]*\" maxlength=\"6\" autocomplete=\"off\"></label>\n",
  "      <button class=\"main\" type=\"submit\" data-t=\"enter\"></button>\n",
  "    </form>\n",
  "  </main>\n",
  "\n",
  "  <main id=\"app\" hidden>\n",
  "    <div class=\"tv\" id=\"tv\"><div class=\"screen\" role=\"status\" aria-live=\"polite\">\n",
  "      <div class=\"big\" id=\"big\"></div><div class=\"small\" id=\"small\"></div>\n",
  "      <div class=\"bar\" id=\"bar\" hidden><i id=\"barFill\"></i></div>\n",
  "    </div></div>\n",
  "\n",
  "    <div class=\"tabs\" role=\"tablist\">\n",
  "      <button type=\"button\" role=\"tab\" id=\"tab-link\" data-tab=\"link\" data-t=\"tabLink\"></button>\n",
  "      <button type=\"button\" role=\"tab\" id=\"tab-login\" data-tab=\"login\" data-t=\"tabLogin\"></button>\n",
  "      <button type=\"button\" role=\"tab\" id=\"tab-file\" data-tab=\"file\" data-t=\"tabFile\"></button>\n",
  "    </div>\n",
  "\n",
  "    <form id=\"form\" novalidate>\n",
  "      <section data-panel=\"link\" role=\"tabpanel\" aria-labelledby=\"tab-link\">\n",
  "        <label class=\"field\"><span data-t=\"linkLabel\"></span>\n",
  "          <textarea id=\"url\" data-p=\"linkPlace\" autocapitalize=\"off\" autocorrect=\"off\" autocomplete=\"off\" spellcheck=\"false\"></textarea></label>\n",
  "        <p class=\"hint\" id=\"urlHint\"></p>\n",
  "      </section>\n",
  "      <section data-panel=\"login\" role=\"tabpanel\" aria-labelledby=\"tab-login\" hidden>\n",
  "        <label class=\"field\"><span data-t=\"server\"></span><input id=\"server\" type=\"text\" inputmode=\"url\" placeholder=\"http://tv.example.com:8080\" autocapitalize=\"off\" autocorrect=\"off\" autocomplete=\"off\" spellcheck=\"false\"></label>\n",
  "        <label class=\"field\"><span data-t=\"user\"></span><input id=\"user\" type=\"text\" autocapitalize=\"off\" autocorrect=\"off\" autocomplete=\"off\" spellcheck=\"false\"></label>\n",
  "        <label class=\"field\"><span data-t=\"pass\"></span><input id=\"pass\" type=\"text\" autocapitalize=\"off\" autocorrect=\"off\" autocomplete=\"off\" spellcheck=\"false\"></label>\n",
  "        <p class=\"hint\" id=\"loginHint\"></p>\n",
  "      </section>\n",
  "      <section data-panel=\"file\" role=\"tabpanel\" aria-labelledby=\"tab-file\" hidden>\n",
  "        <label class=\"file\"><strong id=\"fileName\"></strong><span id=\"fileInfo\"></span><input id=\"file\" type=\"file\"></label>\n",
  "        <p class=\"hint\" id=\"fileHint\"></p>\n",
  "      </section>\n",
  "      <button type=\"button\" class=\"more\" id=\"more\" aria-expanded=\"false\" aria-controls=\"extra\"><b data-t=\"more\"></b></button>\n",
  "      <div id=\"extra\" hidden>\n",
  "        <label class=\"field\"><span data-t=\"name\"></span><input id=\"name\" type=\"text\" maxlength=\"80\" data-p=\"namePlace\" autocomplete=\"off\"></label>\n",
  "        <label class=\"field\" id=\"epgField\"><span data-t=\"epg\"></span><input id=\"epg\" type=\"text\" inputmode=\"url\" data-p=\"epgPlace\" autocapitalize=\"off\" autocorrect=\"off\" autocomplete=\"off\" spellcheck=\"false\"></label>\n",
  "      </div>\n",
  "      <button class=\"main\" id=\"send\" type=\"submit\" data-t=\"send\"></button>\n",
  "    </form>\n",
  "\n",
  "    <section id=\"listBox\" hidden><h2 data-t=\"onTv\"></h2><div id=\"list\"></div></section>\n",
  "  </main>\n",
  "</div>\n",
  "<script>\n",
  "(function () {\n",
  "'use strict';\n",
  "/*SHARED*/\n",
  "\n",
  "var TEXT = {\n",
  "ru: {\n",
  "  other: 'English', code: 'Код с экрана телевизора', enter: 'Продолжить',\n",
  "  gateTitle: 'Введите код с телевизора', gateText: 'Шесть цифр рядом с QR-кодом. Или наведите камеру на QR-код, тогда вводить ничего не нужно.',\n",
  "  oldTitle: 'Код больше не подходит', oldText: 'Телевизор выдаёт новый код при каждом запуске. Отсканируйте QR-код на экране ещё раз или введите новые цифры.',\n",
  "  lockTitle: 'Слишком много попыток', lockText: 'Подождите {n} мин и отсканируйте QR-код на телевизоре ещё раз.',\n",
  "  tabLink: 'Ссылка', tabLogin: 'Логин', tabFile: 'Файл',\n",
  "  linkLabel: 'Ссылка на плейлист', linkPlace: 'Вставьте ссылку или всё сообщение от провайдера',\n",
  "  server: 'Адрес сервера', user: 'Логин', pass: 'Пароль',\n",
  "  more: 'Название и программа передач', name: 'Название плейлиста', namePlace: 'Например, Домашний', epg: 'Ссылка на программу передач', epgPlace: 'Обычно не нужна',\n",
  "  send: 'Отправить на телевизор', sending: 'Отправляем…',\n",
  "  onTv: 'Плейлисты на телевизоре', rename: 'Переименовать', remove: 'Удалить', save: 'Сохранить', cancel: 'Отмена',\n",
  "  sure: 'Удалить с телевизора?', fromFile: 'из файла',\n",
  "  find: 'Ищем телевизор', findSub: 'Это займёт пару секунд',\n",
  "  ready: 'Телевизор на связи', readySub: 'Каналы появятся на нём сразу после отправки',\n",
  "  off: 'Откройте Home Box IPTV на телевизоре', offSub: 'Приложение сейчас закрыто',\n",
  "  offWait: 'Плейлист ждёт. Каналы загрузятся, как только приложение откроется.',\n",
  "  lost: 'Нет связи с телевизором', lostSub: 'Телефон и телевизор должны быть в одной сети Wi-Fi, а приложение на телевизоре открыто',\n",
  "  up: 'Передаём на телевизор', load: 'Телевизор загружает каналы', loadSub: 'Большой плейлист может занять до минуты',\n",
  "  done: 'Готово, уже на телевизоре',\n",
  "  gotLink: 'Нашли ссылку: {h}', gotLogin: 'Нашли логин для {h}', noLink: 'В этом тексте нет ссылки',\n",
  "  gotText: 'Это сам плейлист, отправим его целиком', filled: 'Заполнили из вашего сообщения. Проверьте и отправляйте.',\n",
  "  needLink: 'Вставьте ссылку на плейлист', needLogin: 'Заполните адрес, логин и пароль', badServer: 'Проверьте адрес сервера', needFile: 'Выберите файл плейлиста',\n",
  "  pick: 'Выбрать файл', pickSub: 'M3U или M3U8, до 60 МБ', pickOther: 'Нажмите, чтобы выбрать другой',\n",
  "  notM3u: 'Это не плейлист: внутри нет списка каналов M3U', tooBig: 'Файл больше 60 МБ, телевизор его не примет', emptyFile: 'Файл пустой',\n",
  "  errors: {\n",
  "    NET: ['Сервер не отвечает', 'Проверьте адрес в ссылке и интернет на телевизоре'],\n",
  "    TLS: ['Сервер не прошёл проверку', 'У сервера проблема с сертификатом. Попробуйте ссылку, которая начинается с http://'],\n",
  "    TIMEOUT: ['Сервер отвечает слишком долго', 'Попробуйте отправить ещё раз чуть позже'],\n",
  "    HTTP_401: ['Сервер не принял логин', 'Проверьте логин и пароль: важны большие и маленькие буквы'],\n",
  "    HTTP_403: ['Сервер запретил доступ', 'Возможно, закончилась подписка или ссылка открыта на другом устройстве'],\n",
  "    HTTP_404: ['По ссылке ничего нет', 'Скопируйте ссылку ещё раз целиком'],\n",
  "    HTTP: ['Сервер ответил ошибкой {n}', 'Попробуйте позже или спросите провайдера'],\n",
  "    EMPTY: ['Плейлист пустой', 'В нём нет ни одного канала'],\n",
  "    NOT_M3U: ['Это не плейлист', 'По ссылке открывается что-то другое. Нужна ссылка на M3U'],\n",
  "    CANCELLED: ['Загрузку отменили', 'Её остановили на телевизоре. Можно отправить ещё раз'],\n",
  "    INTERRUPTED: ['Плейлист не дошёл', 'Приложение на телевизоре перезапустилось. Отправьте ещё раз'],\n",
  "    FILE_NOT_M3U: ['Телевизор не понял файл', 'В нём нет списка каналов M3U. Выберите другой файл'],\n",
  "    FILE_EMPTY: ['В файле нет каналов', 'Выберите другой файл'],\n",
  "    REPLACED: ['Файл заменён', 'Телевизор получит последний отправленный файл'],\n",
  "    TOO_BIG: ['Плейлист слишком большой', 'Телевизор принимает до 60 МБ'],\n",
  "    BUSY: ['Телевизор занят', 'Подождите минуту и отправьте ещё раз'],\n",
  "    OTHER: ['Не получилось добавить', 'Проверьте ссылку и попробуйте ещё раз']\n",
  "  }\n",
  "},\n",
  "en: {\n",
  "  other: 'Русский', code: 'Code from the TV screen', enter: 'Continue',\n",
  "  gateTitle: 'Enter the code from the TV', gateText: 'Six digits next to the QR code. Or point your camera at the QR code and skip typing.',\n",
  "  oldTitle: 'This code no longer works', oldText: 'The TV makes a new code every time it starts. Scan the QR code on the screen again or type the new digits.',\n",
  "  lockTitle: 'Too many attempts', lockText: 'Wait {n} min, then scan the QR code on the TV again.',\n",
  "  tabLink: 'Link', tabLogin: 'Login', tabFile: 'File',\n",
  "  linkLabel: 'Playlist link', linkPlace: 'Paste the link or the whole message from your provider',\n",
  "  server: 'Server address', user: 'Username', pass: 'Password',\n",
  "  more: 'Name and TV guide', name: 'Playlist name', namePlace: 'For example, Home', epg: 'TV guide link', epgPlace: 'Usually not needed',\n",
  "  send: 'Send to TV', sending: 'Sending…',\n",
  "  onTv: 'Playlists on the TV', rename: 'Rename', remove: 'Delete', save: 'Save', cancel: 'Cancel',\n",
  "  sure: 'Delete from the TV?', fromFile: 'from a file',\n",
  "  find: 'Looking for the TV', findSub: 'This takes a couple of seconds',\n",
  "  ready: 'TV connected', readySub: 'Channels show up there right after you send',\n",
  "  off: 'Open Home Box IPTV on the TV', offSub: 'The app is closed right now',\n",
  "  offWait: 'Your playlist is waiting. Channels load as soon as the app opens.',\n",
  "  lost: 'Can’t reach the TV', lostSub: 'The phone and the TV must be on the same Wi-Fi, with the app open on the TV',\n",
  "  up: 'Sending to the TV', load: 'The TV is loading channels', loadSub: 'A large playlist can take up to a minute',\n",
  "  done: 'Done, ready on your TV',\n",
  "  gotLink: 'Found a link: {h}', gotLogin: 'Found a login for {h}', noLink: 'There is no link in this text',\n",
  "  gotText: 'This is the playlist itself, we will send all of it', filled: 'Filled in from your message. Check it and send.',\n",
  "  needLink: 'Paste a playlist link', needLogin: 'Fill in the address, username and password', badServer: 'Check the server address', needFile: 'Choose a playlist file',\n",
  "  pick: 'Choose a file', pickSub: 'M3U or M3U8, up to 60 MB', pickOther: 'Tap to choose another',\n",
  "  notM3u: 'This is not a playlist: there is no M3U channel list inside', tooBig: 'The file is over 60 MB, the TV can’t take it', emptyFile: 'The file is empty',\n",
  "  errors: {\n",
  "    NET: ['The server doesn’t answer', 'Check the address in the link and the TV’s internet connection'],\n",
  "    TLS: ['The server failed a security check', 'Its certificate has a problem. Try a link that starts with http://'],\n",
  "    TIMEOUT: ['The server is too slow', 'Try sending again a little later'],\n",
  "    HTTP_401: ['The server refused the login', 'Check the username and password, including upper and lower case'],\n",
  "    HTTP_403: ['The server denied access', 'The subscription may have ended, or the link is in use on another device'],\n",
  "    HTTP_404: ['Nothing at this link', 'Copy the whole link again'],\n",
  "    HTTP: ['The server returned error {n}', 'Try later or ask your provider'],\n",
  "    EMPTY: ['The playlist is empty', 'It has no channels'],\n",
  "    NOT_M3U: ['This is not a playlist', 'The link opens something else. You need a link to an M3U file'],\n",
  "    CANCELLED: ['Loading was cancelled', 'Someone stopped it on the TV. You can send it again'],\n",
  "    INTERRUPTED: ['The playlist didn’t arrive', 'The app on the TV restarted. Send it again'],\n",
  "    FILE_NOT_M3U: ['The TV couldn’t read the file', 'It has no M3U channel list. Choose another file'],\n",
  "    FILE_EMPTY: ['The file has no channels', 'Choose another file'],\n",
  "    REPLACED: ['File replaced', 'The TV will get the last file you sent'],\n",
  "    TOO_BIG: ['The playlist is too large', 'The TV accepts up to 60 MB'],\n",
  "    BUSY: ['The TV is busy', 'Wait a minute and send again'],\n",
  "    OTHER: ['Couldn’t add the playlist', 'Check the link and try again']\n",
  "  }\n",
  "}};\n",
  "\n",
  "var MAX_FILE = 60 * 1024 * 1024;\n",
  "var $ = function (id) { return document.getElementById(id); };\n",
  "var lang = 'en', T, key = '', tab = 'link', gateMode = '';\n",
  "var pending = 0, sending = false, view = { s: 'find' }, tvOn = true, misses = 0, timer = 0, stateBusy = false;\n",
  "var fromFile = false, unknown = 0;     // about the pending playlist\n",
  "var fileText = null, listShown = '', editing = false;\n",
  "\n",
  "function saved(name, value) {\n",
  "  try {\n",
  "    if (value === undefined) return localStorage.getItem('hb.' + name);\n",
  "    if (value === null) localStorage.removeItem('hb.' + name); else localStorage.setItem('hb.' + name, value);\n",
  "    return true;\n",
  "  } catch (e) { return null; }\n",
  "}\n",
  "function fill(s, k, v) { return s.split('{' + k + '}').join(v); }\n",
  "function number(n) { return String(n).replace(/\\B(?=(\\d{3})+$)/g, '\\u00a0'); }\n",
  "function channels(n) {\n",
  "  if (lang === 'en') return number(n) + (n === 1 ? ' channel' : ' channels');\n",
  "  var a = n % 10, b = n % 100;\n",
  "  return number(n) + ' ' + (a === 1 && b !== 11 ? 'канал' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'канала' : 'каналов');\n",
  "}\n",
  "function host(url) { return url.replace(/^https?:\\/\\/(?:[^\\/@]*@)?(?:www\\.)?/i, '').split(/[\\/?#:]/)[0]; }\n",
  "function isPlaylist(text) { return /#EXTM3U|#EXTINF/i.test(text.slice(0, 65536)); }\n",
  "\n",
  "// ---- requests\n",
  "\n",
  "function api(method, path, body, done, type, onUpload) {\n",
  "  var x = new XMLHttpRequest();\n",
  "  x.open(method, '/api/' + path, true);\n",
  "  x.setRequestHeader('X-Key', key);\n",
  "  if (body !== null) x.setRequestHeader('Content-Type', type || 'application/json');\n",
  "  x.timeout = onUpload ? 600000 : 10000;\n",
  "  if (onUpload && x.upload) x.upload.onprogress = function (e) { if (e.lengthComputable) onUpload(e.loaded / e.total); };\n",
  "  x.onload = function () {\n",
  "    var data = {};\n",
  "    try { data = JSON.parse(x.responseText); } catch (e) { data = { code: 'OTHER' }; }\n",
  "    if (x.status === 401 || x.status === 429) {\n",
  "      if (x.status === 401) saved('key', null);\n",
  "      gate(x.status === 429 ? 'lock' : 'old', data.minutes);\n",
  "      return done('GATE');\n",
  "    }\n",
  "    done(x.status === 200 ? null : data.code || 'OTHER', data);\n",
  "  };\n",
  "  x.onerror = x.ontimeout = function () { done('LOST'); };\n",
  "  x.send(body);\n",
  "}\n",
  "\n",
  "// ---- code screen\n",
  "\n",
  "var gateMinutes = 5;\n",
  "function gate(mode, minutes) {\n",
  "  gateMode = mode;\n",
  "  gateMinutes = minutes || gateMinutes;\n",
  "  clearTimeout(timer);\n",
  "  busy(false);                                      // `pending` stays: with the new code we ask what became of it\n",
  "  $('app').hidden = true;\n",
  "  $('gate').hidden = false;\n",
  "  $('gateTitle').textContent = T[mode + 'Title'];\n",
  "  $('gateText').textContent = fill(T[mode + 'Text'], 'n', gateMinutes);\n",
  "  $('code').value = '';\n",
  "}\n",
  "$('code').addEventListener('input', function () {\n",
  "  this.value = this.value.replace(/\\D/g, '').slice(0, 6);\n",
  "  if (this.value.length === 6) enter();\n",
  "});\n",
  "$('gateForm').addEventListener('submit', function (e) { e.preventDefault(); enter(); });\n",
  "function enter() {\n",
  "  var v = $('code').value;\n",
  "  if (v.length !== 6) return $('code').focus();\n",
  "  $('code').blur();\n",
  "  key = v;\n",
  "  open();\n",
  "}\n",
  "\n",
  "// ---- the TV window\n",
  "\n",
  "function show(s, a, b) { view = { s: s, a: a, b: b }; draw(); }\n",
  "function draw() {\n",
  "  var s = view.s, tv = $('tv'), big = '', small = '', cls = '', run = false, part = null;\n",
  "  if (s === 'find') { big = T.find; small = T.findSub; run = true; }\n",
  "  if (s === 'ready') { big = tvOn ? T.ready : T.off; small = tvOn ? T.readySub : T.offSub; cls = tvOn ? 'lit' : ''; }\n",
  "  if (s === 'lost') { big = T.lost; small = T.lostSub; cls = 'bad'; }\n",
  "  if (s === 'up') { big = T.up; small = view.a ? Math.round(view.a * 100) + '%' : ''; part = view.a || 0; cls = 'lit'; }\n",
  "  if (s === 'load') { big = tvOn ? T.load : T.off; small = tvOn ? T.loadSub : T.offWait; run = tvOn; cls = tvOn ? 'lit' : ''; }\n",
  "  if (s === 'done') { big = channels(view.a); small = T.done; cls = 'done'; }\n",
  "  if (s === 'bad') {\n",
  "    var http = /^HTTP_(\\d+)$/.exec(view.a);\n",
  "    var e = view.b && T.errors['FILE_' + view.a] || T.errors[view.a] || (http ? T.errors.HTTP : T.errors.OTHER);\n",
  "    big = http ? fill(e[0], 'n', http[1]) : e[0]; small = e[1]; cls = 'bad';\n",
  "  }\n",
  "  tv.className = 'tv ' + cls;\n",
  "  if ($('big').textContent !== big) $('big').textContent = big;\n",
  "  if ($('small').textContent !== small) $('small').textContent = small;\n",
  "  $('bar').hidden = !run && part === null;\n",
  "  $('bar').className = run ? 'bar run' : 'bar';\n",
  "  $('barFill').style.transform = part === null ? '' : 'scaleX(' + part + ')';\n",
  "}\n",
  "\n",
  "function busy(on) {\n",
  "  sending = on;\n",
  "  $('send').disabled = on;\n",
  "  $('send').textContent = on ? T.sending : T.send;\n",
  "}\n",
  "\n",
  "function poll(first) {\n",
  "  clearTimeout(timer);\n",
  "  if (stateBusy) return;\n",
  "  stateBusy = true;\n",
  "  api('GET', 'state?' + (pending ? 'id=' + pending : '') + (first ? '&hello=1' : ''), null, function (err, d) {\n",
  "    stateBusy = false;\n",
  "    if (err === 'GATE') return;\n",
  "    if (err) {\n",
  "      misses += 1;\n",
  "      if (misses >= 2 && view.s !== 'up') show('lost');\n",
  "    } else {\n",
  "      misses = 0;\n",
  "      tvOn = d.tv;\n",
  "      $('gate').hidden = true;\n",
  "      $('app').hidden = false;\n",
  "      saved('key', key);\n",
  "      if (pending && d.addId === pending && d.status === 'ok') { pending = 0; success(d.count); }\n",
  "      else if (pending && d.addId === pending && d.status === 'error') { pending = 0; busy(false); show('bad', d.code || 'OTHER', fromFile); }\n",
  "      else if (pending && d.addId !== pending && (unknown += d.tv ? 5 : 1) > 10) {   // the TV knows nothing about it, and had time to say so\n",
  "        pending = 0; busy(false); show('bad', 'INTERRUPTED');\n",
  "      }\n",
  "      else if (pending) { if (d.addId === pending) unknown = 0; show('load'); }\n",
  "      else if (!sending && /^(find|lost|ready)$/.test(view.s)) show('ready');\n",
  "      list(d.playlists);\n",
  "    }\n",
  "    timer = setTimeout(poll, pending ? 1000 : err ? 2500 : document.hidden ? 15000 : 4000);\n",
  "  });\n",
  "}\n",
  "\n",
  "function success(count) {\n",
  "  busy(false);\n",
  "  show('done', count);\n",
  "  $('form').reset();\n",
  "  fileText = null;\n",
  "  $('extra').hidden = true;\n",
  "  $('more').setAttribute('aria-expanded', 'false');\n",
  "  hint('urlHint'); hint('loginHint'); hint('fileHint');\n",
  "  drawFile();\n",
  "}\n",
  "\n",
  "// ---- form\n",
  "\n",
  "function hint(id, text, cls) { $(id).textContent = text || ''; $(id).className = 'hint ' + (cls || ''); }\n",
  "\n",
  "function choose(next) {\n",
  "  tab = next;\n",
  "  ['link', 'login', 'file'].forEach(function (n) {\n",
  "    $('tab-' + n).setAttribute('aria-selected', n === next ? 'true' : 'false');\n",
  "    document.querySelector('[data-panel=' + n + ']').hidden = n !== next;\n",
  "  });\n",
  "}\n",
  "['link', 'login', 'file'].forEach(function (n) { $('tab-' + n).addEventListener('click', function () { choose(n); }); });\n",
  "\n",
  "function forget() { if (view.s === 'bad' || view.s === 'done') show('ready'); }   // a new attempt: the old result goes\n",
  "\n",
  "function readLink() {\n",
  "  var raw = $('url').value;\n",
  "  if (!raw.trim()) return hint('urlHint');\n",
  "  if (isPlaylist(raw)) return hint('urlHint', T.gotText, 'good');\n",
  "  var login = parseXtream(raw, extractUrl);\n",
  "  if (login && !login.link) {                       // \"server / login / password\" message: move to its own tab\n",
  "    $('server').value = login.server; $('user').value = login.user; $('pass').value = login.pass;\n",
  "    $('url').value = '';\n",
  "    hint('urlHint');\n",
  "    choose('login');\n",
  "    return hint('loginHint', T.filled, 'good');\n",
  "  }\n",
  "  var url = extractUrl(raw);\n",
  "  if (url) hint('urlHint', fill(login ? T.gotLogin : T.gotLink, 'h', host(url)), 'good');\n",
  "  else hint('urlHint', T.noLink, '');\n",
  "}\n",
  "$('url').addEventListener('input', function () { forget(); readLink(); });\n",
  "$('url').addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); submit(); } });\n",
  "['server', 'user', 'pass'].forEach(function (id) {\n",
  "  $(id).addEventListener('input', function () {\n",
  "    var login = this.value.length > 20 && parseXtream(this.value, extractUrl);   // the whole message in one field\n",
  "    forget();\n",
  "    hint('loginHint');\n",
  "    if (login) {\n",
  "      $('server').value = login.server; $('user').value = login.user; $('pass').value = login.pass;\n",
  "      hint('loginHint', T.filled, 'good');\n",
  "    }\n",
  "  });\n",
  "});\n",
  "\n",
  "$('more').addEventListener('click', function () {\n",
  "  $('extra').hidden = !$('extra').hidden;\n",
  "  this.setAttribute('aria-expanded', $('extra').hidden ? 'false' : 'true');\n",
  "});\n",
  "\n",
  "function drawFile() {\n",
  "  $('fileName').textContent = fileText ? fileText.name : T.pick;\n",
  "  $('fileInfo').textContent = fileText ? T.pickOther : T.pickSub;\n",
  "}\n",
  "$('file').addEventListener('change', function () {\n",
  "  var f = this.files && this.files[0];\n",
  "  if (!f) return;\n",
  "  fileText = null;\n",
  "  forget();\n",
  "  hint('fileHint');\n",
  "  drawFile();\n",
  "  if (f.size > MAX_FILE) return hint('fileHint', T.tooBig, 'wrong');\n",
  "  if (!f.size) return hint('fileHint', T.emptyFile, 'wrong');\n",
  "  var r = new FileReader();\n",
  "  r.onload = function () {\n",
  "    var bytes = new Uint8Array(r.result), text;\n",
  "    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }\n",
  "    catch (e) { text = new TextDecoder('windows-1251').decode(bytes); }          // old Russian playlists\n",
  "    if (!isPlaylist(text)) return hint('fileHint', T.notM3u, 'wrong');\n",
  "    fileText = { name: f.name, text: text };\n",
  "    drawFile();\n",
  "  };\n",
  "  r.onerror = function () { hint('fileHint', T.emptyFile, 'wrong'); };\n",
  "  r.readAsArrayBuffer(f);\n",
  "});\n",
  "\n",
  "function submit() {\n",
  "  if (sending) return;\n",
  "  var name = $('name').value.trim(), epg = $('epg').value.trim(), body, text = null;\n",
  "  if (tab === 'link') {\n",
  "    var raw = $('url').value;\n",
  "    if (isPlaylist(raw)) text = raw;\n",
  "    else {\n",
  "      var url = extractUrl(raw);\n",
  "      if (!url) { hint('urlHint', raw.trim() ? T.noLink : T.needLink, 'wrong'); return $('url').focus(); }\n",
  "      body = { name: name, url: url, epgUrl: epg };\n",
  "    }\n",
  "  } else if (tab === 'login') {\n",
  "    var s = $('server').value.trim(), u = $('user').value.trim(), p = $('pass').value.trim();\n",
  "    if (!s || !u || !p) { hint('loginHint', T.needLogin, 'wrong'); return $(!s ? 'server' : !u ? 'user' : 'pass').focus(); }\n",
  "    if (!extractUrl(s)) { hint('loginHint', T.badServer, 'wrong'); return $('server').focus(); }\n",
  "    body = { name: name, server: s, user: u, pass: p, epgUrl: epg };\n",
  "  } else {\n",
  "    if (!fileText) return hint('fileHint', $('fileHint').textContent || T.needFile, 'wrong');\n",
  "    text = fileText.text;\n",
  "    name = name || fileText.name;\n",
  "  }\n",
  "  if (document.activeElement) document.activeElement.blur();\n",
  "  busy(true);\n",
  "  show('up', 0);\n",
  "  window.scrollTo(0, 0);\n",
  "  function sent(err, d) {\n",
  "    if (err === 'GATE') return busy(false);\n",
  "    if (err === 'LOST') { busy(false); return show('lost'); }\n",
  "    if (err) { busy(false); return show('bad', err, text !== null); }\n",
  "    pending = d.id;\n",
  "    unknown = 0;\n",
  "    fromFile = text !== null;\n",
  "    tvOn = d.tv;\n",
  "    show('load');\n",
  "    poll();\n",
  "  }\n",
  "  if (text !== null) api('POST', 'add?name=' + encodeURIComponent(name), text, sent, 'text/plain;charset=UTF-8', function (part) { if (view.s === 'up') show('up', part); });\n",
  "  else api('POST', 'add', JSON.stringify(body), sent);\n",
  "}\n",
  "$('form').addEventListener('submit', function (e) { e.preventDefault(); submit(); });\n",
  "\n",
  "// ---- playlists on the TV\n",
  "\n",
  "function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }\n",
  "function act(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }\n",
  "\n",
  "function list(items) {\n",
  "  var now = JSON.stringify(items) + lang;\n",
  "  if (editing || now === listShown) return;\n",
  "  listShown = now;\n",
  "  $('listBox').hidden = !items.length;\n",
  "  $('list').textContent = '';\n",
  "  items.forEach(function (p) {\n",
  "    var row = el('div', 'item'), name = el('div', 'name', p.name), acts = el('div', 'acts');\n",
  "    var about = channels(p.count) + ', ' + (p.host || T.fromFile);\n",
  "    var info = el('div', 'about', about);\n",
  "    function rest() {\n",
  "      editing = false;\n",
  "      name.textContent = p.name; info.textContent = about; info.hidden = false;\n",
  "      acts.textContent = '';\n",
  "      acts.appendChild(act(T.rename, '', rename));\n",
  "      acts.appendChild(act(T.remove, '', remove));\n",
  "    }\n",
  "    function send(path, body) {\n",
  "      api('POST', path, JSON.stringify(body), function (err) {\n",
  "        editing = false; listShown = '';\n",
  "        if (err === 'LOST') show('lost');\n",
  "        if (err !== 'GATE') poll();\n",
  "      });\n",
  "    }\n",
  "    function rename() {\n",
  "      if (editing) return;\n",
  "      editing = true;\n",
  "      var input = el('input'); input.type = 'text'; input.maxLength = 80; input.value = p.name; input.setAttribute('aria-label', T.name);\n",
  "      name.textContent = ''; name.appendChild(input); info.hidden = true;\n",
  "      function save() { var v = input.value.trim(); if (!v || v === p.name) return rest(); p.name = v; rest(); editing = true; send('rename', { id: p.id, name: v }); }\n",
  "      input.addEventListener('keydown', function (e) { if (e.keyCode === 13) { e.preventDefault(); save(); } });\n",
  "      acts.textContent = '';\n",
  "      acts.appendChild(act(T.save, 'go', save));\n",
  "      acts.appendChild(act(T.cancel, '', rest));\n",
  "      input.focus();\n",
  "    }\n",
  "    function remove() {\n",
  "      if (editing) return;\n",
  "      editing = true;\n",
  "      info.textContent = T.sure;\n",
  "      acts.textContent = '';\n",
  "      acts.appendChild(act(T.remove, 'del', function () { acts.textContent = ''; send('remove', { id: p.id }); }));\n",
  "      acts.appendChild(act(T.cancel, '', rest));\n",
  "    }\n",
  "    rest();\n",
  "    row.appendChild(name); row.appendChild(info); row.appendChild(acts);\n",
  "    $('list').appendChild(row);\n",
  "  });\n",
  "}\n",
  "\n",
  "// ---- language, start\n",
  "\n",
  "function setLang(next) {\n",
  "  lang = next; T = TEXT[next];\n",
  "  document.documentElement.lang = next;\n",
  "  [].forEach.call(document.querySelectorAll('[data-t]'), function (n) { n.textContent = T[n.getAttribute('data-t')]; });\n",
  "  [].forEach.call(document.querySelectorAll('[data-p]'), function (n) { n.placeholder = T[n.getAttribute('data-p')]; });\n",
  "  $('lang').textContent = T.other;\n",
  "  drawFile(); draw(); busy(sending);\n",
  "  listShown = '';\n",
  "  if (!$('gate').hidden) gate(gateMode);\n",
  "}\n",
  "$('lang').addEventListener('click', function () {\n",
  "  setLang(lang === 'ru' ? 'en' : 'ru');\n",
  "  saved('lang', lang);\n",
  "  hint('urlHint'); hint('loginHint'); hint('fileHint');\n",
  "  if (!$('app').hidden) { readLink(); poll(); }\n",
  "});\n",
  "\n",
  "function open() {\n",
  "  misses = 0;\n",
  "  $('gate').hidden = true;\n",
  "  $('app').hidden = false;\n",
  "  show(pending ? 'load' : 'find');\n",
  "  poll(true);\n",
  "}\n",
  "document.addEventListener('visibilitychange', function () { if (!document.hidden && !$('app').hidden) poll(); });\n",
  "\n",
  "var wanted = saved('lang') || (navigator.languages && navigator.languages[0]) || navigator.language || 'ru';\n",
  "choose('link');\n",
  "setLang(/^(ru|uk|be|kk)/i.test(wanted) ? 'ru' : 'en');\n",
  "var fromQr = /[?&]k=(\\d{6})(?:&|$)/.exec(location.search);\n",
  "key = fromQr ? fromQr[1] : saved('key') || '';\n",
  "if (fromQr && saved('key', key) && history.replaceState) history.replaceState(null, '', '/');   // keep the code out of history\n",
  "if (key) open(); else gate('gate');\n",
  "})();\n",
  "</script>\n",
  "</body>\n",
  "</html>\n",
  "\n"
].join('');
/*PHONE_PAGE_END*/

// ------------------------------------------------------------------ small helpers

function toBuffer(value, encoding) {
  // On Node 4.4 Buffer.from is the inherited TypedArray.from and refuses strings.
  if (Buffer.from && Buffer.from !== Uint8Array.from) return Buffer.from(value, encoding);
  return new Buffer(value, encoding);
}

function dict() { return Object.create(null); }

function trim(s) { return String(s === undefined || s === null ? '' : s).replace(/^\s+|\s+$/g, ''); }

function cut(s, n) { return s.length > n ? s.slice(0, n) : s; }

function codeError(code) { var e = new Error(code); e.code = code; return e; }

function randomKey() {
  var n;
  do { n = crypto.randomBytes(4).readUInt32BE(0); } while (n >= 4294000000);   // no modulo bias
  return ('000000' + (n % 1000000)).slice(-6);
}

function sameKey(a, b) {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < b.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function lanAddress() {
  var all = os.networkInterfaces(), best = null, bestScore = -1;
  Object.keys(all).forEach(function (name) {
    all[name].forEach(function (a) {
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4)) return;
      var score = 1;
      if (/^(eth|en|wlan|wl)/.test(name)) score += 4;
      if (/^(p2p|docker|veth|br-|tun|tap)/.test(name)) score -= 1;
      if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) score += 2;
      if (/^169\.254\./.test(a.address)) score = 0;
      if (score > bestScore) { best = a.address; bestScore = score; }
    });
  });
  return best || '127.0.0.1';
}

// ------------------------------------------------------------------ reading what people paste
// These two functions are also sent to the phone page (see servePage), so the hint on the phone and the
// decision here always agree. They must not use anything from outside.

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

function xtreamBase(server) {
  var url = extractUrl(server);
  if (!url) return '';
  var u = urlLib.parse(url);
  var path = (u.pathname || '').replace(/\/(get|player_api|xmltv)\.php$/i, '').replace(/\/(c|panel_api\.php)?\/*$/i, '');
  return u.protocol + '//' + u.host + path;
}

function xtreamUrls(server, user, pass) {
  var root = xtreamBase(server);
  if (!root || !user || !pass) return null;
  var auth = 'username=' + encodeURIComponent(user) + '&password=' + encodeURIComponent(pass);
  return { url: root + '/get.php?' + auth + '&type=m3u_plus&output=ts', epgUrl: root + '/xmltv.php?' + auth };
}

function hostOf(url) {
  try { return (urlLib.parse(String(url)).hostname || '').replace(/^www\./, ''); } catch (e) { return ''; }
}

// ------------------------------------------------------------------ state

var state = null;

function freshState() {
  return {
    key: ENV.HB_KEY && /^\d{6}$/.test(ENV.HB_KEY) ? ENV.HB_KEY : randomKey(),
    boot: crypto.randomBytes(6).toString('hex'),
    port: 0, server: null,
    // Not from 1: after a restart an old number must never mean a new playlist.
    nextId: (crypto.randomBytes(4).readUInt32BE(0) % 1000000000 + 1) * 1000, running: dict(), app: '',
    tokens: dict(), guarded: false,
    queue: [], texts: dict(),
    waiter: null, lastSeen: 0,
    adds: dict(), addOrder: [], lastAdd: 0,
    playlists: [], lastHello: 0,
    wrong: dict(), wrongAll: 0, pausedUntil: 0,       // wrong: at most wrongTotal entries
    epgBusy: false, epgQueue: []
  };
}

function tvOnline() { return !!state.waiter || Date.now() - state.lastSeen < 12000; }

function push(cmd) {
  cmd.id = state.nextId;
  cmd.at = Date.now();
  state.nextId += 1;
  state.queue.push(cmd);
  if (state.waiter) state.waiter();
  return cmd.id;
}

function rememberAdd(id, name) {
  state.adds[id] = { status: 'waiting', count: 0, code: '', name: name };
  state.addOrder.push(id);
  state.lastAdd = id;
  if (state.addOrder.length > 30) delete state.adds[state.addOrder.shift()];
}

function acknowledge(ack) {
  var m = /^([0-9a-f]+):(\d+)$/.exec(ack || '');
  if (!m || m[1] !== state.boot) return;
  var last = Number(m[2]);
  state.queue = state.queue.filter(function (cmd) {
    if (cmd.id > last) return true;
    var add = state.adds[cmd.id], text = state.texts[cmd.id];
    if (add && add.status === 'waiting') add.status = 'loading';
    if (text && text.length > LIMITS.textKeep) delete state.texts[cmd.id];
    if (add && add.status === 'loading') state.running[cmd.id] = cmd; else delete state.texts[cmd.id];
    return false;
  });
}

function settled(id) {
  delete state.running[id];
  if (!state.queue.some(function (cmd) { return cmd.id === id; })) delete state.texts[id];
}

/* The TV app was started again: what the previous one was still loading is offered once more. Only once, so that a
 * playlist that crashes the app cannot do it for ever. The app itself skips what it had already saved. */
function newApp(id) {
  if (!/^[0-9a-z]{6,40}$/i.test(id || '') || id === state.app) return;
  var before = state.app, again = [];
  state.app = id;
  if (!before) return;
  Object.keys(state.running).forEach(function (n) {
    var cmd = state.running[n], add = state.adds[n];
    delete state.running[n];
    if (add && !cmd.again && (!cmd.hasText || state.texts[n])) {
      cmd.again = true;
      add.status = 'waiting';
      again.push(cmd);
      return;
    }
    delete state.texts[n];
    if (add) { add.status = 'error'; add.code = 'INTERRUPTED'; }
  });
  state.queue = again.concat(state.queue).sort(function (a, b) { return a.id - b.id; });
}

// ------------------------------------------------------------------ http plumbing

function reply(res, status, body, headers) {
  if (res.headersSent || res.finished) return;
  var data = toBuffer(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
  var h = {
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
  };
  Object.keys(headers || {}).forEach(function (k) { h[k] = headers[k]; });
  res.writeHead(status, h);
  res.end(data);
}

function refuse(req, res, status, code, extra) {
  var body = { code: code };
  Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
  var headers = {};
  if (req.isTv) headers['Access-Control-Allow-Origin'] = '*';
  if (req.method === 'POST' && !req.bodyDone) {
    // Do not read a body we will not use; give the answer time to arrive, then drop the connection.
    headers.Connection = 'close';
    res.on('finish', function () { setTimeout(function () { req.socket.destroy(); }, 500); });
    req.resume();
  }
  reply(res, status, body, headers);
}

function readBody(req, limit, done) {
  var size = 0, chunks = [], over = false;
  if (Number(req.headers['content-length']) > limit) return done(codeError('TOO_BIG'));
  req.on('data', function (chunk) {
    if (over) return;
    size += chunk.length;
    if (size > limit) { over = true; chunks = []; done(codeError('TOO_BIG')); return; }
    chunks.push(chunk);
  });
  req.on('end', function () {
    if (over) return;
    req.bodyDone = true;
    done(null, Buffer.concat(chunks, size));
  });
}

function readJson(req, res, limit, next) {
  readBody(req, limit, function (err, buf) {
    if (err) return refuse(req, res, 413, err.code);
    var data;
    try { data = JSON.parse(buf.toString('utf8')); } catch (e) { data = null; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return refuse(req, res, 400, 'BAD_REQUEST');
    next(data);
  });
}

function plainAddress(address) { return String(address || '').replace(/^::ffff:/i, ''); }

function fromThisTv(req) {
  var remote = plainAddress(req.socket.remoteAddress);
  // Same address on both ends = the TV talking to itself through its LAN address (some 2025 sets block loopback).
  return /^127\./.test(remote) || remote === '::1' || (!!remote && remote === plainAddress(req.socket.localAddress));
}

// A page on the internet that makes its own name resolve to the TV sends that name in Host.
function hostAllowed(req) {
  return /^(\d{1,3}(\.\d{1,3}){3}|localhost|\[[0-9a-f:.]+\])(:\d+)?$/i.test(req.headers.host || '');
}

// The packaged app has a file:// or null origin; a web page in the TV's browser has http(s)://name.
function originAllowed(req) {
  var o = req.headers.origin;
  return !o || !/^https?:/i.test(o) || /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i.test(o);
}

/* A sandboxed frame in the TV's own browser also has a null origin. So the app hands the service a secret when it
 * launches it (app control data) and repeats it in every request. It is demanded only after the app has shown that
 * it knows it: on a set where the data does not arrive everything works as before. */
var TOKEN = /^hb1-[0-9a-f]{32}$/;

function takeToken() {
  if (typeof tizen === 'undefined' || !state) return;
  try {
    var data = tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data;
    for (var i = 0; i < data.length; i += 1) {
      if (data[i].key === 'homebox.token' && TOKEN.test(data[i].value[0])) state.tokens[data[i].value[0]] = true;
    }
  } catch (e) { /* started without data */ }
}

function tokenAllowed(token) {
  if (typeof token === 'string' && state.tokens[token]) state.guarded = true;
  else if (state.guarded) return false;
  return true;
}

function phoneAllowed(req, res) {
  var ip = plainAddress(req.socket.remoteAddress), now = Date.now(), w = state.wrong[ip];
  if (state.pausedUntil > now) {
    refuse(req, res, 429, 'LOCKED', { minutes: Math.ceil((state.pausedUntil - now) / 60000) });
    return false;
  }
  if (w && w.until && w.until <= now) { delete state.wrong[ip]; w = null; }
  if (w && w.until) { refuse(req, res, 429, 'LOCKED', { minutes: Math.ceil((w.until - now) / 60000) }); return false; }
  var given = req.headers['x-key'];
  if (!given) { refuse(req, res, 401, 'BAD_KEY'); return false; }
  if (sameKey(given, state.key)) { if (w) delete state.wrong[ip]; return true; }
  if (!w) w = state.wrong[ip] = { count: 0, until: 0 };
  w.count += 1;
  state.wrongAll += 1;
  if (state.wrongAll >= LIMITS.wrongTotal) {                             // a device that keeps changing its address
    var old = state.key;
    while (state.key === old) state.key = randomKey();
    state.wrong = dict();
    state.wrongAll = 0;
    state.pausedUntil = now + LIMITS.pauseMs;
    if (state.waiter) state.waiter();                                    // the app learns the new code from the poll
    refuse(req, res, 429, 'LOCKED', { minutes: Math.ceil(LIMITS.pauseMs / 60000) });
    return false;
  }
  if (w.count >= LIMITS.wrongKeys) {
    w.until = now + LIMITS.lockMs;
    refuse(req, res, 429, 'LOCKED', { minutes: Math.ceil(LIMITS.lockMs / 60000) });
  } else refuse(req, res, 401, 'BAD_KEY', { left: LIMITS.wrongKeys - w.count });
  return false;
}

// ------------------------------------------------------------------ phone

var pageBuffer = null;

function servePage(res) {
  if (!pageBuffer) {
    pageBuffer = toBuffer(PHONE_PAGE.replace('/*SHARED*/', function () {
      return extractUrl.toString() + '\n' + parseXtream.toString();
    }), 'utf8');
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8', 'Content-Length': pageBuffer.length,
    'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
      "connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  res.end(pageBuffer);
}

function roomInQueue(req, res) {
  if (state.queue.length < LIMITS.queue) return true;
  refuse(req, res, 503, 'BUSY');
  return false;
}

function queueText(req, res, name, buffer) {
  var head = buffer.slice(0, 65536).toString('utf8');
  if (!/\S/.test(head)) return refuse(req, res, 400, 'EMPTY');
  if (!/#EXTM3U|#EXTINF/i.test(head)) return refuse(req, res, 400, 'NOT_M3U');
  // One unread file at a time: a TV has little memory.
  Object.keys(state.running).forEach(function (n) { delete state.texts[n]; });
  state.queue = state.queue.filter(function (cmd) {
    if (!cmd.hasText) return true;
    delete state.texts[cmd.id];
    if (state.adds[cmd.id]) { state.adds[cmd.id].status = 'error'; state.adds[cmd.id].code = 'REPLACED'; }
    return false;
  });
  name = cut(trim(name), 80).replace(/\.(m3u8?|txt)$/i, '');
  state.texts[state.nextId] = buffer;
  rememberAdd(state.nextId, name);
  reply(res, 200, { id: push({ type: 'add', name: name, source: { type: 'text' }, epgUrl: '', hasText: true }), tv: tvOnline() });
}

function phoneAdd(req, res, query) {
  if (!roomInQueue(req, res)) return;
  if (/^text\/plain/i.test(req.headers['content-type'] || '')) {        // a file, sent raw
    return readBody(req, LIMITS.textBody, function (err, buf) {
      if (err) return refuse(req, res, 413, err.code);
      queueText(req, res, query.name, buf);
    });
  }
  readJson(req, res, LIMITS.textBody, function (data) {
    if (typeof data.text === 'string') return queueText(req, res, data.name, toBuffer(data.text, 'utf8'));
    var url, epgUrl = extractUrl(data.epgUrl), made, login;
    if (data.server !== undefined || data.user !== undefined) {
      made = xtreamUrls(trim(data.server), trim(data.user), trim(data.pass));
      if (!made) return refuse(req, res, 400, 'BAD_LOGIN');
      url = made.url;
    } else {
      url = extractUrl(data.url);
      if (!url) return refuse(req, res, 400, 'BAD_URL');
      login = parseXtream(url, extractUrl);
      if (login && login.link) {                                         // only get.php and its sisters
        made = xtreamUrls(login.server, login.user, login.pass);
        if (!/\/get\.php\?/i.test(url)) url = made.url;                 // player_api.php / xmltv.php was pasted
        else if (!/[?&]type=/i.test(url)) url += '&type=m3u_plus&output=ts';
        else url = url.replace(/([?&]type=)m3u(?=&|$)/i, '$1m3u_plus');   // plain m3u has no groups and logos
      }
    }
    if (!epgUrl && made) epgUrl = made.epgUrl;
    var name = cut(trim(data.name), 80) || hostOf(url);
    rememberAdd(state.nextId, name);
    reply(res, 200, { id: push({ type: 'add', name: name, source: { type: 'url', url: url }, epgUrl: epgUrl }), tv: tvOnline() });
  });
}

function phoneEdit(req, res, type) {
  if (!roomInQueue(req, res)) return;
  readJson(req, res, LIMITS.jsonBody, function (data) {
    var known = state.playlists.filter(function (p) { return p.id === data.id; })[0];
    if (!known) return refuse(req, res, 404, 'NO_PLAYLIST');
    var cmd = { type: type, playlistId: known.id };
    if (type === 'rename') {
      cmd.name = cut(trim(data.name), 80);
      if (!cmd.name) return refuse(req, res, 400, 'BAD_REQUEST');
      known.name = cmd.name;
    } else state.playlists = state.playlists.filter(function (p) { return p !== known; });
    push(cmd);
    reply(res, 200, { ok: true, tv: tvOnline() });
  });
}

function phoneState(res, query) {
  var id = query.id ? Number(query.id) : state.lastAdd, add = state.adds[id];
  if (query.hello && Date.now() - state.lastHello > 3000 && state.queue.length < LIMITS.queue) {
    state.lastHello = Date.now();
    push({ type: 'phone' });
  }
  reply(res, 200, {
    tv: tvOnline(), addId: add ? id : 0,
    status: add ? add.status : 'idle', count: add ? add.count : 0, code: add ? add.code : '', name: add ? add.name : '',
    playlists: state.playlists
  });
}

// ------------------------------------------------------------------ TV app

function tvPoll(req, res, query) {
  acknowledge(query.ack);
  newApp(query.app);
  state.lastSeen = Date.now();
  if (state.waiter) state.waiter();                                      // an older poll of the same app: finish it
  var finished = false, timer;
  function answer() {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (state.waiter === answer) state.waiter = null;
    state.lastSeen = Date.now();
    reply(res, 200, { boot: state.boot, key: state.key, commands: state.queue }, { 'Access-Control-Allow-Origin': '*' });
  }
  if (state.queue.length) return answer();
  state.waiter = answer;
  timer = setTimeout(answer, LIMITS.pollMs);
  res.on('close', function () {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (state.waiter === answer) state.waiter = null;
  });
}

function tvState(req, res) {
  readJson(req, res, LIMITS.tvBody, function (data) {
    state.lastSeen = Date.now();
    var id = data.addId === undefined ? state.lastAdd : Number(data.addId), add = state.adds[id];
    var known = /^(waiting|loading|ok|error)$/.test(data.status);
    if (!add && known && id > 0 && data.addId !== undefined) {           // sent before this service was restarted
      var last = state.lastAdd;
      rememberAdd(id, '');
      add = state.adds[id];
      state.lastAdd = last || id;
    }
    if (add && known) {
      if (/^(ok|error)$/.test(data.status)) settled(id);
      add.status = data.status;
      add.count = Number(data.count) || 0;
      add.code = cut(String(data.code || ''), 40).replace(/[^A-Z0-9_]/gi, '');
      if (typeof data.name === 'string') add.name = cut(data.name, 80);
    }
    if (Array.isArray(data.playlists)) {
      state.playlists = data.playlists.slice(0, 200).map(function (p) {
        p = p || {};
        return {                                                         // the address stays on the TV: it holds passwords
          id: String(p.id), name: cut(String(p.name || ''), 80), count: Number(p.count) || 0,
          updatedAt: Number(p.updatedAt) || 0,
          host: p.source && p.source.type === 'url' ? hostOf(p.source.url) : ''
        };
      });
    }
    reply(res, 200, { ok: true }, { 'Access-Control-Allow-Origin': '*' });
  });
}

function tvText(req, res, query) {
  var buf = state.texts[Number(query.id)];
  if (!buf) return refuse(req, res, 404, 'EMPTY');
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length, 'Access-Control-Allow-Origin': '*' });
  res.end(buf);
}

// ------------------------------------------------------------------ downloads

/* GET with redirects, timeouts and unpacking (gzip is recognised by its first bytes, so .gz files and
 * Content-Encoding both work, also one inside the other). handlers: data(buffer), end(), error(err).
 * Returns {abort, pause, resume}. */
function download(address, options, handlers) {
  var finished = false, req = null, stream = null, hops = 0, raw = 0, unpacked = 0, extraCa = false, idle, total;
  var firstHost = null;

  function stop() {
    finished = true;
    clearTimeout(idle);
    clearTimeout(total);
    if (req) { req.on('error', function () {}); req.abort(); }
  }
  function error(err) { if (!finished) { stop(); handlers.error(err); } }
  function end() { if (!finished) { finished = true; clearTimeout(idle); clearTimeout(total); handlers.end(); } }
  function touch() {
    clearTimeout(idle);
    idle = setTimeout(function () { error(codeError('TIMEOUT')); }, LIMITS.idleMs);
  }

  function deliver(chunk) {
    if (finished) return;
    unpacked += chunk.length;
    if (unpacked > options.maxUnpacked) return error(codeError('TOO_BIG'));
    handlers.data(chunk);
  }

  // Looks at the first two bytes of `input` and puts gunzip in front as often as needed.
  function unpack(input, depth) {
    var head = null, target = null;
    stream = input;
    input.on('data', function (chunk) {
      if (finished) return;
      if (target) return target(chunk);
      head = head ? Buffer.concat([head, chunk]) : chunk;
      if (head.length >= 2) begin();
    });
    input.on('end', function () {
      if (finished) return;
      if (!target && head) begin();
      if (input.gunzip) input.gunzip.end(); else end();
    });
    input.on('error', function () { error(codeError(depth ? 'BAD_GZIP' : 'NET')); });
    function begin() {
      if (depth < 2 && head[0] === 0x1f && head[1] === 0x8b) {
        var gz = input.gunzip = zlib.createGunzip();
        unpack(gz, depth + 1);
        target = function (chunk) {
          if (!gz.write(chunk)) { input.pause(); gz.once('drain', function () { input.resume(); }); }
        };
      } else target = deliver;
      target(head);
      head = null;
    }
  }

  function go(link) {
    var u;
    try { u = urlLib.parse(link); } catch (e) { return error(codeError('BAD_URL')); }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return error(codeError('BAD_URL'));
    // Other programs on the TV listen on loopback: never talk to them on behalf of a playlist.
    if (!ENV.HB_ALLOW_LOOPBACK && /^(127\.|0\.|169\.254\.|localhost$|\[?::1?\]?$)/i.test(u.hostname)) return error(codeError('BAD_URL'));
    firstHost = firstHost || u.hostname;
    var o = {
      protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.path || '/', method: 'GET', agent: false,
      headers: { 'User-Agent': options.userAgent || USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'gzip', Connection: 'close' }
    };
    if (options.referrer) o.headers.Referer = options.referrer;
    if (u.auth && u.hostname === firstHost) o.auth = u.auth;
    if (extraCa) o.ca = EXTRA_CA;
    touch();
    var current;
    try { current = req = (u.protocol === 'https:' ? https : http).request(o); } catch (e) { return error(codeError('BAD_URL')); }
    current.on('error', function (err) {
      if (finished || current !== req) return;
      var cert = /CERT|SELF_SIGNED|UNABLE_TO|ISSUER/.test(String(err && err.code) + String(err && err.message));
      if (cert && !extraCa && EXTRA_CA.length) { extraCa = true; return go(link); }
      error(codeError(cert ? 'TLS' : 'NET'));
    });
    current.on('response', function (res) {
      if (finished) return res.resume();
      var status = res.statusCode;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        hops += 1;
        if (hops > LIMITS.redirects) return error(codeError('REDIRECTS'));
        // Node 4 gives header bytes as latin1; servers often send raw UTF-8 there.
        var next = toBuffer(res.headers.location, 'binary').toString('utf8');
        return go(urlLib.resolve(link, next));
      }
      if (status !== 200) { res.resume(); return error(codeError('HTTP_' + status)); }
      res.on('data', function (chunk) {
        touch();
        raw += chunk.length;
        if (raw > options.maxRaw) error(codeError('TOO_BIG'));
      });
      res.on('aborted', function () { error(codeError('NET')); });
      unpack(res, 0);
    });
    current.end();
  }

  total = setTimeout(function () { error(codeError('TIMEOUT')); }, LIMITS.totalMs);
  go(address);
  return {
    abort: stop,
    pause: function () { if (stream) stream.pause(); },
    resume: function () { if (stream) stream.resume(); }
  };
}

function tvFetch(req, res, query) {
  var started = false, head = [], headSize = 0, job;
  var address = extractUrl(query.url);
  if (!address) return refuse(req, res, 400, 'BAD_URL');
  function header(v) { return cut(String(v || ''), 300).replace(/[^\x20-\x7e]/g, ''); }

  function begin() {
    var data = Buffer.concat(head, headSize), sample = data.toString('utf8');
    head = null;
    if (!/\S/.test(sample)) { job.abort(); refuse(req, res, 502, 'EMPTY'); return false; }
    // Only playlists pass: this must not become a way to read other pages in the home network.
    if (!/#EXTM3U|#EXTINF/i.test(sample)) { job.abort(); refuse(req, res, 502, 'NOT_M3U'); return false; }
    started = true;
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.write(data);
    return true;
  }
  job = download(address, {
    maxRaw: LIMITS.fetchBytes, maxUnpacked: LIMITS.fetchBytes,
    userAgent: header(query.ua), referrer: header(query.ref)
  }, {
    data: function (chunk) {
      if (!started) {
        head.push(chunk);
        headSize += chunk.length;
        if (headSize >= 8192) begin();
      } else if (!res.write(chunk)) { job.pause(); res.once('drain', job.resume); }
    },
    end: function () { if (started || begin()) res.end(); },
    error: function (err) {
      if (started) req.socket.destroy();                                 // the app sees a broken download, not a short list
      else refuse(req, res, 502, err.code);
    }
  });
  res.on('close', function () { job.abort(); });
}

// ------------------------------------------------------------------ XMLTV

var CP1251 = '\u0402\u0403\u201a\u0453\u201e\u2026\u2020\u2021\u20ac\u2030\u0409\u2039\u040a\u040c\u040b\u040f' +
  '\u0452\u2018\u2019\u201c\u201d\u2022\u2013\u2014\ufffd\u2122\u0459\u203a\u045a\u045c\u045b\u045f' +
  '\u00a0\u040e\u045e\u0408\u00a4\u0490\u00a6\u00a7\u0401\u00a9\u0404\u00ab\u00ac\u00ad\u00ae\u0407' +
  '\u00b0\u00b1\u0406\u0456\u0491\u00b5\u00b6\u00b7\u0451\u2116\u0454\u00bb\u0458\u0405\u0455\u0457';

function decodeCp1251(s) {
  // through a buffer: a plain slice would keep its whole 64 KB parent alive
  return toBuffer(s, 'binary').toString('binary').replace(/[\x80-\xff]/g, function (c) {
    var n = c.charCodeAt(0);
    return n >= 0xc0 ? String.fromCharCode(0x410 + n - 0xc0) : CP1251.charAt(n - 0x80);
  });
}

function decodeUtf8(s) { return /[\x80-\xff]/.test(s) ? toBuffer(s, 'binary').toString('utf8') : toBuffer(s, 'binary').toString('ascii'); }

var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function entities(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, function (all, e) {
    if (e.charAt(0) !== '#') return ENTITIES[e.toLowerCase()] || all;
    var n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    if (!n || n > 0x10ffff || (n >= 0xd800 && n < 0xe000)) return '';
    if (n < 0x10000) return String.fromCharCode(n);
    n -= 0x10000;
    return String.fromCharCode(0xd800 + (n >> 10), 0xdc00 + (n & 0x3ff));
  });
}

function xmlText(s) {
  var out = '', pos = 0, open, close;
  while ((open = s.indexOf('<![CDATA[', pos)) >= 0) {
    out += entities(s.slice(pos, open).replace(/<[^>]*>/g, ' '));
    close = s.indexOf(']]>', open);
    if (close < 0) close = s.length;
    out += s.slice(open + 9, close);
    pos = close + 3;
  }
  out += entities(s.slice(pos).replace(/<[^>]*>/g, ' '));
  return trim(out.replace(/[\s\u0000-\u001f]+/g, ' '));
}

var ATTRIBUTES = {};
['id', 'channel', 'start', 'stop'].forEach(function (name) {
  ATTRIBUTES[name] = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')');
});

function attribute(tag, name) {
  var m = ATTRIBUTES[name].exec(tag);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : '';
}

// First <name> at or after `from`: {text, end}. indexOf keeps hostile files linear; 8 KB is plenty for any field.
function element(body, name, from) {
  var open = '<' + name, at = from - 1, next, start, close;
  do {
    at = body.indexOf(open, at + 1);
    if (at < 0) return null;
    next = body.charCodeAt(at + open.length);
  } while (!(next === 62 || next === 47 || next <= 32));
  start = body.indexOf('>', at);
  if (start < 0) return null;
  if (body.charCodeAt(start - 1) === 47) return { text: '', end: start };
  close = body.indexOf('</' + name, start);
  if (close < 0) return null;
  return { text: body.slice(start + 1, Math.min(close, start + 8192)), end: close };
}

function child(body, name) {
  var found = element(body, name, 0);
  return found ? found.text : '';
}

function xmltvTime(s) {
  var m = /^\s*(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?\s*(?:([+-])(\d\d):?(\d\d)|[A-Z]*)/i.exec(s);
  if (!m) return NaN;
  var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7]) t -= (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) * 60000;
  return t;                                                              // no zone = UTC, as the XMLTV format says
}

function normalName(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е')
    .replace(/[\s\u0021-\u002a\u002c-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u007e\u00a0-\u00bf\u2010-\u2027\u2030-\u205e]+/g, ' ')
    .replace(/ (?:(?:hd|fhd|uhd|sd|hq|4k|8k|hevc|h ?26[45]|50 ?fps|orig|original)(?= |$) ?)+/g, ' ')
    .replace(/ /g, '');
}

function jsonBytes(s) { return Buffer.byteLength(JSON.stringify(s), 'utf8'); }

/* Collects the wanted programmes. Fed with one-byte ("binary") strings: cheap, and a chunk may end anywhere,
 * even inside a UTF-8 letter; only the pieces that are kept get decoded. */
function EpgCollector(channels, now) {
  var from = now - 3 * 3600000, to = now + 36 * 3600000;
  var byTvg = dict(), byName = dict(), nameIds = dict(), wanted = dict();
  var shows = dict(), nextStart = dict(), categories = dict(), stored = 0, count = 0, seen = 0;
  var rest = '', decode = decodeUtf8, first = true, sawTv = false, skipComment = false;
  var MAX_ELEMENT = 1024 * 1024;

  channels.forEach(function (c) {
    var tvg = trim(c.tvgId).toLowerCase();
    if (tvg) byTvg[tvg] = true;
    [c.name, c.alt].forEach(function (n) { n = normalName(n); if (n) byName[n] = true; });
  });

  function idOf(rawId) { return trim(entities(decode(rawId))).toLowerCase(); }

  function channel(tag, body) {
    var raw = attribute(tag, 'id'), id = idOf(raw), m = null;
    if (!id) return;
    while ((m = element(body, 'display-name', m ? m.end : 0))) {
      var n = normalName(xmlText(decode(m.text)));
      if (!byName[n]) continue;
      nameIds[n] = nameIds[n] || [];
      if (nameIds[n].indexOf(id) < 0) nameIds[n].push(id);
      wanted[raw] = id;
    }
  }

  function programme(tag, body) {
    seen += 1;
    var raw = attribute(tag, 'channel'), id = wanted[raw];
    if (id === undefined) {
      id = idOf(raw);
      if (!byTvg[id] && !byName[normalName(id)]) id = '';
      wanted[raw] = id;
    }
    if (!id) return;
    var start = xmltvTime(attribute(tag, 'start')), stop = xmltvTime(attribute(tag, 'stop'));
    if (!(start < to) || stop <= from || start < from - 12 * 3600000) return;
    if (!(stop > start)) stop = 0;                                       // repaired in finish()
    if (stored > LIMITS.epgStore * 2 && start > now + 6 * 3600000) return;
    // Memory is short: descriptions only for what is on now and next.
    var near = start <= now ? !(stop <= now) : !(start > nextStart[id]);
    if (near && start > now) nextStart[id] = start;
    var max = near || stored < LIMITS.epgStore / 2 ? 400 : stored < LIMITS.epgStore ? 120 : 0;
    var title = cut(xmlText(decode(child(body, 'title'))), 200);
    if (!title || stored > LIMITS.epgStore * 5) return;
    var desc = max ? xmlText(decode(child(body, 'desc'))) : '';
    if (desc.length > max) desc = desc.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '').replace(/\s+\S{0,20}$/, '') + '…';
    if (desc) desc = toBuffer(desc, 'utf8').toString('utf8');            // drop the long original
    var category = cut(xmlText(decode(child(body, 'category'))), 60);
    category = categories[category] = categories[category] || category;  // a few words repeated many times
    var item = {
      start: start, stop: stop, title: title, desc: desc, category: category, near: false,
      base: 40 + jsonBytes(title) + jsonBytes(category), wide: desc ? jsonBytes(desc) / desc.length : 0
    };
    (shows[id] = shows[id] || []).push(item);
    stored += 160 + 2 * (title.length + desc.length);
    count += 1;
  }

  function endOfTag(s, pos) {                                            // '>' may stand inside quotes
    for (var i = pos, quote = 0, c; i < s.length; i += 1) {
      c = s.charCodeAt(i);
      if (quote) { if (c === quote) quote = 0; } else if (c === 34 || c === 39) quote = c; else if (c === 62) return i;
      if (i - pos > 4096) return s.indexOf('>', pos);
    }
    return -1;
  }

  function begin(s) {
    first = false;
    if (/^(\xff\xfe|\xfe\xff)/.test(s)) throw codeError('BAD_XML');      // UTF-16: not seen in the wild
    var enc = /^\s*(?:\xef\xbb\xbf)?\s*<\?xml[^>]*encoding\s*=\s*["']([\w-]+)/i.exec(s);
    if (/<tv[\s>]/i.test(s)) sawTv = true;
    if (enc && /^(windows-1251|cp1251)$/i.test(enc[1])) decode = decodeCp1251;
  }

  var OPEN = /<(programme|channel|!--)(?:[\s>\/]|(?=[^a-z]))/g;

  function scan(s, last) {
    var pos = 0, m, end, close, next, name;
    for (;;) {
      if (skipComment) {
        end = s.indexOf('-->', pos);
        if (end < 0) return last ? s.length : Math.max(pos, s.length - 2);
        pos = end + 3;
        skipComment = false;
      }
      OPEN.lastIndex = pos;
      m = OPEN.exec(s);
      if (!m) return last ? s.length : Math.max(pos, s.length - 12);     // a tag name may be cut in two
      pos = m.index;
      if (m[1] === '!--') { skipComment = true; pos += 4; continue; }
      name = m[1];
      sawTv = true;
      end = endOfTag(s, pos);
      if (end < 0) {
        if (last) return s.length;
        if (s.length - pos < MAX_ELEMENT) return pos;
        pos += 8;
        continue;
      }
      if (s.charCodeAt(end - 1) === 47) { pos = end + 1; continue; }     // <programme ... />
      close = s.indexOf('</' + name, end);
      next = s.indexOf('<' + name + ' ', end);
      if (next >= 0 && (close < 0 || next < close)) { pos = next; continue; }   // never closed: skip it alone
      if (close < 0) {
        if (last) return s.length;
        if (s.length - pos < MAX_ELEMENT) return pos;
        pos = end + 1;
        continue;
      }
      if (name === 'channel') channel(s.slice(pos, end), s.slice(end + 1, close));
      else programme(s.slice(pos, end), s.slice(end + 1, close));
      pos = close + name.length + 2;
    }
  }

  this.newFile = function () { rest = ''; first = true; skipComment = false; decode = decodeUtf8; wanted = dict(); };

  this.write = function (buffer) {
    var s = rest + buffer.toString('binary');
    if (first) {
      if (s.length < 200) { rest = s; return; }
      begin(s);
    }
    rest = s.slice(scan(s, false));
  };

  this.endFile = function () {
    if (first) begin(rest);
    scan(rest, true);
    rest = '';
    if (!sawTv) throw codeError('BAD_XML');
  };

  this.stats = function () { return { programmes: count, seen: seen, channels: Object.keys(shows).length }; };

  // Sorts and repairs one guide.
  function repair(list) {
    var clean = [];
    list.sort(function (a, b) { return a.start - b.start; });
    list.forEach(function (p, i) {
      if (i && list[i - 1].start === p.start) return;                    // the same show twice
      for (var j = i + 1; j < list.length && list[j].start === p.start;) j += 1;
      var next = list[j];
      if (!p.stop) p.stop = next ? next.start : p.start + 3600000;
      if (next && p.stop > next.start) p.stop = next.start;              // overlaps would show two programmes "now"
      if (p.stop > from) clean.push(p);
    });
    var ahead = clean.filter(function (p) { return p.stop > now; });
    clean.forEach(function (p) { p.near = p === ahead[0] || p === ahead[1]; });   // on now and next
    return clean;
  }

  function descLimit(p, step) {
    if (p.near) return step.near;
    return p.stop <= now || p.start > now + step.ahead * 3600000 ? 0 : step.desc;
  }

  /* -> {map: [[channelId, guideId], ...], guides: [guideId, ...], from, to, line(guideId)}
   * The size is estimated in bytes from numbers taken once, so trying the steps costs little. */
  this.finish = function () {
    var byPlainId = dict(), used = dict(), map = [], guides = [], mapSize = 0, step;
    Object.keys(shows).forEach(function (id) {
      byPlainId[normalName(id)] = id;                                    // files without <channel> use names as ids
      var clean = repair(shows[id]);
      if (clean.length) shows[id] = clean; else delete shows[id];
    });
    channels.forEach(function (c) {
      var id = trim(c.tvgId).toLowerCase(), found = shows[id] && id ? id : '';
      [c.name, c.alt].forEach(function (n) {
        n = normalName(n);
        (nameIds[n] || []).forEach(function (x) { if (!found && shows[x]) found = x; });
      });
      if (!found) found = byPlainId[normalName(c.name) || '-'] || byPlainId[normalName(c.alt) || '-'];
      if (!found || !shows[found]) return;
      map.push([String(c.id), found]);
      mapSize += String(c.id).length + 2 * found.length + 8;
      if (!used[found]) { used[found] = true; guides.push(found); }
    });
    Object.keys(shows).forEach(function (id) { if (!used[id]) delete shows[id]; });

    // First the descriptions of later programmes go, then the window; now and next lose theirs last of all.
    FIT.some(function (s) {
      var size = mapSize, until = now + s.window * 3600000;
      step = s;
      guides.forEach(function (id) {
        var list = shows[id];
        size += id.length + 16;
        for (var i = 0; i < list.length && list[i].start < until; i += 1) {
          size += list[i].base + Math.min(list[i].desc.length, descLimit(list[i], s)) * list[i].wide;
        }
      });
      return size <= LIMITS.epgOutput * 0.95;
    });
    to = now + step.window * 3600000;
    return {
      map: map, guides: guides, from: from, to: to,
      line: function (id) {                                              // once per guide: the memory is given back
        var rows = [];
        shows[id].forEach(function (p) {
          if (p.start >= to) return;
          var max = descLimit(p, step), d = p.desc;
          if (d.length > max) d = max ? d.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '') + '…' : '';
          rows.push([p.start, p.stop, p.title, d, p.category]);
        });
        delete shows[id];
        return JSON.stringify({ k: id, p: rows }) + '\n';
      }
    };
  };
}

// window: hours ahead; near: description length for now and next; desc: for the others, up to `ahead` hours
var FIT = [
  { window: 36, near: 400, desc: 400, ahead: 36 }, { window: 36, near: 400, desc: 400, ahead: 12 },
  { window: 36, near: 400, desc: 200, ahead: 12 }, { window: 36, near: 400, desc: 120, ahead: 6 },
  { window: 36, near: 400, desc: 0, ahead: 0 }, { window: 24, near: 400, desc: 0, ahead: 0 },
  { window: 12, near: 400, desc: 0, ahead: 0 }, { window: 6, near: 400, desc: 0, ahead: 0 },
  { window: 6, near: 200, desc: 0, ahead: 0 }, { window: 6, near: 100, desc: 0, ahead: 0 }, { window: 6, near: 50, desc: 0, ahead: 0 }
];

function runEpg(job) {
  var collector = new EpgCollector(job.channels, Date.now());
  var urls = job.urls.slice(), firstError = null, good = 0, active = null;

  function done() {
    if (job.closed) return finish();
    if (!good) { refuse(job.req, job.res, 502, firstError || 'NET'); return finish(); }
    var guide = collector.finish(), i = 0, m = 0, res = job.res;
    collector = null;
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    (function more() {
      if (job.closed) return finish();
      var text = '', part;
      while (text.length < 32768 && m < guide.map.length) {
        part = dict();
        guide.map.slice(m, m + 500).forEach(function (pair) { part[pair[0]] = pair[1]; });
        m += 500;
        text += JSON.stringify({ m: part }) + '\n';
      }
      while (text.length < 32768 && i < guide.guides.length) { text += guide.line(guide.guides[i]); i += 1; }
      if (text) {
        if (res.write(text)) setImmediate(more); else res.once('drain', more);
        return;
      }
      res.end(JSON.stringify({ end: 1, from: guide.from, to: guide.to }) + '\n');   // its absence means a broken answer
      finish();
    })();
  }
  function finish() {
    if (job.finished) return;
    job.finished = true;
    if (!state) return;                                                  // the service was stopped meanwhile
    state.epgBusy = false;
    nextEpg();
  }
  function next() {
    if (job.closed || !urls.length) return done();
    collector.newFile();
    active = download(urls.shift(), { maxRaw: LIMITS.epgRaw, maxUnpacked: LIMITS.epgUnpacked }, {
      data: function (chunk) {
        try { collector.write(chunk); } catch (e) { active.abort(); failed(e); }
      },
      end: function () {
        try { collector.endFile(); good += 1; } catch (e) { return failed(e); }
        next();
      },
      error: failed
    });
  }
  function failed(err) {
    firstError = firstError || err.code || 'BAD_XML';
    if (collector.stats().programmes) good += 1;                         // cut off half-way: what we have is still useful
    next();
  }
  job.abort = function () { job.closed = true; if (active) active.abort(); finish(); };
  if (job.closed) finish(); else next();
}

function nextEpg() {
  if (!state || state.epgBusy || !state.epgQueue.length) return;
  state.epgBusy = true;
  runEpg(state.epgQueue.shift());
}

function tvEpg(req, res) {
  readJson(req, res, LIMITS.tvBody, function (data) {
    // url-tvg may hold several addresses separated by commas
    var urls = String(data.url || '').split(/[,;\s]+(?=https?:)/i).map(extractUrl).filter(Boolean).slice(0, 5);
    if (!urls.length) return refuse(req, res, 400, 'BAD_URL');
    if (!Array.isArray(data.channels)) return refuse(req, res, 400, 'BAD_REQUEST');
    if (state.epgQueue.length >= 4) return refuse(req, res, 503, 'BUSY');
    var job = {
      req: req, res: res, urls: urls, closed: false, finished: false,
      channels: data.channels.slice(0, 100000).filter(function (c) { return c && c.id !== undefined; }),
      abort: function () { job.closed = true; }
    };
    res.on('close', function () { if (!job.finished) job.abort(); });
    state.epgQueue.push(job);
    nextEpg();
  });
}

// ------------------------------------------------------------------ routes

function route(req, res) {
  var u = urlLib.parse(req.url, true), path = u.pathname, query = u.query, what = req.method + ' ' + path;
  req.isTv = /^\/tv\//.test(path);
  if (!hostAllowed(req)) return refuse(req, res, 403, 'BAD_HOST');

  if (req.isTv) {
    if (!fromThisTv(req) || !originAllowed(req)) { req.isTv = false; return refuse(req, res, 403, 'FORBIDDEN'); }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Private-Network': 'true'
      });
      return res.end();
    }
    if (!tokenAllowed(query.t)) return refuse(req, res, 403, 'TOKEN');
    switch (what) {
      case 'GET /tv/info':
        return reply(res, 200, { app: 'homebox', ip: lanAddress(), port: state.port, key: state.key, version: VERSION, boot: state.boot, guarded: state.guarded },
          { 'Access-Control-Allow-Origin': '*' });
      case 'GET /tv/poll': return tvPoll(req, res, query);
      case 'GET /tv/text': return tvText(req, res, query);
      case 'GET /tv/fetch': return tvFetch(req, res, query);
      case 'POST /tv/state': return tvState(req, res);
      case 'POST /tv/epg': return tvEpg(req, res);
      default: return refuse(req, res, 404, 'NOT_FOUND');
    }
  }
  if (what === 'GET /') return servePage(res);
  if (/^\/api\//.test(path)) {
    if (!phoneAllowed(req, res)) return;
    switch (what) {
      case 'GET /api/state': return phoneState(res, query);
      case 'POST /api/add': return phoneAdd(req, res, query);
      case 'POST /api/remove': return phoneEdit(req, res, 'remove');
      case 'POST /api/rename': return phoneEdit(req, res, 'rename');
    }
  }
  refuse(req, res, 404, 'NOT_FOUND');
}

function onRequestHttp(req, res) {
  req.on('error', function () {});
  res.on('error', function () {});
  try { route(req, res); } catch (e) {
    if (res.headersSent) req.socket.destroy(); else refuse(req, res, 500, 'INTERNAL');
  }
}

// ------------------------------------------------------------------ life cycle

var exitTimer = null;

function watchIdle() {                                                   // only on the TV
  if (typeof tizen === 'undefined') return;
  state.lastSeen = Date.now();
  exitTimer = setInterval(function () {
    if (!state || tvOnline() || state.epgBusy || Date.now() - state.lastSeen < LIMITS.exitIdleMs) return;
    onStop();
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* the system will end it */ }
  }, 60000);
}

function onStart(callback) {
  if (state) return;                                                     // started twice
  state = freshState();
  var fixed = Number(ENV.HB_PORT), port = fixed || PORT_FIRST, last = fixed || PORT_LAST;
  var server = state.server = http.createServer(onRequestHttp);
  server.maxConnections = 64;
  server.timeout = 0;                                                    // long poll and guide loading; bodies are limited below
  state.sockets = [];
  server.on('connection', function (socket) {
    var list = state && state.sockets;
    if (!list) return socket.destroy();
    list.push(socket);
    socket.on('close', function () { list.splice(list.indexOf(socket), 1); });
    socket.setTimeout(LIMITS.totalMs + 60000, function () { socket.destroy(); });
  });
  server.on('clientError', function (err, socket) { if (socket && socket.destroy) socket.destroy(); });
  server.on('error', function (err) {
    if (err.code === 'EADDRINUSE' && port < last) { port += 1; server.listen(port, '0.0.0.0'); return; }
    if (!state || state.server !== server) return;
    state = null;
    if (typeof callback === 'function') callback(err);
  });
  server.on('listening', function () {
    state.port = server.address().port;
    if (typeof callback === 'function') callback(null, { port: state.port, key: state.key, ip: lanAddress() });
  });
  server.listen(port, '0.0.0.0');
  watchIdle();
}

function onRequest() { if (!state) onStart(); takeToken(); }

function onStop() {
  if (!state) return;
  var old = state;
  clearInterval(exitTimer);
  if (old.waiter) old.waiter();
  old.epgQueue = [];
  try { old.server.close(); } catch (e) { /* not listening */ }
  old.sockets.slice().forEach(function (s) { s.destroy(); });
  state = null;
}

if (hostModule && hostModule.exports) {
  hostModule.exports.onStart = function () { onStart(); takeToken(); };
  hostModule.exports.onRequest = onRequest;
  hostModule.exports.onStop = onStop;
  hostModule.exports.internals = {
    extractUrl: extractUrl, parseXtream: function (t) { return parseXtream(t, extractUrl); }, xtreamUrls: xtreamUrls,
    xmltvTime: xmltvTime, normalName: normalName, xmlText: xmlText, EpgCollector: EpgCollector, limits: LIMITS
  };
}

// `node service.js`: development and tests
if (typeof tizen === 'undefined' && hostModule && hostRequire.main === hostModule) {
  onStart(function (err, info) {
    if (err) { console.error('Cannot start: ' + err.code); process.exit(1); }
    console.log('Home Box IPTV service: http://' + info.ip + ':' + info.port + '/?k=' + info.key);
  });
}
})(require, typeof module === 'object' ? module : null);
