package app.homebox.iptv.epg

import app.homebox.iptv.net.Links
import java.nio.charset.Charset

/** Pieces of XMLTV, read as in app/service/service.js. */
internal object XmltvText {
    private val WINDOWS_1251: Charset = Charset.forName("windows-1251")

    fun charset(cp1251: Boolean): Charset = if (cp1251) WINDOWS_1251 else Charsets.UTF_8

    private fun digits(s: String, from: Int, n: Int): Int {
        if (from + n > s.length) return -1
        var v = 0
        for (i in from until from + n) { val c = s[i]; if (c !in '0'..'9') return -1; v = v * 10 + (c - '0') }
        return v
    }

    private fun daysFromEpoch(year: Int, month: Int, day: Int): Long {      // proleptic Gregorian; overflow of month and day is allowed
        val m0 = month - 1
        val y = year + m0.floorDiv(12)
        val m = m0.mod(12) + 1
        val a = (if (m <= 2) y - 1 else y).toLong()
        val era = a.floorDiv(400L)
        val yoe = a - era * 400
        val doy = (153 * (m + (if (m > 2) -3 else 9)) + 2) / 5
        return era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468 + day - 1
    }

    const val NO_TIME = Long.MIN_VALUE

    /** "20260102060405 +0300"; no zone = UTC, as the XMLTV format says. */
    fun time(s: String): Long {
        var i = 0
        while (i < s.length && Links.isSpace(s[i])) i++
        val year = digits(s, i, 4); val month = digits(s, i + 4, 2); val day = digits(s, i + 6, 2)
        val hour = digits(s, i + 8, 2); val minute = digits(s, i + 10, 2)
        if (year < 0 || month < 0 || day < 0 || hour < 0 || minute < 0) return NO_TIME
        i += 12
        var second = digits(s, i, 2)
        if (second >= 0) i += 2 else second = 0
        if (i + 1 < s.length && s[i] == '.' && s[i + 1] in '0'..'9') { i++; while (i < s.length && s[i] in '0'..'9') i++ }
        while (i < s.length && Links.isSpace(s[i])) i++
        var t = (daysFromEpoch(year, month, day) * 86400 + hour * 3600 + minute * 60 + second) * 1000
        if (i < s.length && (s[i] == '+' || s[i] == '-')) {
            val h = digits(s, i + 1, 2)
            val m = digits(s, if (i + 3 < s.length && s[i + 3] == ':') i + 4 else i + 3, 2)
            if (h >= 0 && m >= 0) t -= (if (s[i] == '-') -1 else 1) * (h * 60L + m) * 60000
        }
        return t
    }

    private val ENTITY = Regex("&(#x[0-9a-f]{1,6}|#\\d{1,7}|[a-z]+);", RegexOption.IGNORE_CASE)
    private val NAMED = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ")

    fun entities(s: String): String {
        if (s.indexOf('&') < 0) return s
        return ENTITY.replace(s) { m ->
            val e = m.groupValues[1]
            if (e[0] != '#') NAMED[e.lowercase()] ?: m.value
            else {
                val n = if (e[1] == 'x' || e[1] == 'X') e.substring(2).toInt(16) else e.substring(1).toInt()
                if (n == 0 || n > 0x10ffff || n in 0xd800..0xdfff) "" else String(Character.toChars(n))
            }
        }
    }

    private fun withoutTags(s: String): String {
        if (s.indexOf('<') < 0) return s
        val out = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val open = s.indexOf('<', i)
            val close = if (open < 0) -1 else s.indexOf('>', open)
            if (close < 0) { out.append(s, i, s.length); break }
            out.append(s, i, open).append(' ')
            i = close + 1
        }
        return out.toString()
    }

    /** Text of an element: CDATA, tags, entities, spaces. */
    fun plain(s: String): String {
        val raw = StringBuilder(s.length)
        var pos = 0
        while (true) {
            val open = s.indexOf("<![CDATA[", pos)
            if (open < 0) break
            raw.append(entities(withoutTags(s.substring(pos, open))))
            var close = s.indexOf("]]>", open)
            if (close < 0) close = s.length
            if (open + 9 < close) raw.append(s, open + 9, close)
            pos = close + 3
        }
        if (pos < s.length) raw.append(entities(withoutTags(s.substring(pos))))
        val out = StringBuilder(raw.length)
        var gap = false
        for (c in raw) {
            if (c < ' ' || Links.isSpace(c)) { gap = out.isNotEmpty(); continue }
            if (gap) { out.append(' '); gap = false }
            out.append(c)
        }
        return out.toString()
    }

    private val MARKS = Regex(" (?:(?:hd|fhd|uhd|sd|hq|4k|8k|hevc|h ?26[45]|50 ?fps|orig|original)(?= |$) ?)+")

    private fun separator(c: Char) = Links.isSpace(c) || c in '!'..'*' || c in ','..'/' || c in ':'..'@' || c in '['..'`' || c in '{'..'~' ||
        c in '\u00a0'..'\u00bf' || c in '\u2010'..'\u2027' || c in '\u2030'..'\u205e'

    /** Channel names compare without case, punctuation and quality marks; "+2" stays. */
    fun name(s: String?): String {
        if (s.isNullOrEmpty()) return ""
        val out = StringBuilder(s.length)
        for (c in s.lowercase()) {
            if (separator(c)) { if (out.isEmpty() || out.last() != ' ') out.append(' ') } else out.append(if (c == 'ё') 'е' else c)
        }
        return MARKS.replace(out, " ").replace(" ", "")
    }
}
