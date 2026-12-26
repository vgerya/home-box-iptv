package app.homebox.iptv.link

import app.homebox.iptv.net.DlStore
import app.homebox.iptv.net.Json
import app.homebox.iptv.net.Links
import app.homebox.iptv.net.NetError
import app.homebox.iptv.net.PlaylistFetch
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * The page a phone opens from the QR code on an Android TV. The same page, addresses, limits and protection as
 * app/service/service.js; its part for the TV app is not needed, the app is in the same process.
 *
 * Commands for the app go to [onCommand] as JSON, one after another, on a thread of this class; the fields are in
 * bridge/LinkApi.kt. A command is kept until [ack], an add (with its file) until the app has reported the result.
 */
class LinkServer(
    private val page: () -> ByteArray,
    private val store: DlStore,
    private val options: Options = Options(),
    /** The code has changed while the server runs: show the new QR code. */
    private val onInfo: (Info) -> Unit = {},
    private val onCommand: (String) -> Unit
) {
    class Options(
        val firstPort: Int = 8899, val lastPort: Int = 8909, val key: String? = null,
        val wrongKeys: Int = 8, val lockMs: Long = 5 * 60000L,
        /** From all addresses together, for a device that keeps changing its own: then a new code and a pause for everybody. */
        val wrongTotal: Int = 100, val pauseMs: Long = 60000L,
        val jsonBody: Int = 256 * 1024, val textBody: Long = 60L * 1024 * 1024, val queue: Int = 20,
        val readMs: Int = 20000, val requestMs: Long = 10 * 60000L
    )

    class Info(val url: String, val key: String, val ip: String, val port: Int) {
        fun json() = Json.write(mapOf("url" to url, "key" to key, "ip" to ip, "port" to port))
    }

    private class Add(var status: String, val name: String, var count: Long = 0, var code: String = "")
    private class Wrong(var count: Int = 0, var until: Long = 0)

    private val random = SecureRandom()
    private val lock = Any()
    private var socket: ServerSocket? = null
    private var key = ""
    private var nextId = 0L
    private class Command(val id: Long, val fields: LinkedHashMap<String, Any?>) {
        var sent = false
        var again = false                                                        // once more after a restart of the page
        val token get() = fields["token"] as? String
    }

    private val queue = ArrayList<Command>()                                     // not confirmed yet
    private val running = LinkedHashMap<Long, Command>()                         // adds the app works on
    private val adds = LinkedHashMap<Long, Add>()
    private var lastAdd = 0L
    private var playlists: List<Map<String, Any?>> = emptyList()
    private val wrong = HashMap<String, Wrong>()                                  // at most wrongTotal entries
    private var wrongAll = 0
    private var pausedUntil = 0L
    private var lastHello = 0L
    private var ready = false                                                    // the page listens
    private var visible = true
    private val online get() = ready && visible
    private val open = HashSet<Socket>()
    private val workers = ThreadPoolExecutor(0, 32, 20, TimeUnit.SECONDS, SynchronousQueue())
    private val commands = ThreadPoolExecutor(1, 1, 20, TimeUnit.SECONDS, LinkedBlockingQueue()).apply { allowCoreThreadTimeOut(true) }

    // ---------------------------------------------------------------- for the app

    /** Do not call on the UI thread. null = every port is taken. A second call gives the running server, with a fresh address. */
    fun start(): Info? {
        synchronized(lock) {
            if (socket == null) {
                var s: ServerSocket? = null
                for (port in options.firstPort..options.lastPort) {
                    val one = ServerSocket()
                    try { one.reuseAddress = true; one.bind(InetSocketAddress(port), 32); s = one; break } catch (e: IOException) { one.close() }
                }
                if (s == null) return null
                key = options.key ?: newKey()
                // Not from 1: after a restart an old number must never mean a new playlist.
                nextId = (random.nextInt(1000000000) + 1) * 1000L
                wrong.clear(); wrongAll = 0; pausedUntil = 0
                socket = s
                Thread({ accept(s) }, "homebox-link").apply { isDaemon = true }.start()
            }
            return info(socket!!)
        }
    }

    private fun info(s: ServerSocket): Info { val ip = lanAddress(); return Info("http://$ip:${s.localPort}/?k=$key", key, ip, s.localPort) }

    private fun newKey() = random.nextInt(1000000).toString().padStart(6, '0')   // format() writes other digits in some languages

    fun stop() {
        val sockets = synchronized(lock) {
            socket?.close(); socket = null
            (queue + running.values).forEach { drop(it) }; queue.clear(); running.clear(); ready = false
            adds.clear(); lastAdd = 0; playlists = emptyList()
            open.toList()
        }
        sockets.forEach { try { it.close() } catch (e: IOException) { /* closed */ } }
    }

    /** For ever: also ends the threads. */
    fun close() { stop(); workers.shutdown(); commands.shutdown() }

    /** The page listens: it gets the commands it has not confirmed. */
    fun pageReady() {
        synchronized(lock) { ready = true; queue.forEach { if (it.sent) { it.sent = false; it.again = true } } }
        deliver()
    }

    fun setVisible(on: Boolean) { synchronized(lock) { visible = on }; deliver() }

    fun ack(id: Long) = synchronized(lock) {
        val cmd = queue.firstOrNull { it.id == id && it.sent } ?: return@synchronized
        queue.remove(cmd)
        val add = adds[id]
        if (add != null && add.status == "waiting") add.status = "loading"
        if (add != null && add.status == "loading") running[id] = cmd else drop(cmd)
    }

    /**
     * The page is loaded again: what it was still loading is offered once more. Only once, so that a playlist that
     * crashes the page cannot do it for ever. The page itself skips what it had already saved.
     */
    fun pageRestarted() = synchronized(lock) {
        ready = false
        // also a file that the page did not survive reading
        val stopped = running.values + queue.filter { it.sent && it.again }
        running.clear()
        queue.removeAll(stopped.toSet())
        for (cmd in stopped) {
            val add = adds[cmd.id]
            if (add != null && !cmd.again) { cmd.again = true; cmd.sent = false; add.status = "waiting"; queue.add(cmd); continue }
            drop(cmd)
            if (add != null) { add.status = "error"; add.code = "INTERRUPTED" }
        }
        queue.sortBy { it.id }
    }

    /** HB.link.report(state) */
    fun report(json: String) {
        val data = Json.parseObject(json) ?: return
        synchronized(lock) {
            val status = data["status"] as? String
            if (status in STATUSES) {
                val id = if (data["addId"] == null) lastAdd else number(data["addId"])
                if (id > 0) {
                    val add = adds[id] ?: remember(id, "").also { if (lastAdd == 0L) lastAdd = id }
                    add.status = status!!
                    if (status == "ok" || status == "error") { running.remove(id)?.let { drop(it) } }
                    add.count = number(data["count"])
                    add.code = (data["code"]?.toString() ?: "").take(40).filter { it.isLetterOrDigit() && it.code < 128 || it == '_' }
                }
            }
            (data["playlists"] as? List<*>)?.let { list ->
                playlists = list.take(200).mapNotNull { it as? Map<*, *> }.map { p ->
                    val source = p["source"] as? Map<*, *>
                    mapOf(                                                       // the address stays here: it holds passwords
                        "id" to p["id"].toString(), "name" to (p["name"]?.toString() ?: "").take(80), "count" to number(p["count"]),
                        "updatedAt" to number(p["updatedAt"]), "host" to if (source?.get("type") == "url") Links.hostOf(source["url"]?.toString()) else ""
                    )
                }
            }
        }
    }

    private fun number(v: Any?): Long = (v as? Number)?.toLong() ?: (v as? String)?.toLongOrNull() ?: 0

    // ---------------------------------------------------------------- commands

    private fun remember(id: Long, name: String): Add {
        val add = Add("waiting", name)
        adds[id] = add
        while (adds.size > 30) adds.remove(adds.keys.first())
        return add
    }

    private fun drop(cmd: Command) { cmd.token?.let { store.drop(it) } }

    /** Under [lock]. */
    private fun push(cmd: LinkedHashMap<String, Any?>): Long {
        val id = nextId++
        cmd["id"] = id
        cmd["at"] = System.currentTimeMillis()
        queue.add(Command(id, cmd))
        return id
    }

    private fun deliver() = later { sendAll() }

    private fun later(work: () -> Unit) { try { commands.execute(work) } catch (e: RejectedExecutionException) { /* closed */ } }

    private fun sendAll() {
        while (true) {
            val cmd = synchronized(lock) {
                val c = if (online) queue.firstOrNull { !it.sent } else null
                c?.sent = true
                c?.let { if (it.again) it.fields + ("again" to true) else it.fields.toMap() }
            } ?: break
            try { onCommand(Json.write(cmd)) } catch (e: RuntimeException) { /* the page is gone */ }
        }
    }

    // ---------------------------------------------------------------- http

    private class Refuse(val status: Int, val code: String, val extra: Map<String, Any?> = emptyMap()) : Exception(code)
    private class Request(val method: String, val path: String, val query: Map<String, String>, val headers: Map<String, String>, val body: InputStream, val length: Long)

    private fun accept(s: ServerSocket) {
        while (!s.isClosed) {
            val c = try { s.accept() } catch (e: IOException) { if (s.isClosed) return; try { Thread.sleep(200) } catch (i: InterruptedException) { return }; continue }
            synchronized(lock) { open.add(c) }
            try { workers.execute { serve(c) } } catch (e: RejectedExecutionException) { close(c) }
        }
    }

    private fun close(c: Socket) { synchronized(lock) { open.remove(c) }; try { c.close() } catch (e: IOException) { /* closed */ } }

    /** One request for a connection. The whole request has a deadline: slow senders do not hold a thread for ever. */
    private inner class Input(val c: Socket) : InputStream() {
        val source: InputStream = c.getInputStream()
        val deadline = System.nanoTime() + options.requestMs * 1000000
        private val buffer = ByteArray(16384)
        private var at = 0
        private var end = 0
        private fun more(): Boolean {
            if (System.nanoTime() > deadline) throw IOException("too slow")
            at = 0
            end = source.read(buffer, 0, buffer.size)
            return end > 0
        }
        override fun read(): Int = if (at < end || more()) buffer[at++].toInt() and 255 else -1
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (at >= end && !more()) return -1
            val n = minOf(len, end - at)
            System.arraycopy(buffer, at, b, off, n)
            at += n
            return n
        }
    }

    private fun serve(c: Socket) {
        try {
            c.soTimeout = options.readMs
            c.tcpNoDelay = true
            val input = Input(c)
            var status = 200
            var headers: Map<String, String> = emptyMap()
            val body: ByteArray = try {
                val req = readRequest(input) ?: return
                if (!hostAllowed(req.headers["host"])) throw Refuse(403, "BAD_HOST")
                if (req.method == "GET" && req.path == "/") { headers = PAGE_HEADERS; page() } else Json.write(route(req, c)).toByteArray()
            } catch (e: Refuse) {
                status = e.status
                Json.write(mapOf("code" to e.code) + e.extra).toByteArray()
            } catch (e: NetError) { status = 500; "{\"code\":\"OTHER\"}".toByteArray() }
            val head = StringBuilder("HTTP/1.1 $status ${REASONS[status] ?: "Error"}\r\n")
            (JSON_HEADERS + headers + mapOf("Content-Length" to body.size.toString(), "Connection" to "close")).forEach { (k, v) -> head.append(k).append(": ").append(v).append("\r\n") }
            val out = c.getOutputStream()
            out.write(head.append("\r\n").toString().toByteArray(Charsets.ISO_8859_1) + body)
            out.flush()
            // Closing with unread input would reset the connection before the phone has read the answer.
            c.shutdownOutput()
            c.soTimeout = 500
            val until = System.nanoTime() + 1000000000L
            val waste = ByteArray(16384)
            while (System.nanoTime() < until && input.read(waste, 0, waste.size) >= 0) { /* drop */ }
        } catch (e: IOException) { /* the phone went away */ } catch (e: RuntimeException) { /* never take the app down */ } finally { close(c) }
    }

    private fun readRequest(input: Input): Request? {
        val head = StringBuilder()
        while (!head.endsWith("\r\n\r\n")) {
            val b = input.read()
            if (b < 0) return null
            head.append(b.toChar())
            if (head.length > 16384) throw Refuse(431, "TOO_BIG")
        }
        val lines = head.split("\r\n")
        val start = lines[0].split(' ')
        if (start.size != 3 || !start[2].startsWith("HTTP/1.") || !start[1].startsWith("/")) throw Refuse(400, "BAD_REQUEST")
        val headers = HashMap<String, String>()
        for (l in lines.drop(1)) {
            val colon = l.indexOf(':')
            if (colon <= 0) continue
            val name = l.substring(0, colon).trim().lowercase()
            if (headers.put(name, l.substring(colon + 1).trim()) != null && (name == "host" || name == "content-length")) throw Refuse(400, "BAD_REQUEST")
        }
        if (headers.containsKey("transfer-encoding")) throw Refuse(411, "BAD_REQUEST")       // browsers send a length
        val length = headers["content-length"]?.let { v -> v.toLongOrNull()?.takeIf { it >= 0 } ?: throw Refuse(400, "BAD_REQUEST") } ?: 0
        val target = start[1]
        return Request(start[0], target.substringBefore('?'), Links.query(target.substringAfter('?', "")), headers, input, length)
    }

    // A page on the internet that makes its own name resolve to the TV sends that name in Host.
    private fun hostAllowed(host: String?) = host != null && HOST.matches(host)

    private fun route(req: Request, c: Socket): Map<String, Any?> {
        if (!req.path.startsWith("/api/")) throw Refuse(404, "NOT_FOUND")
        authorize(req, c)
        return when (req.method + " " + req.path) {
            "GET /api/state" -> state(req.query)
            "POST /api/add" -> add(req)
            "POST /api/remove" -> edit(req, "remove")
            "POST /api/rename" -> edit(req, "rename")
            else -> throw Refuse(404, "NOT_FOUND")
        }
    }

    private fun authorize(req: Request, c: Socket) = synchronized(lock) {
        val ip = c.inetAddress.hostAddress ?: ""
        val now = System.nanoTime() / 1000000
        if (pausedUntil > now) throw Refuse(429, "LOCKED", mapOf("minutes" to (pausedUntil - now + 59999) / 60000))
        var w = wrong[ip]
        if (w != null && w.until != 0L && w.until <= now) { wrong.remove(ip); w = null }
        if (w != null && w.until != 0L) throw Refuse(429, "LOCKED", mapOf("minutes" to (w.until - now + 59999) / 60000))
        val given = req.headers["x-key"]
        if (given.isNullOrEmpty()) throw Refuse(401, "BAD_KEY")
        if (MessageDigest.isEqual(given.toByteArray(), key.toByteArray())) { wrong.remove(ip); return@synchronized }
        if (w == null) { w = Wrong(); wrong[ip] = w }
        w.count += 1
        wrongAll += 1
        if (wrongAll >= options.wrongTotal) {
            var next = newKey()
            while (next == key) next = newKey()
            key = next
            wrong.clear(); wrongAll = 0
            pausedUntil = now + options.pauseMs
            socket?.let { s -> val i = info(s); later { onInfo(i) } }
            throw Refuse(429, "LOCKED", mapOf("minutes" to (options.pauseMs + 59999) / 60000))
        }
        if (w.count >= options.wrongKeys) {
            w.until = now + options.lockMs
            throw Refuse(429, "LOCKED", mapOf("minutes" to (options.lockMs + 59999) / 60000))
        }
        throw Refuse(401, "BAD_KEY", mapOf("left" to options.wrongKeys - w.count))
    }

    private fun json(req: Request): Map<String, Any?> {
        if (req.length > options.jsonBody) throw Refuse(413, "TOO_BIG")
        val b = ByteArray(req.length.toInt())
        var n = 0
        while (n < b.size) { val r = req.body.read(b, n, b.size - n); if (r < 0) throw IOException("cut off"); n += r }
        return Json.parseObject(String(b, Charsets.UTF_8)) ?: throw Refuse(400, "BAD_REQUEST")
    }

    private fun room() = synchronized(lock) { if (queue.size >= options.queue) throw Refuse(503, "BUSY") }

    private fun text(v: Any?) = (v as? String ?: "").trim { Links.isSpace(it) }

    private fun add(req: Request): Map<String, Any?> {
        room()
        if ((req.headers["content-type"] ?: "").startsWith("text/plain", true)) return addText(req)
        val data = json(req)
        var epgUrl = Links.extractUrl(data["epgUrl"] as? String)
        val made = if (data.containsKey("server") || data.containsKey("user")) {
            Links.xtreamUrls(text(data["server"]), text(data["user"]), text(data["pass"])) ?: throw Refuse(400, "BAD_LOGIN")
        } else Links.fromPaste(data["url"] as? String) ?: throw Refuse(400, "BAD_URL")
        if (epgUrl.isEmpty()) epgUrl = made.epgUrl
        val name = text(data["name"]).take(80).ifEmpty { Links.hostOf(made.url) }
        return queued(name, linkedMapOf("type" to "add", "name" to name, "source" to mapOf("type" to "url", "url" to made.url), "epgUrl" to epgUrl))
    }

    private fun queued(name: String, cmd: LinkedHashMap<String, Any?>): Map<String, Any?> {
        val answer = synchronized(lock) {
            val id = push(cmd)
            remember(id, name)
            lastAdd = id
            mapOf("id" to id, "tv" to online)
        }
        deliver()
        return answer
    }

    /** A file, sent raw; it goes to the disk, a TV box has little memory. */
    private fun addText(req: Request): Map<String, Any?> {
        if (req.length > options.textBody) throw Refuse(413, "TOO_BIG")
        val file: File = store.temp()
        try {
            val head = java.io.ByteArrayOutputStream()
            FileOutputStream(file).use { out ->
                val b = ByteArray(65536)
                var left = req.length
                while (left > 0) {
                    val n = req.body.read(b, 0, minOf(left, b.size.toLong()).toInt())
                    if (n < 0) throw IOException("cut off")
                    out.write(b, 0, n)
                    if (head.size() < 65536) head.write(b, 0, minOf(n, 65536 - head.size()))
                    left -= n
                }
            }
            val sample = head.toString("UTF-8")
            if (sample.all { Links.isSpace(it) }) throw Refuse(400, "EMPTY")
            if (!PlaylistFetch.isPlaylist(sample)) throw Refuse(400, "NOT_M3U")
            val name = text(req.query["name"]).take(80).replace(EXTENSION, "")
            // One unread file at a time.
            synchronized(lock) {
                val old = queue.filter { it.token != null && !it.sent }
                queue.removeAll(old.toSet())
                old.forEach { drop(it); adds[it.id]?.let { a -> a.status = "error"; a.code = "REPLACED" } }
            }
            return queued(name, linkedMapOf("type" to "add", "name" to name, "source" to mapOf("type" to "text"), "epgUrl" to "", "token" to store.publish(file, keep = true)))
        } catch (e: Throwable) { file.delete(); throw e }
    }

    private fun edit(req: Request, type: String): Map<String, Any?> {
        room()
        val data = json(req)
        val answer = synchronized(lock) {
            val known = playlists.firstOrNull { it["id"] == data["id"] } ?: throw Refuse(404, "NO_PLAYLIST")
            val cmd = linkedMapOf<String, Any?>("type" to type, "playlistId" to known["id"])
            if (type == "rename") {
                val name = text(data["name"]).take(80).ifEmpty { throw Refuse(400, "BAD_REQUEST") }
                cmd["name"] = name
                playlists = playlists.map { if (it === known) it + ("name" to name) else it }
            } else playlists = playlists.filter { it !== known }
            push(cmd)
            mapOf("ok" to true, "tv" to online)
        }
        deliver()
        return answer
    }

    private fun state(query: Map<String, String>): Map<String, Any?> {
        val answer = synchronized(lock) {
            val now = System.nanoTime() / 1000000
            if (query["hello"] != null && (lastHello == 0L || now - lastHello > 3000) && queue.size < options.queue) {
                lastHello = now
                push(linkedMapOf("type" to "phone"))
            }
            val id = query["id"]?.let { it.toLongOrNull() ?: 0 } ?: lastAdd
            val add = adds[id]
            mapOf("tv" to online, "addId" to if (add != null) id else 0, "status" to (add?.status ?: "idle"), "count" to (add?.count ?: 0),
                "code" to (add?.code ?: ""), "name" to (add?.name ?: ""), "playlists" to playlists)
        }
        if (query["hello"] != null) deliver()
        return answer
    }

    companion object {
        private val STATUSES = setOf("waiting", "loading", "ok", "error")
        private val HOST = Regex("^(\\d{1,3}(\\.\\d{1,3}){3}|localhost|\\[[0-9a-f:.]+])(:\\d+)?$", RegexOption.IGNORE_CASE)
        private val EXTENSION = Regex("\\.(m3u8?|txt)$", RegexOption.IGNORE_CASE)
        private val REASONS = mapOf(200 to "OK", 400 to "Bad Request", 401 to "Unauthorized", 403 to "Forbidden", 404 to "Not Found",
            411 to "Length Required", 413 to "Payload Too Large", 429 to "Too Many Requests", 431 to "Headers Too Large", 503 to "Service Unavailable")
        private val JSON_HEADERS = mapOf("Content-Type" to "application/json; charset=utf-8", "Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff")
        private val PAGE_HEADERS = mapOf("Content-Type" to "text/html; charset=utf-8", "Referrer-Policy" to "no-referrer", "X-Frame-Options" to "DENY",
            "Content-Security-Policy" to "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; " +
                "img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")

        fun lanAddress(): String {
            var best = "127.0.0.1"
            var bestScore = -1
            val all = try { NetworkInterface.getNetworkInterfaces()?.toList() ?: emptyList() } catch (e: Exception) { emptyList() }
            for (n in all) for (a in n.inetAddresses) {
                if (a !is Inet4Address || a.isLoopbackAddress) continue
                var score = 1
                if (Regex("^(eth|en|wlan|wl)").containsMatchIn(n.name)) score += 4
                if (Regex("^(p2p|docker|veth|br-|tun|tap)").containsMatchIn(n.name)) score -= 1
                if (a.isSiteLocalAddress) score += 2
                if (a.isLinkLocalAddress) score = 0
                if (score > bestScore) { best = a.hostAddress ?: continue; bestScore = score }
            }
            return best
        }
    }
}
