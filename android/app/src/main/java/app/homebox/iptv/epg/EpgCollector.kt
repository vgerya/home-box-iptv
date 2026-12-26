package app.homebox.iptv.epg

import app.homebox.iptv.net.Json
import app.homebox.iptv.net.Links
import app.homebox.iptv.net.NetError
import java.io.Writer

class EpgChannel(val id: String, val tvgId: String, val name: String, val alt: String)

/** The numbers of LIMITS in app/service/service.js. */
class EpgLimits(val store: Long = 24L * 1024 * 1024, val output: Long = 12L * 1024 * 1024, val raw: Long = 400L * 1024 * 1024, val unpacked: Long = 2048L * 1024 * 1024)

/**
 * Port of EpgCollector in app/service/service.js: the same programmes, sizes and order (compared by EpgParityTest).
 * Works on bytes: a chunk may end anywhere, even inside a letter, and only the pieces that are kept become strings.
 */
class EpgCollector(private val channels: List<EpgChannel>, private val now: Long, private val limits: EpgLimits = EpgLimits()) {
    private class Show(@JvmField val start: Long, @JvmField var stop: Long, @JvmField val title: String, @JvmField val desc: String, @JvmField val category: String) {
        @JvmField var near = false
        @JvmField val base = 40 + Json.quotedBytes(title) + Json.quotedBytes(category)
        @JvmField val wide = if (desc.isEmpty()) 0.0 else Json.quotedBytes(desc).toDouble() / desc.length
    }

    private val from = now - 3 * HOUR
    private val byTvg = HashSet<String>()
    private val byName = HashSet<String>()
    private val nameIds = HashMap<String, ArrayList<String>>()
    private val wanted = HashMap<String, String>()
    private var shows = LinkedHashMap<String, ArrayList<Show>>()
    private val nextStart = HashMap<String, Long>()
    private val categories = HashMap<String, String>()
    private var stored = 0L
    var programmes = 0
        private set

    // unread input: buf[0 until size]
    private var buf = ByteArray(128 * 1024)
    private var size = 0
    private var cp1251 = false
    private var first = true
    private var sawTv = false
    private var skipComment = false

    init {
        for (c in channels) {
            val tvg = c.tvgId.trim(Links::isSpace).lowercase()
            if (tvg.isNotEmpty()) byTvg.add(tvg)
            for (n in arrayOf(c.name, c.alt)) XmltvText.name(n).let { if (it.isNotEmpty()) byName.add(it) }
        }
    }

    fun newFile() { size = 0; first = true; skipComment = false; cp1251 = false; wanted.clear() }

    fun write(b: ByteArray, n: Int) {
        if (size + n > buf.size) buf = buf.copyOf(maxOf(buf.size * 2, size + n))
        System.arraycopy(b, 0, buf, size, n)
        size += n
        if (first) { if (size < 200) return; begin() }
        val used = scan(false)
        size -= used
        System.arraycopy(buf, used, buf, 0, size)
    }

    fun endFile() {
        if (first) begin()
        scan(true)
        size = 0
        if (!sawTv) throw NetError("BAD_XML")
    }

    private fun begin() {
        first = false
        if (size >= 2 && ((buf[0].toInt() and 255 == 0xff && buf[1].toInt() and 255 == 0xfe) || (buf[0].toInt() and 255 == 0xfe && buf[1].toInt() and 255 == 0xff))) throw NetError("BAD_XML")
        val s = String(buf, 0, size, Charsets.ISO_8859_1)
        if (TV.containsMatchIn(s)) sawTv = true
        val enc = ENCODING.find(s)?.groupValues?.get(1)?.lowercase()
        cp1251 = enc == "windows-1251" || enc == "cp1251"
    }

    // ---- bytes

    private fun find(what: ByteArray, from: Int, to: Int = size): Int {
        val lead = what[0]
        var i = from
        val last = to - what.size
        next@ while (i <= last) {
            if (buf[i] != lead) { i++; continue }
            for (k in 1 until what.size) if (buf[i + k] != what[k]) { i++; continue@next }
            return i
        }
        return -1
    }

    private fun isAt(what: ByteArray, at: Int): Boolean {
        if (at + what.size > size) return false
        for (k in what.indices) if (buf[at + k] != what[k]) return false
        return true
    }

    private fun decode(from: Int, to: Int) = String(buf, from, to - from, XmltvText.charset(cp1251))
    private fun decode(latin: String) = if (latin.all { it.code < 128 }) latin else String(latin.toByteArray(Charsets.ISO_8859_1), XmltvText.charset(cp1251))

    private fun endOfTag(pos: Int): Int {                                  // '>' may stand inside quotes
        var quote = 0
        for (i in pos until size) {
            val c = buf[i].toInt()
            if (quote != 0) { if (c == quote) quote = 0 } else if (c == 34 || c == 39) quote = c else if (c == 62) return i
            if (i - pos > 4096) return find(GT, pos)
        }
        return -1
    }

    /** 1 = programme, 2 = channel, 3 = comment, 0 = something else. */
    private fun kind(at: Int): Int {
        if (isAt(COMMENT, at)) return if (at + 4 < size && !lower(buf[at + 4])) 3 else 0
        val n = if (isAt(PROGRAMME, at)) 1 else if (isAt(CHANNEL, at)) 2 else return 0
        val after = at + (if (n == 1) PROGRAMME.size else CHANNEL.size)
        return if (after < size && !lower(buf[after])) n else 0
    }

    private fun lower(b: Byte) = b in 97..122

    private fun scan(last: Boolean): Int {
        var pos = 0
        while (true) {
            if (skipComment) {
                val end = find(COMMENT_END, pos)
                if (end < 0) return if (last) size else maxOf(pos, size - 2)
                pos = end + 3
                skipComment = false
            }
            var at = pos
            var kind = 0
            while (at < size) { if (buf[at] == LT) { kind = kind(at); if (kind != 0) break }; at++ }
            if (kind == 0) return if (last) size else maxOf(pos, size - 12)    // a tag name may be cut in two
            pos = at
            if (kind == 3) { skipComment = true; pos += 4; continue }
            sawTv = true
            val end = endOfTag(pos)
            if (end < 0) {
                if (last) return size
                if (size - pos < MAX_ELEMENT) return pos
                pos += 8
                continue
            }
            if (buf[end - 1].toInt() == 47) { pos = end + 1; continue }        // <programme ... />
            val open = if (kind == 1) PROGRAMME_OPEN else CHANNEL_OPEN
            val closing = if (kind == 1) PROGRAMME_CLOSE else CHANNEL_CLOSE
            val close = find(closing, end)
            val next = find(open, end, if (close < 0) size else minOf(size, close + open.size))
            if (next >= 0 && (close < 0 || next < close)) { pos = next; continue } // never closed: skip it alone
            if (close < 0) {
                if (last) return size
                if (size - pos < MAX_ELEMENT) return pos
                pos = end + 1
                continue
            }
            val tag = String(buf, pos, end - pos, Charsets.ISO_8859_1)
            if (kind == 2) channel(tag, end + 1, close) else programme(tag, end + 1, close)
            pos = close + closing.size
        }
    }

    // ---- elements

    private fun attribute(tag: String, name: Regex): String {
        val m = name.find(tag) ?: return ""
        return m.groups[1]?.value ?: m.groups[2]?.value ?: ""
    }

    private var elementFrom = 0
    private var elementTo = 0
    private var elementEnd = 0

    /** First <name> in the range; indexOf keeps hostile files linear, 8 KB is plenty for any field. */
    private fun element(open: ByteArray, closing: ByteArray, from: Int, to: Int): Boolean {
        var at = from - 1
        while (true) {
            at = find(open, at + 1, to)
            if (at < 0 || at + open.size >= to) return false
            val c = buf[at + open.size].toInt() and 255
            if (c == 62 || c == 47 || c <= 32) break
        }
        val start = find(GT, at, to)
        if (start < 0) return false
        if (buf[start - 1].toInt() == 47) { elementFrom = start; elementTo = start; elementEnd = start; return true }
        val close = find(closing, start, to)
        if (close < 0) return false
        elementFrom = start + 1
        elementTo = minOf(close, start + 8192)
        elementEnd = close
        return true
    }

    private fun child(open: ByteArray, closing: ByteArray, from: Int, to: Int) =
        if (element(open, closing, from, to)) XmltvText.plain(decode(elementFrom, elementTo)) else ""

    private fun idOf(raw: String) = XmltvText.entities(decode(raw)).trim(Links::isSpace).lowercase()

    private fun channel(tag: String, from: Int, to: Int) {
        val raw = attribute(tag, ID)
        val id = idOf(raw)
        if (id.isEmpty()) return
        var at = from
        while (element(NAME_OPEN, NAME_CLOSE, at, to)) {
            at = elementEnd
            val n = XmltvText.name(XmltvText.plain(decode(elementFrom, elementTo)))
            if (n !in byName) continue
            val ids = nameIds.getOrPut(n) { ArrayList(1) }
            if (id !in ids) ids.add(id)
            wanted[raw] = id
        }
    }

    private fun programme(tag: String, from: Int, to: Int) {
        val raw = attribute(tag, CHANNEL_ID)
        val id = wanted.getOrPut(raw) { idOf(raw).let { if (it in byTvg || XmltvText.name(it) in byName) it else "" } }
        if (id.isEmpty()) return
        val start = XmltvText.time(attribute(tag, START))
        var stop = XmltvText.time(attribute(tag, STOP))
        if (start == XmltvText.NO_TIME || start >= now + 36 * HOUR || (stop != XmltvText.NO_TIME && stop <= this.from) || start < this.from - 12 * HOUR) return
        if (stop == XmltvText.NO_TIME || stop <= start) stop = 0              // repaired in finish()
        if (stored > limits.store * 2 && start > now + 6 * HOUR) return
        // Memory is short: descriptions only for what is on now and next.
        val near = if (start <= now) !(stop <= now) else (nextStart[id]?.let { start <= it } ?: true)
        if (near && start > now) nextStart[id] = start
        val max = if (near || stored < limits.store / 2) 400 else if (stored < limits.store) 120 else 0
        val title = child(TITLE_OPEN, TITLE_CLOSE, from, to).take(200)
        if (title.isEmpty() || stored > limits.store * 5) return
        var desc = if (max > 0) child(DESC_OPEN, DESC_CLOSE, from, to) else ""
        if (desc.length > max) {
            desc = desc.substring(0, max - 1)
            if (Character.isHighSurrogate(desc.last())) desc = desc.dropLast(1)
            val space = desc.lastIndexOf(' ')
            if (space >= 0 && desc.length - space - 1 <= 20) desc = desc.substring(0, space)
            desc += '…'
        }
        var category = child(CATEGORY_OPEN, CATEGORY_CLOSE, from, to).take(60)
        category = categories.getOrPut(category) { category }                // a few words repeated many times
        shows.getOrPut(id) { ArrayList() }.add(Show(start, stop, title, desc, category))
        stored += 160 + 2 * (title.length + desc.length)
        programmes += 1
    }

    // ---- the answer

    private fun repair(list: ArrayList<Show>): ArrayList<Show> {
        list.sortBy { it.start }
        val clean = ArrayList<Show>(list.size)
        var i = 0
        while (i < list.size) {
            val p = list[i]
            var j = i + 1
            while (j < list.size && list[j].start == p.start) j++               // the same show twice
            val next = list.getOrNull(j)
            if (p.stop == 0L) p.stop = next?.start ?: (p.start + HOUR)
            if (next != null && p.stop > next.start) p.stop = next.start       // overlaps would show two programmes "now"
            if (p.stop > from) clean.add(p)
            i = j
        }
        var ahead = 0
        for (p in clean) if (p.stop > now) { p.near = true; if (++ahead == 2) break }
        return clean
    }

    private fun descLimit(p: Show, s: Fit): Int =
        if (p.near) s.near else if (p.stop <= now || p.start > now + s.ahead * HOUR) 0 else s.desc

    class Summary(val channels: Int, val guides: Int, val from: Long, val to: Long)

    /** Writes the NDJSON: maps of at most 500 channels, every guide once, the end line. */
    fun finish(out: Writer): Summary {
        buf = ByteArray(0)
        val byPlainId = HashMap<String, String>()
        val all = LinkedHashMap<String, ArrayList<Show>>()
        for ((id, list) in shows) {
            byPlainId[XmltvText.name(id)] = id                                 // files without <channel> use names as ids
            val clean = repair(list)
            if (clean.isNotEmpty()) all[id] = clean
        }
        shows = LinkedHashMap()
        val map = ArrayList<Pair<String, String>>()
        val guides = LinkedHashSet<String>()
        var mapSize = 0L
        for (c in channels) {
            var found: String? = c.tvgId.trim(Links::isSpace).lowercase().takeIf { it.isNotEmpty() && it in all }
            val names = arrayOf(XmltvText.name(c.name), XmltvText.name(c.alt))
            if (found == null) for (n in names) { found = nameIds[n]?.firstOrNull { it in all }; if (found != null) break }
            if (found == null) for (n in names) { found = byPlainId[n.ifEmpty { "-" }]; if (found != null) break }
            if (found == null || found !in all) continue
            map.add(Pair(c.id, found))
            mapSize += c.id.length + 2 * found.length + 8
            guides.add(found)
        }
        // First the descriptions of later programmes go, then the window; now and next lose theirs last of all.
        var step = FIT.last()
        for (s in FIT) {
            var total = mapSize.toDouble()
            val until = now + s.window * HOUR
            for (id in guides) {
                total += id.length + 16
                for (p in all[id]!!) { if (p.start >= until) break; total += p.base + minOf(p.desc.length, descLimit(p, s)) * p.wide }
            }
            step = s
            if (total <= limits.output * 0.95) break
        }
        val to = now + step.window * HOUR
        val text = StringBuilder(65536)
        for (part in map.chunked(500)) {
            text.append("{\"m\":")
            Json.write(text, part.toMap())
            text.append("}\n")
            if (text.length >= 32768) { out.append(text); text.setLength(0) }
        }
        for (id in guides) {
            text.append("{\"k\":"); Json.quote(text, id); text.append(",\"p\":[")
            var comma = false
            for (p in all.remove(id)!!) {                                      // the memory is given back
                if (p.start >= to) continue
                val max = descLimit(p, step)
                var d = p.desc
                if (d.length > max) {
                    d = if (max == 0) "" else { val x = d.substring(0, max - 1); (if (Character.isHighSurrogate(x.last())) x.dropLast(1) else x) + '…' }
                }
                if (comma) text.append(',')
                comma = true
                text.append('[').append(p.start).append(',').append(p.stop).append(',')
                Json.quote(text, p.title); text.append(',')
                Json.quote(text, d); text.append(',')
                Json.quote(text, p.category); text.append(']')
            }
            text.append("]}\n")
            if (text.length >= 32768) { out.append(text); text.setLength(0) }
        }
        text.append("{\"end\":1,\"from\":").append(from).append(",\"to\":").append(to).append("}\n")   // its absence means a broken answer
        out.append(text)
        return Summary(map.size, guides.size, from, to)
    }

    /** window: hours ahead; near: description length for now and next; desc: for the others, up to `ahead` hours */
    private class Fit(val window: Int, val near: Int, val desc: Int, val ahead: Int)

    private companion object {
        const val HOUR = 3600000L
        const val MAX_ELEMENT = 1024 * 1024
        const val LT = 60.toByte()
        fun b(s: String) = s.toByteArray(Charsets.ISO_8859_1)
        val GT = b(">"); val COMMENT = b("<!--"); val COMMENT_END = b("-->")
        val PROGRAMME = b("<programme"); val CHANNEL = b("<channel")
        val PROGRAMME_OPEN = b("<programme "); val CHANNEL_OPEN = b("<channel ")
        val PROGRAMME_CLOSE = b("</programme"); val CHANNEL_CLOSE = b("</channel")
        val NAME_OPEN = b("<display-name"); val NAME_CLOSE = b("</display-name")
        val TITLE_OPEN = b("<title"); val TITLE_CLOSE = b("</title")
        val DESC_OPEN = b("<desc"); val DESC_CLOSE = b("</desc")
        val CATEGORY_OPEN = b("<category"); val CATEGORY_CLOSE = b("</category")
        fun attr(name: String) = Regex("\\s$name\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')")
        val ID = attr("id"); val CHANNEL_ID = attr("channel"); val START = attr("start"); val STOP = attr("stop")
        val TV = Regex("<tv[\\s>]", RegexOption.IGNORE_CASE)
        val ENCODING = Regex("^\\s*(?:\\u00ef\\u00bb\\u00bf)?\\s*<\\?xml[^>]*encoding\\s*=\\s*[\"']([\\w-]+)", RegexOption.IGNORE_CASE)
        val FIT = listOf(
            Fit(36, 400, 400, 36), Fit(36, 400, 400, 12), Fit(36, 400, 200, 12), Fit(36, 400, 120, 6), Fit(36, 400, 0, 0),
            Fit(24, 400, 0, 0), Fit(12, 400, 0, 0), Fit(6, 400, 0, 0), Fit(6, 200, 0, 0), Fit(6, 100, 0, 0), Fit(6, 50, 0, 0)
        )
    }
}
