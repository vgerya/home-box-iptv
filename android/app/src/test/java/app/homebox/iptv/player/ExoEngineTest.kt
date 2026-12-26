package app.homebox.iptv.player

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import kotlin.concurrent.thread

/** The real ExoPlayer against a small server: what it asks for and how it reports errors. Nothing is decoded here. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ExoEngineTest {
    private val asked = Collections.synchronizedList(ArrayList<String>())
    private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    init {
        thread(isDaemon = true) {
            while (!server.isClosed) {
                val c = try { server.accept() } catch (e: java.io.IOException) { break }
                thread(isDaemon = true) { c.use { runCatching { answer(it) } } }
            }
        }
    }
    private fun answer(c: Socket) {
        val r = c.getInputStream().bufferedReader()
        val path = r.readLine().split(" ")[1]
        val h = HashMap<String, String>()
        while (true) { val l = r.readLine(); if (l.isNullOrEmpty()) break; h[l.substringBefore(':').lowercase()] = l.substringAfter(':').trim() }
        asked += "$path ua=${h["user-agent"]} ref=${h["referer"]} auth=${h["authorization"]}"
        val (status, body) = when (path) {
            "/moved.m3u8" -> 302 to ""
            "/closed.m3u8" -> 403 to ""
            "/live/1", "/list.m3u8" -> 200 to "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:7\n#EXTINF:4,\nseg7.ts\n"
            "/page.ts" -> 200 to "<html>" + "x".repeat(5000)
            else -> 404 to ""
        }
        c.getOutputStream().write("HTTP/1.1 $status X\r\nLocation: /list.m3u8\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body".toByteArray())
    }
    private val base = "127.0.0.1:" + server.localPort
    private val engine = RuntimeEnvironment.getApplication().let { ExoEngine(it, VideoBox(it)) }
    @After fun end() { engine.release(); server.close() }

    private fun run(url: String, until: (List<String>) -> Boolean): List<String> {
        val out = ArrayList<String>()
        engine.open(Channel(1, "a", "a", url, "UA/1", "http://ref/"), object : Engine.Sink {
            override fun playing() { out += "playing" }
            override fun buffering() {}
            override fun tick() {}
            override fun ended() { out += "ended" }
            override fun fail(code: String) { out += code }
            override fun size(w: Int, h: Int) {}
            override fun subtitle(text: String) {}
            override fun pausedBySystem() {}
            override fun notice(code: String) {}
        })
        val end = System.currentTimeMillis() + 15_000
        while (!until(out) && System.currentTimeMillis() < end) { ShadowLooper.idleMainLooper(20, java.util.concurrent.TimeUnit.MILLISECONDS); Thread.sleep(10) }
        engine.close()
        return out
    }

    @Test fun headersAndLogin() {
        run("http://us:p%40s@$base/moved.m3u8") { asked.any { a -> a.startsWith("/seg7.ts") } }
        for (p in listOf("/moved.m3u8", "/list.m3u8", "/seg7.ts"))
            assertTrue("$p in $asked", asked.contains("$p ua=UA/1 ref=http://ref/ auth=Basic dXM6cEBz"))
    }
    @Test fun codes() {
        assertEquals(listOf("NOT_FOUND"), run("http://$base/gone.ts") { it.isNotEmpty() })
        assertEquals(listOf("HTTP_403"), run("http://$base/closed.m3u8") { it.isNotEmpty() })
        assertEquals(listOf("NET"), run("http://127.0.0.1:1/x.ts") { it.isNotEmpty() })
        assertEquals(listOf("FORMAT"), run("rtmp://$base/x") { it.isNotEmpty() })
        assertEquals(listOf("BAD_URL"), run("nonsense") { it.isNotEmpty() })
    }
    @Test fun aPlaylistWithoutExtensionIsTriedAsHls() {
        run("http://$base/live/1") { asked.any { a -> a.startsWith("/live/seg7.ts") } }
        assertTrue(asked.toString(), asked.any { it.startsWith("/live/seg7.ts") })
    }
    @Test fun bufferFollowsTheHeap() { assertEquals(24 shl 20, ExoEngine.bufferBytes(96L shl 20)); assertEquals(64 shl 20, ExoEngine.bufferBytes(512L shl 20)) }
    @Test fun aWebPageIsNotAStream() = assertEquals(listOf("FORMAT"), run("http://$base/page.ts") { it.isNotEmpty() })
}
