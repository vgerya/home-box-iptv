package app.homebox.iptv.host

import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import app.homebox.iptv.bridge.Download
import app.homebox.iptv.bridge.Events
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException

/**
 * The page. It is loaded from the assets under a made-up https address that never reaches the network, and it can go
 * nowhere else: the bridge would otherwise be open to a foreign site. The CSP lets it load pictures from anywhere
 * (channel logos) and nothing more; all downloads go through the app.
 */
@SuppressLint("SetJavaScriptEnabled", "JavascriptInterface", "AddJavascriptInterface")
class WebHost(
    private val activity: Activity,
    private val root: FrameLayout,
    private val tv: Boolean,
    private val bridge: Any,
    private val download: (String) -> Download?,
    private val onPageStart: () -> Unit,
    /** true: the page cannot be shown; false: it has come after all. */
    private val onTrouble: (Boolean) -> Unit,
) : Events {
    private val main = Handler(Looper.getMainLooper())
    private var web: WebView? = null
    private var ready = false
    private val queue = ArrayList<String>()
    private val crashes = ArrayDeque<Long>()
    private var repeats = 0
    private var launched = false
    private var opened = false

    private val late = Runnable { if (!ready) onTrouble(true) }

    val isReady get() = ready
    val view: View? get() = web

    fun start() {
        if (launched) onPageStart()                      // after a crash; files shared before the first start stay
        launched = true
        opened = false
        main.removeCallbacks(late)
        /* no WebView installed, or it is being updated right now */
        try { create() } catch (e: Throwable) {
            Log.w("HomeBox", "WebView", e)
            runCatching { destroy() }
            onTrouble(true)
            return
        }
        /* a WebView too old for the page reports nothing at all; a slow box may still come later */
        main.postDelayed(late, PAGE_TIMEOUT)
    }

    private fun create() {
        val w = WebView(activity)
        web = w
        root.addView(w, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        w.setBackgroundColor(Color.TRANSPARENT)          // the video is under it
        w.isVerticalScrollBarEnabled = false
        w.isHorizontalScrollBarEnabled = false
        w.overScrollMode = View.OVER_SCROLL_NEVER
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW     // logos are mostly http
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true                       // the TV page is 1920 px wide on any screen
            loadWithOverviewMode = true
            setSupportZoom(false)
            textZoom = 100                               // the touch page scales itself by info().fontScale, the TV page is drawn to the pixel
        }
        WebView.setWebContentsDebuggingEnabled(activity.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        w.webViewClient = Client()
        w.addJavascriptInterface(bridge, "HBNative")
        w.isFocusable = true
        w.requestFocus()
        w.loadUrl(ORIGIN + "/assets/" + if (tv) "index.html" else "mobile.html")
    }

    /** The page has its listeners in place. */
    fun pageReady() = main.post {
        ready = true
        main.removeCallbacks(late)
        onTrouble(false)
        val all = ArrayList(queue)
        queue.clear()
        all.forEach { run(it) }
    }

    override fun emit(event: String, data: JSONObject) {
        val js = "HB.native._emit(" + literal(event) + "," + literal(data.toString()) + ")"
        main.post { if (ready) run(js) else if (queue.size < 200) queue.add(js) }
    }

    /** Held keys: when the page cannot keep up, repeats are dropped instead of running on after the key is released. */
    fun key(name: String, down: Boolean, repeat: Boolean) {
        val w = web ?: return
        if (!ready || (repeat && repeats >= 2)) return
        val js = "HB.native._emit('key'," + literal(JSONObject().put("name", name).put("down", down).put("repeat", repeat).toString()) + ")"
        if (repeat) repeats++
        w.evaluateJavascript(js) { if (repeat && repeats > 0) repeats-- }
    }

    private fun run(js: String) { web?.evaluateJavascript(js, null) }

    fun pause() { web?.onPause() }
    fun resume() { web?.onResume() }

    fun destroy() {
        main.removeCallbacks(late)
        ready = false
        repeats = 0
        web?.let { root.removeView(it); it.removeJavascriptInterface("HBNative"); it.destroy() }
        web = null
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = !isOurs(request.url)

        @Deprecated("API 23")
        override fun shouldOverrideUrlLoading(view: WebView, url: String) = !isOurs(Uri.parse(url))

        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) {
            if (opened) {                                // the page has reloaded itself
                ready = false
                repeats = 0
                onPageStart()
            }
            opened = true
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val u = request.url
            if (u.scheme == "https" && u.host == HOST) return serve(u.path ?: "")
            if (request.isForMainFrame) return empty(403)
            return null
        }

        /* The page's process died (out of memory, or a WebView update). Without this the app would be killed. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== web) return true
            destroy()
            val now = SystemClock.elapsedRealtime()
            crashes.addLast(now)
            while (now - crashes.first() > 60_000) crashes.removeFirst()
            if (crashes.size > 3) { crashes.clear(); onTrouble(true) } else start()
            return true
        }
    }

    private fun serve(path: String): WebResourceResponse {
        if (path.startsWith("/dl/")) {
            val d = download(path.removePrefix("/dl/")) ?: return empty(404)
            return WebResourceResponse(d.mime, null, 200, "OK", mapOf("Cache-Control" to "no-store"), d.stream)
        }
        val name = path.removePrefix("/assets/")
        if (name == path || name.isEmpty() || ".." in name) return empty(404)
        val mime = MIME[name.substringAfterLast('.', "")] ?: return empty(404)
        val body = try { activity.assets.open(name) } catch (e: FileNotFoundException) { return empty(404) }
        val headers = if (mime == "text/html") mapOf("Content-Security-Policy" to CSP, "Referrer-Policy" to "no-referrer") else emptyMap()
        val text = mime.startsWith("text/") || mime == "image/svg+xml"
        return WebResourceResponse(mime, if (text) "utf-8" else null, 200, "OK", headers + ("Cache-Control" to "no-cache"), body)
    }

    companion object {
        const val PAGE_TIMEOUT = 15_000L
        const val HOST = "appassets.androidplatform.net"      // reserved by Google for this use, never resolves
        const val ORIGIN = "https://$HOST"
        const val CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; " +
            "img-src 'self' http: https: data: blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
        private val MIME = mapOf(
            "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "svg" to "image/svg+xml", "png" to "image/png",
            "webp" to "image/webp", "jpg" to "image/jpeg", "woff2" to "font/woff2", "woff" to "font/woff", "json" to "application/json",
        )

        fun isOurs(u: Uri) = u.scheme == "https" && u.host == HOST && u.port == -1 && u.path.orEmpty().startsWith("/assets/")

        private fun empty(status: Int) =
            WebResourceResponse("text/plain", "utf-8", status, if (status == 404) "Not Found" else "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        /** A JavaScript string. JSON allows U+2028 and U+2029 as they are, older engines do not. */
        fun literal(s: String): String = JSONObject.quote(s).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    }
}
