# Home Box IPTV for Android: contract

One APK for phones, tablets and Android TV / Google TV. Same design, features and texts as the TV app. package `app.homebox.iptv`, minSdk 23, target/compile 35, Kotlin, no Compose, few dependencies.

## Architecture
- UI = the same web code (`app/`) in a WebView with a transparent background; video = native ExoPlayer (Media3) in a view UNDER the WebView. Reason: one tested code base; this environment has no Android emulator, while the web part can be tested in Chromium.
- Gradle copies `../app` (without `service/`, config.xml) and `android/web/` into generated assets. No duplicated sources. Loaded through WebViewAssetLoader `https://appassets.androidplatform.net/assets/index.html`; any other navigation is blocked. http streams/logos allowed (cleartext, mixed content for images).
- Mode: TV (leanback feature or UI_MODE_TYPE_TELEVISION, or no touch screen) loads the TV UI as is, WebView scaled so that the page is 1920x1080. Phones/tablets load the touch UI `android/web/mobile.html`.
- ES2017 web code; WebView may be old on TV boxes.

## Bridge (window.HBNative, addJavascriptInterface; results come back as `HB.native._emit(event, json)` on the UI thread)
```
HBNative.info() -> JSON {mode:'tv'|'touch', sdk, version, lang, safe:{top,bottom,left,right}}
player: play(json {id,url,headers,rect}) ; setRect(json {x,y,w,h, radius, ms}) CSS px ; stop() ; pause() ; resume() ; tracks()->JSON ; setTrack(type,index) ; aspect('fit'|'fill'|'zoom')
   event 'player' {gen, state:'loading'|'buffering'|'playing'|'error'|'ended', code, w, h}
net: fetchText(reqId,url) ; cancel(reqId) ; event 'net' {reqId, ok, token|code}    text is read in the page by fetch('https://appassets.androidplatform.net/dl/<token>') (never huge strings through the bridge)
epg: fetchEpg(reqId, url, token of the posted channel list) -> NDJSON with exactly the format of the TV service, read through /dl/<token>
link (TV mode): start() ; event 'link' {url,key,ip,port} ; commands and report() the same as HB.link on Tizen
system: exit() ; pickFile() -> event 'file' {token,name} ; paste() ; share intents -> event 'shared' {text|token} ; orientation('auto'|'landscape') ; immersive(bool) ; keepScreenOn(bool) ; haptic() ; openUrl
back: native back press -> event 'back'; JS answers handled or calls exit()
keys (TV): D-pad arrive as normal key events; CHANNEL_UP/DOWN, INFO, GUIDE, PROG_RED.., MEDIA_*, digits, MENU -> dispatched as event 'key' {name} using HB.keys names. Long OK must work.
```
JS side: `android/web/native.js` provides HB.native, installs HB.player adapter kind 'android' and an HB.link with the same API as on Tizen (fetchEpg, fetchText, start, report, available). core/* and ui/* detect it through `window.HBNative`. A mock of HBNative for Chromium tests: `android/web/dev/native-mock.js`.

## Owners
- UI (designer): `android/web/mobile.html, mobile.css, mobile/*.js`, launcher icon + TV banner (320x180) + adaptive icon, splash, any TV UI adjustments in app/js/ui, tests `tests/mobile`.
- PLAYER (core engineer): `MainActivity`, WebView host, ExoPlayer (`player/`), keys, PiP, media session, lifecycle, `android/web/native.js` + mock, Gradle, signing config, release build with R8.
- LINK (service engineer): Kotlin `net/` (fetch, gzip, charset, redirects, error codes as in the TV service), `epg/` (streaming XMLTV -> NDJSON, same limits), `link/` (LAN server for TV mode, same phone page, same security), `/dl/` tokens; JVM unit tests.

## Touch UI
Portrait phone: video on top (16:9, sticky) with name, programme now, progress, description, next; under it groups as horizontal chips and the channel list; bottom bar: Каналы, Избранное, Поиск, Плейлисты. Preview starts on tap; second tap or the expand button = full screen. Swipe left/right on the video or description = previous/next channel, with the neighbours' cards visible at the sides (the owner's "flip-through with preview"). Heart on each row, long press for a menu, drag to reorder favourites.
Landscape = full screen: tap shows controls (big, few), swipe up/down zaps, horizontal strip of neighbouring channels with descriptions. PiP on Home. Tablet: list and preview side by side.
Add playlist: paste button (reads clipboard on tap), link/login/file tabs, share a link from any app into Home Box IPTV, open .m3u files. Touch targets >= 48 dp, native scrolling, 60 fps lists with 20 000 channels (windowed), safe areas, RU/EN, TalkBack labels, font scaling to 130%.

## Release
APK signed with a new release key (v1+v2+v3), R8 on, all ABIs, < 15 MB. The keystore is NEVER committed. No internet permission beyond INTERNET, ACCESS_NETWORK_STATE, WAKE_LOCK, foreground service only if really needed.
