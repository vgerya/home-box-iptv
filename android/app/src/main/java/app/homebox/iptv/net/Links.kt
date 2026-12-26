package app.homebox.iptv.net

import java.net.IDN
import java.net.URLDecoder
import java.net.URLEncoder

/** Reading what people paste: the same rules as extractUrl, parseXtream and xtreamUrls in app/service/service.js. */
object Links {
    class Xtream(val server: String, val user: String, val pass: String, val link: Boolean)
    class Urls(val url: String, val epgUrl: String)

    private val I = RegexOption.IGNORE_CASE
    private val INVISIBLE = Regex("[\\u200b-\\u200f\\u202a-\\u202e\\u2060\\ufeff\\u00ad]")
    private val AMP = Regex("&amp;", I)
    private val HTTP = Regex("https?://[^\\s<>\"'`«»“”|\\\\]+", I)
    private val PLAYLIST = Regex("get\\.php|\\.m3u8?|type=m3u", I)
    private val BARE = Regex(
        "(?:^|[\"'«“(<:=])((?:[^\\s:/?#@\"'«»“”<>()=,;]+:[^\\s/?#@\"'«»“”<>]+@)?" +
            "(?:(?:[a-z0-9а-яё](?:[a-z0-9а-яё-]*[a-z0-9а-яё])?\\.)+(?:[a-zа-яё]{2,}|xn--[a-z0-9-]+)|\\d{1,3}(?:\\.\\d{1,3}){3})" +
            "(?::\\d{1,5})?(?:[/?][^\\s<>\"'`«»“”|\\\\]*)?)", I)
    private val FILE_NAME = Regex("^http://[^/]+\\.(m3u8?|txt|xml|gz)$", I)
    private val VALID = Regex("^https?://[^/?#]*[^/?#.:@]", I)
    private val SPACE = Regex("\\s+")

    /** JavaScript's \s knows more spaces than Java's. */
    private fun plainSpaces(s: String) = buildString(s.length) { for (c in s) append(if (isSpace(c)) ' ' else c) }

    fun isSpace(c: Char) = c <= ' ' && (c == ' ' || c in '\t'..'\r') || c == '\u00a0' || c == '\u1680' || c in '\u2000'..'\u200a' ||
        c == '\u2028' || c == '\u2029' || c == '\u202f' || c == '\u205f' || c == '\u3000' || c == '\ufeff'

    fun extractUrl(raw: String?): String {
        val text = plainSpaces(INVISIBLE.replace((raw ?: "").take(20000), "")).replace(AMP, "&")
        val found = HTTP.findAll(text).map { it.value }.toList()
        var pick = found.firstOrNull { PLAYLIST.containsMatchIn(it) } ?: found.firstOrNull() ?: ""
        if (pick.isEmpty()) {
            // Word by word: the expression recurses, a long word would overflow the stack.
            for (word in text.split(SPACE)) {
                if (word.length > 2048 || word.indexOf('.') < 0) continue
                val m = BARE.find(word) ?: continue
                pick = "http://" + m.groupValues[1]
                break
            }
        }
        pick = pick.trimEnd { it in ".,;:!?])}*" }
        if (FILE_NAME.containsMatchIn(pick) || pick.length > 4096 || !VALID.containsMatchIn(pick)) return ""
        val scheme = pick.indexOf("://")
        return pick.substring(0, scheme).lowercase() + pick.substring(scheme)
    }

    private val XTREAM = Regex("^(https?://[^?#]*?)/(?:get|player_api|xmltv)\\.php\\?(.*)$", I)
    private const val USER = "user\\s?name|user|login|логин|пользователь|имя пользователя"
    private const val PASS = "password|pass|pwd|пароль"
    private const val SERVER = "server(?: url)?|host(?: url)?|portal(?: url)?|url|dns|сервер|портал|хост|адрес"
    private fun fieldRule(names: String) = Regex("(?:^|[^a-zа-яё])(?:$names)\\s*(?:[:=]|\\s-|—|–)\\s*(\\S+)", I)
    private val USER_FIELD = fieldRule(USER)
    private val PASS_FIELD = fieldRule(PASS)
    private val SERVER_FIELD = fieldRule(SERVER)
    private val COMPLETE = Regex("\\?|\\.m3u8?$", I)

    fun parseXtream(raw: String?): Xtream? {
        val text = plainSpaces((raw ?: "").take(20000)).replace(AMP, "&")
        val url = extractUrl(text)
        XTREAM.find(url)?.let { link ->
            val q = query(link.groupValues[2].substringBefore('#'), lowerKeys = true)
            val user = q["username"]; val pass = q["password"]
            return if (user.isNullOrEmpty() || pass.isNullOrEmpty()) null else Xtream(link.groupValues[1], user, pass, true)
        }
        // "username=" inside a link belongs to that link.
        val words = HTTP.replace(text, " ").split(SPACE).filterNot { w ->
            val q = w.indexOf('?'); val dot = w.indexOf('.')
            dot in 0 until q && w.indexOf('=', q) > 0
        }.joinToString(" ")
        fun field(rule: Regex, from: String) = rule.find(from)?.groupValues?.get(1)?.trimEnd(',', ';') ?: ""
        val user = field(USER_FIELD, words); val pass = field(PASS_FIELD, words)
        val server = extractUrl(field(SERVER_FIELD, text)).ifEmpty { url }
        if (COMPLETE.containsMatchIn(server)) return null
        return if (server.isEmpty() || user.isEmpty() || pass.isEmpty()) null else Xtream(server.trimEnd('/'), user, pass, false)
    }

    fun query(q: String, lowerKeys: Boolean = false): Map<String, String> {
        val out = HashMap<String, String>()
        for (part in q.split('&')) {
            val eq = part.indexOf('=')
            if (eq < 0) continue
            try {
                val key = URLDecoder.decode(part.substring(0, eq), "UTF-8")
                out[if (lowerKeys) key.lowercase() else key] = URLDecoder.decode(part.substring(eq + 1), "UTF-8")
            } catch (e: IllegalArgumentException) { /* broken escape: skip */ }
        }
        return out
    }

    private fun encode(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
        .replace("%21", "!").replace("%27", "'").replace("%28", "(").replace("%29", ")").replace("%7E", "~")

    private val API_FILE = Regex("/(get|player_api|xmltv)\\.php$", I)
    private val PANEL = Regex("/(c|panel_api\\.php)?/*$", I)
    private val PARTS = Regex("^(https?)://([^/?#]*)([^?#]*)", I)

    fun xtreamUrls(server: String?, user: String, pass: String): Urls? {
        val m = PARTS.find(extractUrl(server)) ?: return null
        if (user.isEmpty() || pass.isEmpty()) return null
        val host = m.groupValues[2].substringAfterLast('@')
        val path = PANEL.replaceFirst(API_FILE.replaceFirst(m.groupValues[3], ""), "")
        val root = m.groupValues[1].lowercase() + "://" + host.lowercase() + path
        val auth = "username=" + encode(user) + "&password=" + encode(pass)
        return Urls("$root/get.php?$auth&type=m3u_plus&output=ts", "$root/xmltv.php?$auth")
    }

    private val TYPE = Regex("[?&]type=", I)
    private val PLAIN_TYPE = Regex("([?&]type=)m3u(?=&|$)", I)

    /** What a pasted text means as a playlist address: complete Xtream links get groups, logos and a guide. */
    fun fromPaste(raw: String?): Urls? {
        var url = extractUrl(raw)
        if (url.isEmpty()) return null
        val login = parseXtream(url)
        if (login == null || !login.link) return Urls(url, "")
        val made = xtreamUrls(login.server, login.user, login.pass) ?: return Urls(url, "")
        url = when {
            !url.contains("/get.php?", ignoreCase = true) -> made.url
            !TYPE.containsMatchIn(url) -> "$url&type=m3u_plus&output=ts"
            else -> PLAIN_TYPE.replaceFirst(url, "$1m3u_plus")
        }
        return Urls(url, made.epgUrl)
    }

    fun hostOf(url: String?): String {
        val m = PARTS.find(url ?: "") ?: return ""
        val host = m.groupValues[2].substringAfterLast('@')
        val name = if (host.startsWith("[")) host.substringBefore(']') + "]" else host.substringBefore(':')
        return name.lowercase().removePrefix("www.")
    }

    /** Several guide addresses separated by commas, as in url-tvg. */
    fun guideUrls(raw: String?): List<String> =
        (raw ?: "").split(Regex("[,;\\s]+(?=https?:)", I)).map { extractUrl(it) }.filter { it.isNotEmpty() }.take(5)

    /** An address java.net.URL can take: host in punycode, other letters and spaces as %XX. null = not an http address. */
    fun ascii(url: String): String? {
        val m = PARTS.find(url) ?: return null
        val authority = m.groupValues[2]
        val login = authority.substringBeforeLast('@', "")
        var host = authority.substringAfterLast('@')
        var port = ""
        if (!host.startsWith("[")) { port = host.substringAfter(':', ""); host = host.substringBefore(':') }
        if (host.any { it.code > 126 }) host = try { IDN.toASCII(host) } catch (e: IllegalArgumentException) { return null }
        if (host.isEmpty() || port.any { it !in '0'..'9' } || (port.isNotEmpty() && (port.length > 5 || port.toInt() > 65535))) return null
        val rest = url.substring(m.groupValues[1].length + 3 + authority.length).substringBefore('#')
        val out = StringBuilder(m.groupValues[1].lowercase()).append("://")
        if (login.isNotEmpty()) out.append(escape(login)).append('@')
        out.append(host)
        if (port.isNotEmpty()) out.append(':').append(port)
        if (!rest.startsWith("/")) out.append('/')
        return out.append(escape(rest)).toString()
    }

    private fun escape(s: String): String {
        if (s.all { it.code in 33..126 }) return s
        val out = StringBuilder()
        for (b in s.toByteArray()) { val n = b.toInt() and 255; if (n in 33..126) out.append(n.toChar()) else out.append('%').append("%02X".format(n)) }
        return out.toString()
    }
}
