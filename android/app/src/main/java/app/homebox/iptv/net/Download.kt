package app.homebox.iptv.net

import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.PushbackInputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.security.cert.CertificateException
import java.util.zip.GZIPInputStream
import java.util.zip.ZipException
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException

/** code: NET, TLS, TIMEOUT, HTTP_xxx, REDIRECTS, TOO_BIG, BAD_URL, BAD_GZIP, EMPTY, NOT_M3U, BAD_XML, BUSY, CANCELLED */
class NetError(val code: String) : IOException(code)

/** Stops a download from another thread. */
class Cancel {
    @Volatile var cancelled = false
        private set
    @Volatile internal var silent = false
    private var current: HttpURLConnection? = null

    fun cancel() {
        val c = synchronized(this) { cancelled = true; current }
        // disconnect() may touch the network, which Android forbids on the UI thread
        if (c != null) Thread { try { c.disconnect() } catch (e: Exception) { /* already closed */ } }.start()
    }

    fun check() { if (cancelled) throw NetError("CANCELLED") }

    internal fun use(c: HttpURLConnection?) { synchronized(this) { current = c }; if (c != null) check() }
}

/** GET with redirects, timeouts and unpacking; the same behaviour and error codes as download() of the TV service. */
class Downloader(
    private val allowLoopback: Boolean = false,
    private val idleMs: Int = 20000,
    private val totalMs: Long = 10 * 60000L,
    private val maxRedirects: Int = 5
) {
    class Options(val maxRaw: Long, val maxUnpacked: Long, val userAgent: String = "", val referrer: String = "")

    /** Blocks; gives the unpacked bytes to [sink]. Throws NetError. An exception from [sink] passes through. */
    fun get(address: String, options: Options, cancel: Cancel, sink: (ByteArray, Int) -> Unit) {
        val deadline = System.nanoTime() + totalMs * 1000000
        var link = address
        val firstHost = Links.hostOf(address)
        var hops = 0
        var extraCa = false
        while (true) {
            cancel.check()
            val connection = open(link, options, Links.hostOf(link) == firstHost, extraCa)
            try {
                cancel.use(connection)
                val status = try { connection.responseCode } catch (e: IOException) {
                    cancel.check()
                    if (isCertificate(e)) {
                        if (extraCa) throw NetError("TLS")
                        extraCa = true
                        continue
                    }
                    throw net(e)
                } catch (e: RuntimeException) { cancel.check(); throw NetError("NET") }       // some Android versions throw these
                if (status == -1) throw NetError("NET")
                val location = connection.getHeaderField("Location")
                if (status in 300..399 && location != null) {
                    hops += 1
                    if (hops > maxRedirects) throw NetError("REDIRECTS")
                    link = resolve(link, location)
                    continue
                }
                if (status != 200) throw NetError("HTTP_$status")
                read(connection, options, cancel, deadline, sink)
                return
            } finally {
                cancel.use(null)
                connection.disconnect()
            }
        }
    }

    private fun open(link: String, options: Options, sameHost: Boolean, extraCa: Boolean): HttpURLConnection {
        val url = try { URL(Links.ascii(link) ?: throw NetError("BAD_URL")) } catch (e: java.net.MalformedURLException) { throw NetError("BAD_URL") }
        if (!allowLoopback && LOOPBACK.containsMatchIn(url.host)) throw NetError("BAD_URL")
        val c = try { url.openConnection() as HttpURLConnection } catch (e: IOException) { throw NetError("NET") }
        c.instanceFollowRedirects = false
        c.useCaches = false
        c.connectTimeout = idleMs
        c.readTimeout = idleMs
        c.setRequestProperty("User-Agent", header(options.userAgent).ifEmpty { USER_AGENT })
        c.setRequestProperty("Accept", "*/*")
        c.setRequestProperty("Accept-Encoding", "gzip")                    // set by hand: no hidden unpacking
        c.setRequestProperty("Connection", "close")
        header(options.referrer).let { if (it.isNotEmpty()) c.setRequestProperty("Referer", it) }
        val login = url.userInfo
        if (login != null && sameHost) {
            val plain = try { URLDecoder.decode(login.replace("+", "%2B"), "UTF-8") } catch (e: IllegalArgumentException) { login }
            c.setRequestProperty("Authorization", "Basic " + base64(plain.toByteArray()))
        }
        if (extraCa && c is HttpsURLConnection) c.sslSocketFactory = ExtraCa.factory
        return c
    }

    private fun read(c: HttpURLConnection, options: Options, cancel: Cancel, deadline: Long, sink: (ByteArray, Int) -> Unit) {
        val raw = object : InputStream() {
            val source = try { c.inputStream } catch (e: IOException) { cancel.check(); throw net(e) }
            // Not every implementation notices a connection that breaks before the promised length.
            val promised = c.getHeaderField("Content-Length")?.trim()?.toLongOrNull() ?: 0
            var total = 0L
            override fun available() = try { source.available() } catch (e: IOException) { 0 }
            override fun read(): Int { val one = ByteArray(1); return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 255 }
            override fun read(b: ByteArray, off: Int, len: Int): Int {
                cancel.check()
                if (System.nanoTime() > deadline) throw NetError("TIMEOUT")
                val n = try { source.read(b, off, len) } catch (e: IOException) { cancel.check(); throw net(e) } catch (e: RuntimeException) {
                    cancel.check(); throw NetError("NET")                  // disconnect() from another thread
                }
                if (n > 0) { total += n; if (total > options.maxRaw) throw NetError("TOO_BIG") }
                else if (n < 0 && total < promised) throw NetError("NET")
                return n
            }
        }
        var unpacked = 0L
        val buffer = ByteArray(65536)
        try {
            val input = unpack(raw, 0)
            while (true) {
                val n = input.read(buffer, 0, buffer.size)
                if (n < 0) break
                unpacked += n
                if (unpacked > options.maxUnpacked) throw NetError("TOO_BIG")
                sink(buffer, n)
            }
        } catch (e: ZipException) { throw NetError("BAD_GZIP") } catch (e: EOFException) { throw NetError("BAD_GZIP") }
    }

    /** gzip is known by its first bytes, so .gz files and Content-Encoding both work, also one inside the other. */
    private fun unpack(input: InputStream, depth: Int): InputStream {
        val peek = PushbackInputStream(input, 2)
        val head = ByteArray(2)
        var n = 0
        while (n < 2) { val r = peek.read(head, n, 2 - n); if (r < 0) break; n += r }
        if (n > 0) peek.unread(head, 0, n)
        return if (depth < 2 && n == 2 && head[0] == 0x1f.toByte() && head[1] == 0x8b.toByte()) unpack(GZIPInputStream(peek, 32768), depth + 1) else peek
    }

    companion object {
        const val USER_AGENT = "Mozilla/5.0 (Linux; Android) HomeBoxIPTV/1.0.0"
        // Other programs on the device listen on loopback: never talk to them on behalf of a playlist.
        private val LOOPBACK = Regex("^(127\\.|0\\.|169\\.254\\.|localhost$|\\[?::1?]?$)", RegexOption.IGNORE_CASE)

        private fun net(e: IOException) = when {
            e is NetError -> e
            e is SocketTimeoutException -> NetError("TIMEOUT")
            else -> NetError("NET")
        }

        private fun isCertificate(e: Throwable): Boolean {
            if (e !is SSLException) return false
            var c: Throwable? = e
            while (c != null) {
                if (c is CertificateException || c is java.security.cert.CertPathValidatorException || c is javax.net.ssl.SSLPeerUnverifiedException) return true
                c = c.cause
            }
            return false
        }

        private fun header(v: String) = v.take(300).filter { it in ' '..'~' }

        internal fun resolve(link: String, location: String): String {
            // The JVM gives header bytes as latin1; servers often send raw UTF-8 there.
            var to = location.trim()
            if (to.any { it.code > 127 } && to.all { it.code < 256 }) to = String(to.toByteArray(Charsets.ISO_8859_1), Charsets.UTF_8)
            if (Regex("^[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE).containsMatchIn(to)) return to
            val base = Links.ascii(link) ?: throw NetError("BAD_URL")
            if (to.startsWith("//")) return base.substringBefore(':') + ":" + to
            val root = base.indexOf('/', base.indexOf("://") + 3)
            if (to.startsWith("/")) return base.substring(0, root) + to
            val path = base.substringBefore('?')
            if (to.startsWith("?")) return path + to
            val joined = Links.ascii(path.substring(0, path.lastIndexOf('/') + 1) + to) ?: throw NetError("BAD_URL")
            return try { URI(joined).normalize().toString() } catch (e: java.net.URISyntaxException) { joined }
        }

        private const val B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

        /** java.util.Base64 needs Android 8, android.util.Base64 does not exist in unit tests. */
        internal fun base64(b: ByteArray): String {
            val out = StringBuilder()
            var i = 0
            while (i < b.size) {
                val n = (b[i].toInt() and 255 shl 16) or ((if (i + 1 < b.size) b[i + 1].toInt() and 255 else 0) shl 8) or (if (i + 2 < b.size) b[i + 2].toInt() and 255 else 0)
                out.append(B64[n shr 18 and 63]).append(B64[n shr 12 and 63])
                out.append(if (i + 1 < b.size) B64[n shr 6 and 63] else '=').append(if (i + 2 < b.size) B64[n and 63] else '=')
                i += 3
            }
            return out.toString()
        }
    }
}
