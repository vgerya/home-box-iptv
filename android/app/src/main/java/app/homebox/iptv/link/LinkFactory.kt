package app.homebox.iptv.link

import android.content.Context
import app.homebox.iptv.bridge.Download
import app.homebox.iptv.bridge.Events
import app.homebox.iptv.bridge.LinkApi
import app.homebox.iptv.net.DlStore
import app.homebox.iptv.net.NetService
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** Joins net/, epg/ and link/ for the WebView host. The page for the phone is made by phone-page.gradle. */
fun createLink(context: Context, events: Events, tv: Boolean): LinkApi {
    val app = context.applicationContext
    return LinkBridge(File(app.cacheDir, "bridge"), events, tv) { app.assets.open("phone.html").use { it.readBytes() } }
}

internal class LinkBridge(cache: File, private val events: Events, private val tv: Boolean, page: () -> ByteArray) : LinkApi {
    private val store = DlStore(cache)
    private val epgRequests = ConcurrentHashMap<String, Boolean>()
    // Everything that starts or stops things goes through one thread: in order, and never the network on the UI thread.
    private val work = Executors.newSingleThreadExecutor { Thread(it, "homebox-bridge").apply { isDaemon = true } }
    private val bytes by lazy { page() }

    private val net = NetService(store) { reqId, token, code ->
        val data = JSONObject().put("reqId", reqId).put("ok", token != null)
        if (token != null) data.put("token", token) else data.put("code", code)
        events.emit(if (epgRequests.remove(reqId) != null) "epg" else "net", data)
    }

    private val server = LinkServer({ bytes }, store, onInfo = { events.emit("link", JSONObject(it.json())) }) { events.emit("link", JSONObject().put("cmd", JSONObject(it))) }

    override fun fetchText(reqId: String, url: String, options: JSONObject) =
        net.fetchText(reqId, url, options.optString("userAgent"), options.optString("referrer"))

    override fun postOpen() = store.put(ByteArray(0))
    override fun postAppend(token: String, chunk: String) = store.append(token, chunk)

    override fun fetchEpg(reqId: String, url: String, channels: String) {
        epgRequests[reqId] = true
        net.fetchEpg(reqId, url, channels)
    }

    override fun cancel(reqId: String) = net.cancel(reqId)
    override fun adopt(source: () -> InputStream) = store.adopt(source)
    override fun open(token: String) = store.take(token)?.let { Download(it) }
    override fun drop(token: String) = store.drop(token)

    override fun startLink() = work.execute {
        val info = if (tv) server.start() else null
        events.emit("link", if (info == null) JSONObject() else JSONObject(info.json()))
        if (info != null) server.pageReady()
    }

    override fun report(state: JSONObject) = state.toString().let { text -> work.execute { server.report(text) } }
    override fun ackCommand(id: Long) = work.execute { server.ack(id) }

    override fun resetPage() {
        net.reset()
        epgRequests.clear()
        store.clear()
        work.execute { server.pageRestarted() }
    }

    override fun setVisible(visible: Boolean) = work.execute { server.setVisible(visible) }

    override fun close() {
        net.stop()
        work.execute { server.close() }
        work.shutdown()
    }
}
