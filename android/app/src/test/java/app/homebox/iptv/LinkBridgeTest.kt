package app.homebox.iptv

import app.homebox.iptv.bridge.Events
import app.homebox.iptv.link.LinkBridge
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** The contract of bridge/LinkApi.kt as native.js uses it. */
class LinkBridgeTest {
    private val got = LinkedBlockingQueue<Pair<String, JSONObject>>()
    private val events = Events { e, d -> got.add(e to d) }
    private fun next() = got.poll(8, TimeUnit.SECONDS)!!

    @Test fun phoneToPage() {
        val dir = Files.createTempDirectory("hb").toFile()
        val api = LinkBridge(dir, events, true) { "page".toByteArray() }
        try {
            api.startLink()
            val (event, info) = next()
            assertEquals("link", event)
            assertTrue(info.getString("url").endsWith("/?k=" + info.getString("key")))
            val port = info.getInt("port")
            fun post(path: String, type: String, body: String) = Upstream.raw(port, ("POST $path HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Key: ${info.getString("key")}\r\nContent-Type: $type\r\n" +
                "Content-Length: ${body.length}\r\n\r\n$body").toByteArray())
            val id = JSONObject(post("/api/add?name=f.m3u", "text/plain", "#EXTM3U x").body).getLong("id")
            val cmd = next().second.getJSONObject("cmd")
            assertEquals(id, cmd.getLong("id"))
            assertEquals("text", cmd.getJSONObject("source").getString("type"))
            assertTrue(cmd.getLong("at") > 1600000000000)
            assertEquals("#EXTM3U x", api.open(cmd.getString("token"))!!.stream.readBytes().decodeToString())
            api.ackCommand(id)
            api.report(JSONObject().put("status", "ok").put("count", 1).put("addId", id))
            api.resetPage(); api.startLink()
            assertEquals("the address stays", info.getString("url"), next().second.getString("url"))
            assertNull("done: not sent again", got.poll(300, TimeUnit.MILLISECONDS))
        } finally { api.close(); dir.deleteRecursively() }
    }

    @Test fun phoneModeHasNoServer() {
        val dir = Files.createTempDirectory("hb").toFile()
        val api = LinkBridge(dir, events, false) { ByteArray(0) }
        api.startLink()
        assertEquals("{}", next().second.toString())
        val list = api.postOpen()
        api.postAppend(list, "{\"id\":\"1\",\"name\":\"A\"}\n")
        api.fetchEpg("7", "http://127.0.0.1:1/x", list)
        next().let { (e, d) -> assertEquals("epg", e); assertEquals("7", d.getString("reqId")); assertEquals("BAD_URL", d.getString("code")); assertEquals(false, d.getBoolean("ok")) }
        api.fetchText("8", "nothing", JSONObject())
        next().let { (e, d) -> assertEquals("net", e); assertEquals("BAD_URL", d.getString("code")) }
        assertNotNull(api.open(api.adopt { "x".byteInputStream() }))
        assertNull(api.open("none"))
        api.close(); dir.deleteRecursively()
    }
}
