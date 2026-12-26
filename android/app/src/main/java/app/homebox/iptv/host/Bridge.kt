package app.homebox.iptv.host

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import app.homebox.iptv.bridge.LinkApi
import app.homebox.iptv.player.Channel
import app.homebox.iptv.player.PageRect
import org.json.JSONObject

/** What the page may ask for (window.HBNative, see android/web/native.js). Calls come on a WebView thread. */
class Bridge(private val app: App, private val link: () -> LinkApi) {
    /** Runs on the main thread. */
    interface App {
        fun infoJson(): String          // any thread
        fun tracksJson(): String        // any thread
        fun clipboard(): String         // any thread
        fun pageReady()
        fun play(channel: Channel, rect: PageRect)
        fun setRect(rect: PageRect)
        fun stop()
        fun pause()
        fun resume()
        fun setTrack(type: String, index: Int)
        fun aspect(value: String)
        fun meta(title: String, subtitle: String)
        fun exit()
        fun setMode(value: String)
        fun pickFile()
        fun orientation(value: String)
        fun immersive(on: Boolean)
        fun keepScreenOn(on: Boolean)
        fun haptic()
        fun openUrl(url: String)
    }

    private val main = Handler(Looper.getMainLooper())
    private fun ui(block: App.() -> Unit) { main.post { app.block() } }

    /* player */
    @JavascriptInterface fun info(): String = app.infoJson()
    @JavascriptInterface fun ready() = ui { pageReady() }
    @JavascriptInterface fun play(json: String) {
        val o = JSONObject(json)
        val ch = channel(o)
        val r = rect(o.getJSONObject("rect"))
        ui { play(ch, r) }
    }
    @JavascriptInterface fun setRect(json: String) { val r = rect(JSONObject(json)); ui { setRect(r) } }
    @JavascriptInterface fun stop() = ui { stop() }
    @JavascriptInterface fun pause() = ui { pause() }
    @JavascriptInterface fun resume() = ui { resume() }
    @JavascriptInterface fun tracks(): String = app.tracksJson()
    @JavascriptInterface fun setTrack(type: String, index: Int): Boolean { ui { setTrack(type, index) }; return true }
    @JavascriptInterface fun aspect(value: String) = ui { aspect(value) }
    @JavascriptInterface fun meta(json: String) {
        val o = JSONObject(json)
        ui { meta(o.optString("title"), o.optString("subtitle")) }
    }

    /* downloads, guide, phone */
    @JavascriptInterface fun fetchText(reqId: String, url: String, options: String) = link().fetchText(reqId, url, JSONObject(options))
    @JavascriptInterface fun cancel(reqId: String) = link().cancel(reqId)
    @JavascriptInterface fun drop(token: String) = link().drop(token)
    @JavascriptInterface fun postOpen(): String = link().postOpen()
    @JavascriptInterface fun postAppend(token: String, chunk: String) = link().postAppend(token, chunk)
    @JavascriptInterface fun fetchEpg(reqId: String, url: String, channels: String) = link().fetchEpg(reqId, url, channels)
    @JavascriptInterface fun linkStart() = link().startLink()
    @JavascriptInterface fun linkReport(json: String) = link().report(JSONObject(json))
    @JavascriptInterface fun linkAck(id: Double) = link().ackCommand(id.toLong())

    /* system */
    @JavascriptInterface fun exit() = ui { exit() }
    @JavascriptInterface fun setMode(value: String) = ui { setMode(value) }
    @JavascriptInterface fun pickFile() = ui { pickFile() }
    @JavascriptInterface fun paste(): String = app.clipboard()
    @JavascriptInterface fun orientation(value: String) = ui { orientation(value) }
    @JavascriptInterface fun immersive(on: Boolean) = ui { immersive(on) }
    @JavascriptInterface fun keepScreenOn(on: Boolean) = ui { keepScreenOn(on) }
    @JavascriptInterface fun haptic() = ui { haptic() }
    @JavascriptInterface fun openUrl(url: String) = ui { openUrl(url) }

    companion object {
        fun channel(o: JSONObject): Channel {
            val h = o.optJSONObject("headers")
            fun header(k: String) = h?.optString(k)?.filter { it in ' '..'~' }?.trim()?.take(500)?.ifEmpty { null }
            return Channel(o.getLong("gen"), o.optString("id"), o.optString("name"), o.getString("url").trim(), header("userAgent"), header("referrer"))
        }
        fun rect(o: JSONObject): PageRect {
            fun f(k: String) = o.optDouble(k, 0.0).toFloat().let { if (it.isFinite()) it else 0f }
            return PageRect(f("x"), f("y"), f("w"), f("h"), f("vw"), o.optLong("ms", 0))
        }
    }
}
