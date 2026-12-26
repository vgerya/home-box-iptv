package app.homebox.iptv

import app.homebox.iptv.epg.EpgChannel
import app.homebox.iptv.epg.EpgCollector
import app.homebox.iptv.epg.EpgFetch
import app.homebox.iptv.epg.EpgLimits
import app.homebox.iptv.epg.XmltvText
import app.homebox.iptv.net.Json
import app.homebox.iptv.net.NetError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.io.StringWriter

/** The guide must be what the TV service answers; the expected files are made by src/test/node/make-epg-fixtures.js. */
class EpgTest {
    private val root = File(System.getProperty("hb.resources") ?: "src/test/resources", "epg")

    private fun run(dir: File, chunk: Int): String {
        val lim = Json.parseObject(File(dir, "limits.json").readText())!!
        val channels = EpgFetch.channels(File(dir, "channels.ndjson").inputStream())
        val c = EpgCollector(channels, lim["now"] as Long, EpgLimits(store = lim["store"] as Long, output = lim["output"] as Long))
        val xml = File(dir, "guide.xml").takeIf { it.exists() } ?: File(root, "tight-window/guide.xml")
        c.newFile()
        xml.inputStream().use { s -> val b = ByteArray(chunk); while (true) { val n = s.read(b); if (n < 0) break; c.write(b, n) } }
        c.endFile()
        return StringWriter().also { c.finish(it) }.toString()
    }

    private fun same(name: String, dir: File, got: String) {
        val want = File(dir, "expected.ndjson").readLines()
        val lines = got.split("\n").dropLast(1)
        assertEquals("$name: lines", want.size, lines.size)
        for (i in want.indices) if (want[i] != lines[i]) assertEquals("$name line $i", want[i], lines[i])
    }

    @Test fun sameAsTheTvService() {
        for (dir in root.listFiles()!!.sorted()) for (chunk in listOf(1, 7, 199, 1000, 65536)) {
            if (chunk < 199 && dir.name.startsWith("tight")) continue
            same("${dir.name}/$chunk", dir, run(dir, chunk))
        }
    }

    /** java -Dhb.parity=<dir of make-epg-fixtures.js> */
    @Test fun bigCaseIfGiven() {
        val dir = File(System.getProperty("hb.parity") ?: return)
        val t = System.nanoTime()
        val out = run(dir, 65536)
        println("parity ${dir.name}: ${(System.nanoTime() - t) / 1000000} ms, ${out.toByteArray().size} bytes, heap limit ${Runtime.getRuntime().maxMemory() shr 20} MB")
        same(dir.name, dir, out)
    }

    @Test fun times() {
        val t = 1767323045000L                                                 // 2026-01-02 03:04:05 UTC
        for (s in listOf("20260102060405 +0300", "20260102060405 +03:00", "20260101220405 -0500", "20260102083405 +0530", "20260102030405", "20260102030405 UTC", "20260102030405Z", "20260102030405.123 +0000"))
            assertEquals(s, t, XmltvText.time(s))
        assertEquals(t - 5000, XmltvText.time("202601020304 +0000"))
        for (s in listOf("", "soon", "2026010")) assertEquals(XmltvText.NO_TIME, XmltvText.time(s))
        assertEquals(1709164800000L, XmltvText.time("20240229000000"))
    }

    @Test fun names() {
        assertEquals(XmltvText.name("Россия-1 HD"), XmltvText.name("россия 1"))
        assertEquals(XmltvText.name("Звёздный (FHD) 50fps"), XmltvText.name("Звездный"))
        assertNotEquals(XmltvText.name("Первый +2"), XmltvText.name("Первый"))
        assertEquals("hd", XmltvText.name("HD"))
    }

    @Test fun notAGuide() {
        for (s in listOf("<html><body>404</body></html>", "", "\u00ff\u00fe<\u0000t\u0000")) {
            val c = EpgCollector(listOf(EpgChannel("1", "a", "", "")), 0)
            try { c.newFile(); val b = s.toByteArray(Charsets.ISO_8859_1); c.write(b, b.size); c.endFile(); fail(s) } catch (e: NetError) { assertEquals("BAD_XML", e.code) }
        }
    }

    @Test fun hostileInputStaysFast() {
        val t = System.nanoTime()
        val show = "<programme start=\"20260115180000\" channel=\"a\"><title>x</title>"
        for (s in listOf("<programme ".repeat(20000), "<!--".repeat(50000), show + "<".repeat(200000) + "</programme>", show + "<desc>".repeat(50000) + "</programme>",
            "<channel id=\"z\">" + "<display-name>".repeat(50000) + "</channel>", "<title>".repeat(30000))) {
            val c = EpgCollector(listOf(EpgChannel("1", "a", "", "")), 1768501200000)
            c.newFile()
            "<tv>$s</tv>".toByteArray().toList().chunked(65536).forEach { c.write(it.toByteArray(), it.size) }
            c.endFile()
            c.finish(StringWriter())
        }
        assertTrue((System.nanoTime() - t) / 1000000 < 5000)
    }
}
