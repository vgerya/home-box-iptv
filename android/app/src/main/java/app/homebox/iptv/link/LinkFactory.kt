package app.homebox.iptv.link

import android.content.Context
import app.homebox.iptv.bridge.Download
import app.homebox.iptv.bridge.Events
import app.homebox.iptv.bridge.LinkApi
import org.json.JSONObject
import java.io.InputStream

/** Placeholder of the player engineer. The link engineer replaces this file; keep the signature of createLink. */
fun createLink(context: Context, events: Events, tv: Boolean): LinkApi = object : LinkApi {
    private fun no(event: String, reqId: String) =
        events.emit(event, JSONObject().put("reqId", reqId).put("ok", false).put("code", "NO_LINK"))
    override fun fetchText(reqId: String, url: String, options: JSONObject) = no("net", reqId)
    override fun postOpen() = "none"
    override fun postAppend(token: String, chunk: String) {}
    override fun fetchEpg(reqId: String, url: String, channels: String) = no("epg", reqId)
    override fun cancel(reqId: String) {}
    override fun adopt(source: () -> InputStream) = "none"
    override fun open(token: String): Download? = null
    override fun drop(token: String) {}
    override fun startLink() = events.emit("link", JSONObject())
    override fun report(state: JSONObject) {}
    override fun ackCommand(id: Long) {}
    override fun resetPage() {}
    override fun setVisible(visible: Boolean) {}
    override fun close() {}
}
