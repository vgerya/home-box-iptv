package app.homebox.iptv

import app.homebox.iptv.net.Cancel
import app.homebox.iptv.net.DlStore
import app.homebox.iptv.net.Downloader
import app.homebox.iptv.net.ExtraCa
import app.homebox.iptv.net.Json
import app.homebox.iptv.net.Links
import app.homebox.iptv.net.NetError
import app.homebox.iptv.net.NetService
import app.homebox.iptv.net.PlaylistFetch
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class NetTest {
    private val dir: File = Files.createTempDirectory("hb").toFile()
    private val m3u = "#EXTM3U\n" + "#EXTINF:-1,Канал ё\nhttp://a.tv/1\n".repeat(30000)

    private val up = Upstream { path, _, out ->
        val body = m3u.toByteArray(); val gz = Upstream.gzip(body)
        fun ok(b: ByteArray, more: String = "") = out.send(b, more = more)
        when (path) {
            "/m" -> ok(body)
            "/file.gz" -> ok(gz)
            "/enc" -> ok(gz, "Content-Encoding: gzip\r\n")
            "/both" -> ok(Upstream.gzip(gz), "Content-Encoding: gzip\r\n")
            "/r1" -> out.go("r2?x=1")
            "/r2?x=1" -> out.go("http://localhost:${url.substringAfterLast(':')}/%D1%82")
            "/%D1%82" -> ok(body)
            "/raw" -> { out.write("HTTP/1.1 302 Found\r\nLocation: /т\r\nContent-Length: 0\r\n\r\n".toByteArray()); out.flush() }
            "/loop" -> out.go("/loop")
            "/evil" -> out.go("file:///etc/passwd")
            "/403" -> out.send(ByteArray(0), "403 Forbidden")
            "/html" -> ok("<html>router password</html>".toByteArray())
            "/empty" -> ok(" \n".toByteArray())
            "/hang" -> Thread.sleep(5000)
            "/stall" -> { out.send(body.copyOf(9000), length = 99999); Thread.sleep(5000) }
            "/cut" -> out.send(body.copyOf(9000), length = 99999)
            "/badgz" -> ok(gz.copyOf(40) + ByteArray(400) { 7 })
            "/shortgz" -> ok(gz.copyOf(gz.size / 2))
            "/bomb" -> ok(Upstream.gzip(ByteArray(20000000) { 32 }))
            "/cp1251" -> ok(m3u.toByteArray(charset("windows-1251")))
            "/utf16" -> ok(byteArrayOf(-1, -2) + m3u.toByteArray(Charsets.UTF_16LE))
            else -> out.send(ByteArray(0), "404 Not Found")
        }
    }

    @After fun close() { up.close(); dir.deleteRecursively() }

    private fun downloader(idle: Int = 700, total: Long = 60000) = Downloader(allowLoopback = true, idleMs = idle, totalMs = total)
    private fun get(url: String, d: Downloader = downloader(), max: Long = 5000000): String {
        val out = ByteArrayOutputStream()
        return try { d.get(url, Downloader.Options(max, max), Cancel()) { b, n -> out.write(b, 0, n) }; out.toString("UTF-8") } catch (e: NetError) { e.code }
    }

    @Test fun downloads() {
        for (p in listOf("/m", "/file.gz", "/enc", "/both", "/r1", "/raw", "/т")) assertEquals(p, m3u, get(up.url + p))
        for ((p, code) in listOf("/403" to "HTTP_403", "/none" to "HTTP_404", "/loop" to "REDIRECTS", "/evil" to "BAD_URL", "/hang" to "TIMEOUT", "/stall" to "TIMEOUT",
            "/cut" to "NET", "/badgz" to "BAD_GZIP", "/shortgz" to "BAD_GZIP", "/bomb" to "TOO_BIG")) assertEquals(p, code, get(up.url + p))
        assertEquals("NET", get("http://127.0.0.1:1/"))
        assertEquals("NET", get("http://no-such-host.invalid/"))
        for (u in listOf("ftp://a.tv/", "http://", "http://a.tv:99999/", "nothing")) assertEquals(u, "BAD_URL", get(u))
        assertEquals("TIMEOUT", get(up.url + "/stall", downloader(idle = 3000, total = 100)).let { if (it == "TIMEOUT") it else it.take(20) })
    }

    @Test fun ownAddressesAreRefused() {
        val d = Downloader()
        for (h in listOf(up.url, up.url.replace("127.0.0.1", "localhost"), "http://[::1]:80", "http://0.0.0.0", "http://169.254.1.1")) assertEquals(h, "BAD_URL", get("$h/m", d))
    }

    @Test fun loginAndHeaders() {
        get(up.url.replace("//", "//bob:p%40ss@") + "/m")
        assertEquals("Basic Ym9iOnBAc3M=", up.last["authorization"])
        assertTrue(up.last["user-agent"]!!.contains("HomeBoxIPTV"))
        get(up.url.replace("//", "//bob:x@") + "/r1")                          // r1 ends on another host name
        assertNull(up.last["authorization"])
        downloader().get(up.url + "/m", Downloader.Options(9000000, 9000000, "VLC\r\nX: 1", "http://r.tv"), Cancel()) { _, _ -> }
        assertEquals("VLCX: 1", up.last["user-agent"])
        assertEquals("http://r.tv", up.last["referer"])
        assertArrayEquals(java.util.Base64.getEncoder().encode("a".toByteArray()), Downloader.base64("a".toByteArray()).toByteArray())
    }

    @Test fun redirectAddresses() {
        for ((to, want) in listOf("/x" to "http://a.tv:81/x", "x" to "http://a.tv:81/d/x", "../x?q" to "http://a.tv:81/x?q", "?z=1" to "http://a.tv:81/d/p?z=1", "//b.tv/y" to "http://b.tv/y",
            "https://b.tv/ т" to "https://b.tv/ т")) assertEquals(to, want, Downloader.resolve("http://a.tv:81/d/p?q=1", to))
    }

    @Test fun extraRoots() { assertEquals(4, ExtraCa.ROOTS.size); assertNotNull(ExtraCa.factory); assertNotNull(ExtraCa.withSystem()) }

    /** The default for Android 6: one more root is trusted, everything else is checked as before. */
    @Test fun extraRootsKeepTheChecks() {
        fun certificate(name: String): Pair<javax.net.ssl.SSLServerSocket, String> {
            val file = File(dir, "$name.ks")
            val tool = File(System.getProperty("java.home"), "bin/keytool").path
            assertEquals(0, ProcessBuilder(tool, "-genkeypair", "-alias", "a", "-keyalg", "EC", "-dname", "CN=$name", "-ext", "SAN=dns:$name", "-storetype", "PKCS12",
                "-keystore", file.path, "-storepass", "secret").redirectErrorStream(true).redirectOutput(File(dir, "log")).start().waitFor())
            val store = java.security.KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, "secret".toCharArray()) } }
            val keys = javax.net.ssl.KeyManagerFactory.getInstance(javax.net.ssl.KeyManagerFactory.getDefaultAlgorithm()).apply { init(store, "secret".toCharArray()) }
            val server = javax.net.ssl.SSLContext.getInstance("TLS").apply { init(keys.keyManagers, null, null) }.serverSocketFactory.createServerSocket(0) as javax.net.ssl.SSLServerSocket
            kotlin.concurrent.thread(isDaemon = true) {
                while (!server.isClosed) try { server.accept().use { c -> Upstream.head(c.getInputStream()); c.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".toByteArray()) } } catch (e: Exception) { /* refused by the client */ }
            }
            val pem = "-----BEGIN CERTIFICATE-----\n" + java.util.Base64.getMimeEncoder().encodeToString(store.getCertificate("a").encoded) + "\n-----END CERTIFICATE-----\n"
            return server to pem
        }
        val (good, goodPem) = certificate("localhost")
        val (other, otherPem) = certificate("other.example")
        fun url(s: java.net.ServerSocket) = "https://localhost:${s.localPort}/"
        val before = javax.net.ssl.HttpsURLConnection.getDefaultSSLSocketFactory()
        try {
            assertEquals("TLS", get(url(good)))
            javax.net.ssl.HttpsURLConnection.setDefaultSSLSocketFactory(ExtraCa.LazyFactory { ExtraCa.withSystem(ExtraCa.ROOTS + goodPem + otherPem) })
            assertEquals("ok", get(url(good)))
            assertEquals("the name must match", "TLS", get(url(other)))
            javax.net.ssl.HttpsURLConnection.setDefaultSSLSocketFactory(ExtraCa.LazyFactory { ExtraCa.withSystem() })
            assertEquals("an unknown root stays unknown", "TLS", get(url(good)))
        } finally { javax.net.ssl.HttpsURLConnection.setDefaultSSLSocketFactory(before); good.close(); other.close() }
    }

    @Test fun playlistsBecomeUtf8() {
        val store = DlStore(dir)
        val f = PlaylistFetch(downloader())
        fun text(p: String) = try { f.toFile(up.url + p, "", "", Cancel(), store::temp).readText() } catch (e: NetError) { e.code }
        assertEquals(m3u, text("/m"))
        assertEquals(m3u, text("/cp1251"))
        assertEquals(m3u, text("/utf16").removePrefix("\ufeff"))
        assertEquals("NOT_M3U", text("/html"))
        assertEquals("EMPTY", text("/empty"))
        assertEquals("no files are left behind", 3, File(dir, "dl").list()!!.size)
    }

    @Test fun service() {
        val store = DlStore(dir)
        val results = LinkedBlockingQueue<Triple<String, String?, String?>>()
        val net = NetService(store, downloader(4000), downloader(4000)) { id, token, code -> results.add(Triple(id, token, code)) }
        fun next() = results.poll(10, TimeUnit.SECONDS)!!
        net.fetchText("1", up.url + "/m")
        val r = next()
        assertEquals("1", r.first)
        assertEquals(m3u, store.take(r.second!!)!!.use { it.readBytes() }.toString(Charsets.UTF_8))
        assertNull("once", store.take(r.second!!))
        net.fetchText("2", up.url + "/hang")
        Thread.sleep(200)
        val t = System.nanoTime()
        net.cancel("2")
        assertEquals(Triple("2", null, "CANCELLED"), next())
        assertTrue("stops at once", System.nanoTime() - t < 1500000000)
        net.fetchText("3", up.url + "/hang"); Thread.sleep(100); net.reset()
        assertNull("no answer to the old page", results.poll(1, TimeUnit.SECONDS))
        net.fetchEpg("4", up.url + "/m", "nope"); assertEquals("BAD_REQUEST", next().third)
        val list = store.put(ByteArray(0)); store.append(list, "{\"id\":1,\"name\":\"A\"}\n"); store.append(list, "{\"id\":2,\"name\":\"B\"}\n")
        net.fetchEpg("5", up.url + "/m", list); assertEquals("BAD_XML", next().third)
        assertNull("the list is released", store.take(list))
        net.stop()
    }

    @Test fun storeLimits() {
        var now = 0L
        val store = DlStore(dir, keepMs = 1000) { now }
        val a = store.put("a".toByteArray())
        val keep = store.publish(store.temp().also { it.writeText("k") }, keep = true)
        val shared = store.adopt { "s".byteInputStream() }
        now = 2000
        store.sweep()
        assertNull(store.take(a))
        store.clear()
        repeat(2) { assertEquals("k", store.take(keep)!!.use { s -> s.readBytes() }.toString(Charsets.UTF_8)) }
        store.drop(keep); assertNull(store.take(keep))
        assertEquals("s", store.take(shared)!!.readBytes().toString(Charsets.UTF_8)); assertNull(store.take(shared))
        assertNull(store.take("../../etc/passwd"))
        val broken = store.adopt { throw SecurityException() }
        assertNull(store.take(broken))
        assertEquals(0, File(dir, "dl").list()!!.size)
        File(dir, "dl/old").writeText("x"); DlStore(dir); assertFalse(File(dir, "dl/old").exists())
    }

    @Test fun json() {
        val s = "{\"a\":[1,-2.5,true,null,\"\\u0436\\n\\\"\\\\/\"],\"b\":{},\"c\":[]}"
        assertEquals("{\"a\":[1,-2.5,true,null,\"ж\\n\\\"\\\\/\"],\"b\":{},\"c\":[]}", Json.write(Json.parse(s)))
        assertEquals("\"\\ud83d\\u0001\"", Json.write("\ud83d\u0001"))
        for (x in listOf("ж", "😀", "\ud83d", "\"\n\u0001", "a")) assertEquals(Json.write(x).toByteArray().size, Json.quotedBytes(x))
        for (bad in listOf("", "{", "[1,]", "{\"a\"}", "tru", "\"\\x\"", "1 2", "[".repeat(1000))) assertNull(bad.take(9), try { Json.parse(bad); "read" } catch (e: Json.Bad) { null })
    }

    @Test fun pastedText() {
        for ((text, want) in listOf(
            "Привет! вот: https://iptv.tv/pl.m3u8?token=aB_1&amp;x=2, смотри" to "https://iptv.tv/pl.m3u8?token=aB_1&x=2",
            "сайт https://shop.tv/ плейлист http://1.2.3.4:8080/a/list.m3u" to "http://1.2.3.4:8080/a/list.m3u",
            "tv.example.com/list.m3u" to "http://tv.example.com/list.m3u", "10.0.0.5:8000/x" to "http://10.0.0.5:8000/x", "\u200bHTTP://A.tv/x\n" to "http://A.tv/x",
            "(http://a.tv/x)" to "http://a.tv/x", "**http://a.tv/x_**" to "http://a.tv/x_", "user:pw@host.tv/x" to "http://user:pw@host.tv/x", "плейлист.рф/тв" to "http://плейлист.рф/тв",
            "support@provider.tv" to "", "playlist.m3u" to "", "просто текст" to "", "" to "", "ftp://a.b" to "", "http://" to "")) assertEquals(text, want, Links.extractUrl(text))
        fun x(s: String) = Links.parseXtream(s)?.let { listOf(it.server, it.user, it.pass) }
        assertEquals(listOf("http://x.tv:8080", "abc", "X-1y"), x("Сервер: http://x.tv:8080\nЛогин: abc\nПароль: X-1y"))
        assertEquals(listOf("http://x.tv:80", "abc", "123"), x("Host URL: x.tv:80 Username = abc Password = 123"))
        assertEquals(listOf("http://x.tv", "a b", "c"), x("http://x.tv/get.php?username=a%20b&password=c"))
        assertEquals(listOf("http://x.tv:8080", "joe", "p?w=1"), x("Портал http://x.tv:8080 логин: joe пароль: p?w=1 сайт http://y.tv/?user=no&pass=no"))
        for (url in listOf("http://host.tv/a.m3u?username=joe&password=pw1", "http://host.tv/list?user=joe&pass=pw1", "http://host.tv/pl.php?login=joe&password=pw1"))
            for (s in listOf(url, "Ваша ссылка: $url удачи", url.drop(7))) { assertNull(s, x(s)); assertEquals(url, Links.fromPaste(s)!!.url); assertEquals("", Links.fromPaste(s)!!.epgUrl) }
        val t = System.nanoTime()
        for (bad in listOf("a.", "a-", "?a=", "a.?", "http://a.", "user=", "a:")) { Links.extractUrl(bad.repeat(9000)); Links.parseXtream(bad.repeat(9000)); Links.extractUrl(bad.repeat(1000) + "!") }
        assertTrue((System.nanoTime() - t) / 1000000 < 4000)
        val u = Links.xtreamUrls("tv.example.com:8080/", "иван", "p&s=1")!!
        assertEquals("http://tv.example.com:8080/get.php?username=%D0%B8%D0%B2%D0%B0%D0%BD&password=p%26s%3D1&type=m3u_plus&output=ts", u.url)
        assertEquals("http://tv.example.com:8080/xmltv.php?username=%D0%B8%D0%B2%D0%B0%D0%BD&password=p%26s%3D1", u.epgUrl)
        assertEquals("http://t.tv/get.php?username=u&password=p&type=m3u_plus&output=mpegts", Links.fromPaste("http://t.tv/get.php?username=u&password=p&type=m3u&output=mpegts")!!.url)
        assertEquals("http://xn--e1agcgcuti.xn--p1ai/%D1%82?a=%20b", Links.ascii("http://плейлист.рф/т?a= b#x"))
        assertEquals("tv.example", Links.hostOf("http://bob:x@www.tv.example:80/a?b"))
        assertEquals(listOf("http://a.tv/1", "https://b.tv/2,3"), Links.guideUrls("http://a.tv/1,https://b.tv/2,3"))
    }
}
