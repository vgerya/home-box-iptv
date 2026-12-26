# Home Box IPTV: contract for builders

Samsung Smart TV (Tizen 4.0+, 2018+) packaged web app. 1920x1080 canvas, remote control only. No content is shipped: the user adds their own playlist.
UI languages: Russian (default when TV language is ru/uk/be/kk or unknown) and English.

## Hard compatibility rules
- App JS must run in Chromium 56: ES2017 max. NO optional chaining, `??`, object spread, class fields, `Array.flat`, `Object.fromEntries`, `Promise.allSettled`, `replaceAll`, `IntersectionObserver` v2, async iterators, `AbortController` (guard). Plain scripts, no modules, no bundler. Everything hangs off `window.HB`.
- CSS Chromium 56: NO flex `gap` (use margins), `inset`, `clamp/min/max`, `aspect-ratio`, `backdrop-filter`, `:focus-visible`, `:is/:where`, `color-mix`, `place-items`. CSS grid only behind nothing: avoid it (Chrome 57). Custom properties OK. `position: sticky` OK.
- Service JS must run in Node 4+: ES5 syntax, only built-ins (`http,https,url,zlib,os,crypto,fs,path`), no npm.
- Animate only `transform` / `opacity`. No blur filters, no box-shadow animation.
- Fonts bundled locally in `app/fonts` (woff2/woff with Cyrillic), via npm @fontsource packages.

## Performance budget
- 20 000 channels: parse without blocking main thread >50ms per slice (time-sliced); list virtualised (<=~20 row nodes, recycled); search result <100ms on desktop per keystroke; key press -> focus move in the same frame.
- Cold start with cached playlist: list visible <1.5s on TV. Cached in IndexedDB (fallback memory).
- Holding a key down must stay smooth: preview playback starts only after focus rests 450ms. Logos load lazily, only for visible rows, cancelled/cleared on recycle, letter fallback.

## Files and owners
```
app/config.xml                 SERVICE
app/index.html                 UI
app/css/app.css                UI
app/js/ui/*.js , app/js/main.js, app/js/i18n.js   UI
app/js/core/m3u.js  store.js  epg.js  search.js  player.js  keys.js   CORE
app/js/core/link.js            SERVICE (TV-side client of the service)
app/js/vendor/qrcode.js        SERVICE (qrcode-generator from npm, MIT, keep licence)
app/service/service.js         SERVICE
app/service/phone.html (or inlined in service)    SERVICE
app/icon.png 512x423           UI
tests/core/*                   CORE   (node --test)
tests/service/*                SERVICE (node --test)
tests/ui/*                     UI     (playwright, python or node)
```
Do not edit files you do not own; if you need a change, state it in your final report.
Script order in index.html: `$WEBAPIS/webapis/webapis.js`, vendor/qrcode, i18n, core (m3u, search, store, epg, player, keys, link), ui/*, main.

## Data
```
Channel { id:string  // stable hash of tvgId|name|group|dup-index. NOT the URL (tokens change)
  name, url, logo, group, tvgId, tvgName, num:int(1-based), catchup?:string, headers?:{userAgent,referrer} }
Playlist { id, name, source:{type:'url'|'text', url?}, epgUrl?, addedAt, updatedAt, count }
Programme { start:ms, stop:ms, title, desc, category? }
```

## Core API (all on window.HB; core files also `module.exports` when `module` exists)
```
HB.m3u.parse(text, {onProgress, sliceMs=12}) -> Promise<{channels, groups:[{name,count}], epgUrl}>
   handles BOM, CRLF, #EXTGRP, #EXTVLCOPT user-agent/referrer, `url|User-Agent=..`, url-tvg/x-tvg-url, commas inside quoted attrs, missing group -> '' , missing name, duplicates. Rejects Error with code 'EMPTY'|'NOT_M3U' (HTML page etc.)
HB.search.build(channels) ; HB.search.query(text, limit=300) -> Channel[]
   case-insensitive, ё=е, multi-token, prefix ranks first, matches wrong keyboard layout (ghbdtn->привет), RU<->LAT transliteration (perviy/pervyi -> первый, best effort), channel number.
HB.store: init()->Promise ; playlists():[] ; activeId ; setActive(id)->Promise<{playlist,channels,groups}> ;
   addPlaylist({name,source,epgUrl,text})->Promise<Playlist> (downloads if url, parses, saves) ; refresh(id) ; remove(id) ; rename(id,name)
   favorites(): string[] ordered ; isFavorite(id) ; toggleFavorite(id):bool ; moveFavorite(id,dir)
   recent(): string[] (max 30) ; pushRecent(id) ; get(key,def) ; set(key,val)  (settings, last channel, last group)
   on(evt,cb): 'playlists','favorites'
   download errors carry code: 'NET','HTTP_401','HTTP_403','HTTP_404','HTTP_xxx','TIMEOUT','EMPTY','NOT_M3U'
HB.epg: load(playlist, channels)->Promise ; now(channel, t?)->Programme|null ; next(channel, n=1, t?)->Programme[] ; day(channel)->Programme[] ; on('update',cb) ; status
   gets compact JSON from HB.link.fetchEpg(url, channelsKeys), refresh every 4h, cached. match by tvgId then normalised name.
HB.player: create(kind?)->auto: 'avplay' if window.webapis&&webapis.avplay, else 'html5', or 'demo' if window.HB_DEMO
   init(hostElement) ; play(channel, rect{x,y,w,h}) ; setRect(rect) (no restart when going preview<->fullscreen) ; stop() ; pause/resume;
   on('state', s) s: 'idle'|'loading'|'buffering'|'playing'|'error' (error: {code}) ; info()-> {width,height} ;
   tracks('AUDIO'|'TEXT') ; setTrack(type,index); setAspect('fit'|'fill'|'zoom')
   Rapid play() calls: last one wins, stale callbacks ignored (generation token), stop()/close() before open(), prepareAsync, automatic reconnect on live drop: 1s,2s,4s,8s then error. suspend/restore on visibilitychange. Screensaver off while playing full screen (webapis.appcommon.setScreenSaver).
   'demo' player draws a cheap animated canvas (coloured abstract scene per channel, no brand logos), 15fps.
HB.keys: register() (tvinputdevice: ChannelUp, ChannelDown, ChannelList, Info, Guide, ColorF0Red..ColorF3Blue, 0-9, MediaPlay, MediaPause, MediaPlayPause, MediaStop, Search) ;
   HB.keys.map(event)-> 'up','down','left','right','ok','back','chup','chdown','red','green','yellow','blue','info','guide','list','play','pause','playpause','stop','digit:5','search', null.  Desktop: arrows, Enter, Backspace/Esc, PageUp/Down, F1-F4, i, g.
```

## Service (runs on the TV) and link
`service.js`: HTTP server on 0.0.0.0, port 8899 (try 8899..8909). exports.onStart/onRequest/onStop; also runnable by plain `node service.js` for tests/dev.
Security: `key` = 6 random digits regenerated each service start, in the QR URL `http://<ip>:<port>/?k=482913`, and typed by hand if URL is typed. All phone API calls need it; 8 wrong tries from an IP -> locked 5 min. TV-only endpoints (`/tv/*`) accept only loopback. Body limit 60 MB for files. No CORS for the phone endpoints; loopback `/tv/*` sends `Access-Control-Allow-Origin: *`. Validate Host is an IP/localhost (DNS rebinding).
Phone API: `GET /` page; `POST /api/add` {name,url,epgUrl} | {name,server,user,pass} (Xtream -> m3u_plus + xmltv urls) | {name,text} (file) ; `GET /api/state` -> TV-reported result of the last add ({status:'waiting'|'loading'|'ok'|'error', count, code}) and list of playlists; `POST /api/remove`, `/api/rename`.
TV API: `GET /tv/info` {ip,port,key,version}; `GET /tv/poll` long-poll 25s -> queued commands; `POST /tv/state`; `POST /tv/epg` {url, channels:[{id,tvgId,name}]} -> streams download + gunzip + incremental XMLTV parse (never the whole file in memory), window now-3h..now+36h, returns {<channelId>: [[start,stop,title,desc(max 400 chars),category],...]}; `GET /tv/fetch?url=` plain download fallback.
`HB.link`: start(onCommand)->Promise<{url,key,ip,port}|null> (launches tizen service, waits up to 8s, polls) ; report(state) ; fetchEpg(url,channels) ; available.
Dev: when not on Tizen, link tries http://127.0.0.1:8899.
No link available -> UI offers typing the address on the TV.
Phone page: single file, no external resources, RU/EN by browser language, works in iOS Safari and Samsung Internet: three tabs "Ссылка", "Логин", "Файл", large fields, paste-friendly, live result "Готово: 1 248 каналов на телевизоре", clear errors, list of current playlists with rename/remove. Same visual identity as the TV (tokens in app/css/app.css `:root`; use the ones below).

## Screens (UI)
1. Welcome/Add playlist: big QR, short address + code, 3 short steps, live status when the phone connects/sends; secondary "Ввести на телевизоре".
2. Home (main): left = groups (Избранное, Недавние, Все, then playlist groups with counts); middle = virtual channel list (number, logo, name, current programme line + thin progress); right = live preview window (real video) + channel name, now: time, title, progress, DESCRIPTION text; then next programmes. 
   OK = full screen; long OK or Yellow = favourite toggle; Left/Right between columns; Blue/Search = search; Green = playlists; Red = sort/favourites order as you see fit, show hints.
3. Full screen: OK or Info -> banner with now/next/description. ChUp/ChDown and Up/Down zap immediately. Left/Right (or OK) opens the flip-through strip: current channel card in the centre with previous and next channels at the sides, each card with logo, name, current programme, description of the focused one; browsing does not interrupt the playing channel; OK switches. Digits = go to number. Back = home, same position.
4. Search: on-screen RU/EN keyboard (left) + instant results (right) with preview info. 
5. Playlists/settings: list, refresh, delete (confirm), QR to add another; aspect, language, clock format.
6. States: loading playlist, stream error (reconnect n), empty favourites, no EPG ("Программы нет" not an error), offline.
Back on Home -> exit confirm. Return key must follow Samsung rules (`tizen.application.getCurrentApplication().exit()`).

## Design tokens (fixed so that TV and phone match)
Idea: the home TV set at night. Deep aubergine-plum room, warm lamplight, one persimmon focus. NOT black+neon.
--room:#1d1426  --panel:#2a1e36  --raised:#3a2b49  --line:#4b3a5c  --text:#f6eefb  --muted:#b9a7c7  --lamp:#ffb14a (progress/live)  --focus:#fff3df with dark text #1d1426 (focused row is a solid light plate: visible from 3 m)  --heart:#ff6b7d
Type: "Golos Text" (UI) and "Unbounded" (only logo/huge channel names). Minimum 24px on TV; body 28px+. Safe margins 60px.
Signature: the preview is a "window" with soft lit edge; when going full screen it grows from its place (setRect + transform on frame).
UI text: sentence case, no tracked caps, no emoji.
