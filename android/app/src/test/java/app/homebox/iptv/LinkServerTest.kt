package app.homebox.iptv

import app.homebox.iptv.Upstream.Companion.raw
import app.homebox.iptv.link.LinkServer
import app.homebox.iptv.net.DlStore
import app.homebox.iptv.net.Json
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.ServerSocket
import java.net.Socket
import java.nio.file.Files
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class LinkServerTest {
    private val key = "482913"
    private val dir: File = Files.createTempDirectory("hb").toFile()
    private val store = DlStore(dir)
    private val got = LinkedBlockingQueue<Map<String, Any?>>()
    private var server: LinkServer? = null
    private var port = 0

    private fun options(lockMs: Long = 300000, queue: Int = 20, textBody: Long = 60000000, readMs: Int = 20000) =
        LinkServer.Options(firstPort = 18899, lastPort = 18960, key = key, lockMs = lockMs, queue = queue, textBody = textBody, jsonBody = 1000, readMs = readMs)

    private fun begin(o: LinkServer.Options = options(), ready: Boolean = true) {
        server = LinkServer({ "<html>page</html>".toByteArray() }, store, o) { got.add(Json.parseObject(it)!!) }
        port = server!!.start()!!.port
        if (ready) server!!.pageReady()
    }

    @After fun end() { server?.close(); dir.deleteRecursively() }

    private fun call(method: String, path: String, body: String? = null, k: String? = key, host: String = "192.168.1.5:8899", type: String = "application/json", length: Int? = null): Upstream.Companion.Answer {
        val b = (body ?: "").toByteArray()
        val head = "$method $path HTTP/1.1\r\nHost: $host\r\n" + (if (k != null) "X-Key: $k\r\n" else "") +
            (if (body != null) "Content-Type: $type\r\nContent-Length: ${length ?: b.size}\r\n" else "") + "\r\n"
        return raw(port, head.toByteArray() + b)
    }
    private fun Upstream.Companion.Answer.json() = Json.parseObject(body)!!
    private fun code(a: Upstream.Companion.Answer) = "${a.status} ${a.json()["code"]}"
    private fun next() = got.poll(5, TimeUnit.SECONDS)!!
    private fun none() = assertNull(got.poll(300, TimeUnit.MILLISECONDS))
    private fun add(url: String) = call("POST", "/api/add", Json.write(mapOf("url" to url))).json()["id"] as Long
    private fun status(id: Long) = call("GET", "/api/state?id=$id").json().let { "${it["status"]}${it["code"]}" }

    @Test fun keyAndPage() {
        begin()
        val page = call("GET", "/?k=000000", k = null)
        assertEquals("<html>page</html>", page.body)
        assertTrue(page.headers["content-security-policy"]!!.startsWith("default-src 'none'"))
        assertEquals("401 BAD_KEY", code(call("GET", "/api/state", k = null)))
        assertEquals("401 BAD_KEY", code(call("GET", "/api/state", k = "000000")))
        val ok = call("GET", "/api/state")
        assertEquals(200, ok.status)
        assertNull(ok.headers["access-control-allow-origin"])
        assertEquals("no-store", ok.headers["cache-control"])
        for (p in listOf("/api/nothing", "/../../etc/passwd", "/tv/info", "/tv/fetch?url=http://a.tv")) assertEquals(p, 404, call("GET", p).status)
        assertEquals(404, call("HEAD", "/").status)
    }

    @Test fun lockout() {
        begin(options(lockMs = 700))
        repeat(2) {
            for (i in 0..6) assertEquals("401 BAD_KEY", code(call("GET", "/api/state", k = "00000$i")))
            if (it == 0) assertEquals(200, call("GET", "/api/state").status)
        }
        assertEquals("429 LOCKED", code(call("GET", "/api/state", k = "000009")))
        assertEquals("the right code does not help", "429 LOCKED", code(call("GET", "/api/state")))
        Thread.sleep(800)
        assertEquals(200, call("GET", "/api/state").status)
    }

    @Test fun manyAddressesTogether() {
        // 127.0.0.x: every try comes from another address
        val shown = LinkedBlockingQueue<LinkServer.Info>()
        val o = LinkServer.Options(firstPort = 18899, lastPort = 18960, key = key, wrongTotal = 20, pauseMs = 700)
        server = LinkServer({ ByteArray(0) }, store, o, onInfo = { shown.add(it) }) { got.add(Json.parseObject(it)!!) }
        port = server!!.start()!!.port
        fun from(n: Int, k: String) = Socket(java.net.InetAddress.getByName("127.0.0.1"), port, java.net.InetAddress.getByName("127.0.0.$n"), 0).use { c ->
            c.getOutputStream().write("GET /api/state HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Key: $k\r\n\r\n".toByteArray())
            String(c.getInputStream().readBytes()).substring(9, 12).toInt()
        }
        for (n in 2..20) assertEquals(401, from(n, "000000"))
        assertEquals(200, from(50, key))
        assertEquals(429, from(21, "000000"))
        val info = shown.poll(5, TimeUnit.SECONDS)!!
        assertNotEquals(key, info.key)
        assertTrue(info.url.endsWith("?k=" + info.key))
        assertEquals("a pause for everybody", 429, from(51, info.key))
        Thread.sleep(800)
        assertEquals("the old code is gone", 401, from(51, key))
        assertEquals(200, from(51, info.key))
        assertEquals("the server gives the same", info.url, server!!.start()!!.url)
    }

    @Test fun host() {
        begin()
        for (h in listOf("evil.example", "evil.example:8899", "127.0.0.1.evil.example", "", ".")) assertEquals(h, "403 BAD_HOST", code(call("GET", "/api/state", host = h)))
        for (h in listOf("192.168.1.5:8899", "localhost", "[::1]:8899")) assertEquals(h, 200, call("GET", "/", host = h).status)
        assertEquals("403 BAD_HOST", code(raw(port, "GET / HTTP/1.1\r\n\r\n".toByteArray())))
        assertEquals(400, raw(port, "GET / HTTP/1.1\r\nHost: 1.1.1.1\r\nHost: evil.example\r\n\r\n".toByteArray()).status)
    }

    @Test fun limits() {
        begin(options(textBody = 5000, readMs = 500))
        val playlist = "#EXTM3U\n" + "x".repeat(3000)
        assertEquals("413 TOO_BIG", code(call("POST", "/api/rename", Json.write(mapOf("id" to "x", "name" to "y".repeat(2000))))))
        assertEquals("413 TOO_BIG", code(call("POST", "/api/add?name=a", playlist + playlist, type = "text/plain;charset=UTF-8")))
        assertEquals("the answer arrives although the body is not read", "401 BAD_KEY", code(call("POST", "/api/add", "#EXTM3U" + "x".repeat(3000000), k = "1", type = "text/plain")))
        assertEquals("400 NOT_M3U", code(call("POST", "/api/add", "<html>", type = "text/plain")))
        assertEquals("400 EMPTY", code(call("POST", "/api/add", " \n", type = "text/plain")))
        for (b in listOf("{oops", "[]", "")) assertEquals("400 BAD_REQUEST", code(call("POST", "/api/rename", b)))
        assertEquals("400 BAD_URL", code(call("POST", "/api/add", "{\"url\":\"javascript:alert(1)\"}")))
        assertEquals("400 BAD_LOGIN", code(call("POST", "/api/add", "{\"server\":\"x.tv\",\"user\":\"\",\"pass\":\"\"}")))
        assertEquals("404 NO_PLAYLIST", code(call("POST", "/api/remove", "{\"id\":\"nope\"}")))
        assertEquals(431, raw(port, ("GET / HTTP/1.1\r\nX: " + "a".repeat(20000)).toByteArray()).status)
        assertEquals(411, raw(port, "POST /api/add HTTP/1.1\r\nHost: 1.1.1.1\r\nX-Key: $key\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n".toByteArray()).status)
        for (r in listOf("\r\n\r\n", "GET http://a/ HTTP/1.1\r\n\r\n", "GET / HTTP/1.1\r\nHost: 1.1.1.1\r\nContent-Length: -5\r\n\r\n")) assertEquals(r, 400, raw(port, r.toByteArray()).status)
        // a sender that stops half-way is dropped and leaves no file
        Socket("127.0.0.1", port).use { c ->
            c.soTimeout = 5000
            c.getOutputStream().write("POST /api/add HTTP/1.1\r\nHost: 1.1.1.1\r\nX-Key: $key\r\nContent-Type: text/plain\r\nContent-Length: 4000\r\n\r\n#EXTM3U".toByteArray())
            assertEquals(-1, c.getInputStream().read())
        }
        assertEquals(0, File(dir, "dl").list()!!.size)
        none()
    }

    @Test fun manyIdleConnectionsDoNotStopTheServer() {
        begin(options(readMs = 700))
        val idle = List(60) { Socket("127.0.0.1", port) }
        Thread.sleep(1500)
        assertEquals(200, call("GET", "/api/state").status)
        idle.forEach { it.close() }
    }

    @Test fun commandsWaitForThePage() {
        begin(options(queue = 3), ready = false)
        val a = add("http://a.tv/1.m3u"); val b = add("http://a.tv/2.m3u")
        assertEquals(false, call("GET", "/api/state").json()["tv"])
        add("http://a.tv/3")
        assertEquals("503 BUSY", code(call("POST", "/api/add", "{\"url\":\"http://a.tv/4\"}")))
        none()
        server!!.pageReady()
        assertEquals(listOf(a, b), listOf(next(), next()).map { it["id"] }); next()
        assertEquals("waiting", status(a))
        server!!.ack(a)
        assertEquals("loading", status(a))
        server!!.report("{\"status\":\"ok\",\"count\":1248,\"addId\":$a}")
        server!!.report("{\"status\":\"error\",\"code\":\"HTTP_403\",\"addId\":$b}")
        assertEquals(1248L, call("GET", "/api/state?id=$a").json()["count"])
        assertEquals("errorHTTP_403", status(b))
        server!!.setVisible(false)
        call("GET", "/api/state?hello=1"); none()
        server!!.setVisible(true)
        assertEquals("phone", next()["type"])
        server!!.report("{\"status\":\"ok\",\"count\":9,\"addId\":77}")
        assertEquals("a result from before a restart", "ok", status(77))
    }

    @Test fun pageRestartedWhileLoading() {
        begin()
        val text = "#EXTM3U\n#EXTINF:-1,Я\nhttp://a.tv/1\n"
        val url = add("http://a.tv/1")
        val file = call("POST", "/api/add?name=%D0%9C%D0%BE%D0%B9.m3u8", text, type = "text/plain;charset=UTF-8").json()["id"] as Long
        val sent = listOf(next(), next())
        assertEquals("Мой", sent[1]["name"])
        assertNull(sent[1]["again"])
        fun read(c: Map<String, Any?>) = store.take(c["token"] as String)?.use { it.readBytes().toString(Charsets.UTF_8) }
        assertEquals(text, read(sent[1]))
        server!!.ack(url); server!!.ack(file)
        server!!.pageRestarted(); store.clear()
        none()
        server!!.pageReady()
        val again = listOf(next(), next())
        assertEquals(listOf(url to true, file to true), again.map { it["id"] to it["again"] })
        assertEquals(text, read(again[1]))
        server!!.ack(url); server!!.ack(file)
        server!!.report("{\"status\":\"error\",\"code\":\"CANCELLED\",\"addId\":$url}")
        server!!.pageRestarted(); server!!.pageReady()
        none()
        assertEquals("errorCANCELLED", status(url))
        assertEquals("only once", "errorINTERRUPTED", status(file))
        assertEquals(0, File(dir, "dl").list()!!.size)
        // not confirmed: sent again as well
        val c = add("http://a.tv/3")
        next(); server!!.pageRestarted(); server!!.pageReady()
        next().let { assertEquals(c to true, it["id"] to it["again"]) }
        server!!.pageRestarted(); server!!.pageReady()
        none()
        assertEquals("errorINTERRUPTED", status(c))
    }

    @Test fun xtreamAndEdits() {
        begin()
        call("POST", "/api/add", Json.write(mapOf("server" to "tv.example.com:8080/", "user" to "u", "pass" to "p&1")))
        next().let {
            assertEquals("http://tv.example.com:8080/get.php?username=u&password=p%261&type=m3u_plus&output=ts", (it["source"] as Map<*, *>)["url"])
            assertEquals("http://tv.example.com:8080/xmltv.php?username=u&password=p%261", it["epgUrl"])
            assertEquals("tv.example.com", it["name"])
        }
        add("Ссылка http://host.tv/a.m3u?username=joe&password=pw1")
        assertEquals("http://host.tv/a.m3u?username=joe&password=pw1", (next()["source"] as Map<*, *>)["url"])
        val url = "http://bob:hunter2@www.tv.example/tok3n/get.php?username=bob&password=s3cret"
        server!!.report(Json.write(mapOf("playlists" to listOf(mapOf("id" to "p1", "name" to "Дом", "count" to 5, "source" to mapOf("type" to "url", "url" to url)), mapOf("id" to "p2", "name" to "F", "source" to mapOf("type" to "text"))))))
        val st = call("GET", "/api/state")
        assertEquals(listOf("tv.example", ""), (st.json()["playlists"] as List<*>).map { (it as Map<*, *>)["host"] })
        assertFalse(Regex("hunter2|s3cret|tok3n|bob").containsMatchIn(st.body))
        assertEquals(200, call("POST", "/api/rename", "{\"id\":\"p1\",\"name\":\" Дача \"}").status)
        assertEquals(200, call("POST", "/api/remove", "{\"id\":\"p2\"}").status)
        assertEquals(listOf("rename", "p1", "Дача"), next().let { listOf(it["type"], it["playlistId"], it["name"]) })
        assertEquals(listOf("remove", "p2"), next().let { listOf(it["type"], it["playlistId"]) })
        assertEquals(listOf("Дача"), (call("GET", "/api/state").json()["playlists"] as List<*>).map { (it as Map<*, *>)["name"] })
    }

    @Test fun portsAndRestart() {
        ServerSocket(18899).use {
            server = LinkServer({ ByteArray(0) }, store, LinkServer.Options(firstPort = 18899, lastPort = 18960)) { }
            val a = server!!.start()!!
            assertNotEquals(18899, a.port)
            assertTrue(a.url, Regex("http://[\\d.]+:${a.port}/\\?k=\\d{6}").matches(a.url))
            assertEquals("the same while it runs", a.url, server!!.start()!!.url)
            server!!.stop()
            assertNotEquals("a new code after a stop", a.key, server!!.start()!!.key)
            assertNull(LinkServer({ ByteArray(0) }, store, LinkServer.Options(firstPort = 18899, lastPort = 18899)) { }.start())
        }
    }
}
