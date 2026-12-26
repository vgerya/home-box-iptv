package app.homebox.iptv

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.zip.GZIPOutputStream
import kotlin.concurrent.thread

/** A provider for tests: one request for a connection, the answer is written by hand. */
class Upstream(private val answer: Upstream.(path: String, headers: Map<String, String>, out: OutputStream) -> Unit) {
    private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val url = "http://127.0.0.1:${server.localPort}"
    @Volatile var last: Map<String, String> = emptyMap()

    init {
        thread(isDaemon = true) {
            while (true) {
                val c = try { server.accept() } catch (e: Exception) { break }
                thread(isDaemon = true) {
                    try {
                        val (first, headers) = head(c.getInputStream())
                        last = headers
                        answer(first.split(' ')[1], headers, c.getOutputStream())
                    } catch (e: Exception) { /* the client left */ } finally { c.close() }
                }
            }
        }
    }

    fun OutputStream.send(body: ByteArray, status: String = "200 OK", more: String = "", length: Int = body.size) {
        write("HTTP/1.1 $status\r\nContent-Length: $length\r\nConnection: close\r\n$more\r\n".toByteArray(Charsets.ISO_8859_1))
        write(body); flush()
    }
    fun OutputStream.go(to: String) = send(ByteArray(0), "302 Found", "Location: $to\r\n")
    fun close() = server.close()

    companion object {
        fun gzip(b: ByteArray): ByteArray = ByteArrayOutputStream().also { o -> GZIPOutputStream(o).use { it.write(b) } }.toByteArray()

        fun head(s: InputStream): Pair<String, Map<String, String>> {
            val text = StringBuilder()
            while (!text.endsWith("\r\n\r\n")) { val b = s.read(); if (b < 0) throw java.io.EOFException(); text.append(b.toChar()) }
            val lines = text.trim().split("\r\n")
            return lines[0] to lines.drop(1).associate { it.substringBefore(':').lowercase() to it.substringAfter(':').trim() }
        }

        class Answer(val status: Int, val headers: Map<String, String>, val body: String)

        /** A raw request, to be able to send wrong ones. */
        fun raw(port: Int, request: ByteArray, host: String = "127.0.0.1"): Answer = Socket(host, port).use { c ->
            c.soTimeout = 15000
            try { c.getOutputStream().write(request); c.getOutputStream().flush() } catch (e: java.io.IOException) { /* refused early */ }
            val (first, headers) = head(c.getInputStream())
            Answer(first.split(' ')[1].toInt(), headers, String(c.getInputStream().readBytes(), Charsets.UTF_8))
        }
    }
}
