package app.homebox.iptv.net

/**
 * A small JSON reader and writer. org.json is only a stub in JVM unit tests, and the guide needs exactly the text that
 * JSON.stringify gives on the TV. Objects become LinkedHashMap, arrays ArrayList, numbers Long or Double.
 */
object Json {
    class Bad : Exception("BAD_JSON")

    fun parse(text: String): Any? = Reader(text).run { val v = value(0); space(); if (at != s.length) throw Bad(); v }

    @Suppress("UNCHECKED_CAST")
    fun parseObject(text: String): Map<String, Any?>? = try { parse(text) as? Map<String, Any?> } catch (e: Bad) { null }

    private class Reader(val s: String) {
        var at = 0

        fun space() { while (at < s.length && (s[at] == ' ' || s[at] == '\n' || s[at] == '\r' || s[at] == '\t')) at++ }

        fun value(depth: Int): Any? {
            if (depth > 60) throw Bad()
            space()
            if (at >= s.length) throw Bad()
            return when (s[at]) {
                '{' -> {
                    val out = LinkedHashMap<String, Any?>()
                    at++; space()
                    if (peek() == '}') { at++; return out }
                    while (true) {
                        space()
                        val key = string()
                        space(); expect(':')
                        out[key] = value(depth + 1)
                        space()
                        if (peek() == ',') { at++; continue }
                        expect('}')
                        return out
                    }
                    @Suppress("UNREACHABLE_CODE") null
                }
                '[' -> {
                    val out = ArrayList<Any?>()
                    at++; space()
                    if (peek() == ']') { at++; return out }
                    while (true) {
                        out.add(value(depth + 1))
                        space()
                        if (peek() == ',') { at++; continue }
                        expect(']')
                        return out
                    }
                    @Suppress("UNREACHABLE_CODE") null
                }
                '"' -> string()
                't' -> word("true", true)
                'f' -> word("false", false)
                'n' -> word("null", null)
                else -> number()
            }
        }

        fun peek(): Char = if (at < s.length) s[at] else '\u0000'
        fun expect(c: Char) { if (peek() != c) throw Bad(); at++ }
        fun word(w: String, v: Any?): Any? { if (!s.startsWith(w, at)) throw Bad(); at += w.length; return v }

        fun number(): Any {
            val from = at
            while (at < s.length && (s[at] in '0'..'9' || s[at] in "+-.eE")) at++
            val t = s.substring(from, at)
            return t.toLongOrNull() ?: t.toDoubleOrNull() ?: throw Bad()
        }

        fun string(): String {
            expect('"')
            val from = at
            while (at < s.length && s[at] != '"' && s[at] != '\\') at++
            if (peek() == '"') return s.substring(from, at++)
            val out = StringBuilder(s.length.coerceAtMost(at - from + 32)).append(s, from, at)
            while (true) {
                if (at >= s.length) throw Bad()
                val c = s[at++]
                if (c == '"') return out.toString()
                if (c != '\\') { out.append(c); continue }
                if (at >= s.length) throw Bad()
                when (val e = s[at++]) {
                    'n' -> out.append('\n'); 't' -> out.append('\t'); 'r' -> out.append('\r')
                    'b' -> out.append('\b'); 'f' -> out.append('\u000c')
                    'u' -> {
                        if (at + 4 > s.length) throw Bad()
                        out.append((s.substring(at, at + 4).toIntOrNull(16) ?: throw Bad()).toChar())
                        at += 4
                    }
                    '"', '\\', '/' -> out.append(e)
                    else -> throw Bad()
                }
            }
        }
    }

    fun write(v: Any?): String = StringBuilder().also { write(it, v) }.toString()

    fun write(out: StringBuilder, v: Any?) {
        when (v) {
            null -> out.append("null")
            is String -> quote(out, v)
            is Boolean, is Int, is Long -> out.append(v.toString())
            is Number -> { val d = v.toDouble(); if (d == Math.rint(d) && Math.abs(d) < 1e15) out.append(d.toLong()) else out.append(d) }
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for ((k, x) in v) { if (!first) out.append(','); first = false; quote(out, k.toString()); out.append(':'); write(out, x) }
                out.append('}')
            }
            is Iterable<*> -> {
                out.append('[')
                var first = true
                for (x in v) { if (!first) out.append(','); first = false; write(out, x) }
                out.append(']')
            }
            else -> quote(out, v.toString())
        }
    }

    private const val HEX = "0123456789abcdef"

    fun quote(out: StringBuilder, s: String) {
        out.append('"')
        for (i in s.indices) {
            val c = s[i]
            when {
                c == '"' -> out.append("\\\"")
                c == '\\' -> out.append("\\\\")
                c >= ' ' && !loneSurrogate(s, i) -> out.append(c)
                c == '\n' -> out.append("\\n")
                c == '\t' -> out.append("\\t")
                c == '\r' -> out.append("\\r")
                c == '\b' -> out.append("\\b")
                c == '\u000c' -> out.append("\\f")
                else -> { out.append("\\u"); for (shift in intArrayOf(12, 8, 4, 0)) out.append(HEX[(c.code shr shift) and 15]) }
            }
        }
        out.append('"')
    }

    private fun loneSurrogate(s: String, i: Int): Boolean {
        val c = s[i]
        if (Character.isHighSurrogate(c)) return i + 1 >= s.length || !Character.isLowSurrogate(s[i + 1])
        return Character.isLowSurrogate(c) && (i == 0 || !Character.isHighSurrogate(s[i - 1]))
    }

    /** UTF-8 length of the quoted string, without building it. */
    fun quotedBytes(s: String): Int {
        var n = 2
        for (i in s.indices) {
            val c = s[i]
            n += when {
                c == '"' || c == '\\' -> 2
                c < ' ' -> if (c == '\n' || c == '\t' || c == '\r' || c == '\b' || c == '\u000c') 2 else 6
                c.code < 0x80 -> 1
                c.code < 0x800 -> 2
                Character.isSurrogate(c) -> if (loneSurrogate(s, i)) 6 else 2
                else -> 3
            }
        }
        return n
    }
}
