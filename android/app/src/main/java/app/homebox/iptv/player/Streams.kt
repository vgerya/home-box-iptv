package app.homebox.iptv.player

import androidx.media3.common.PlaybackException
import java.net.URLDecoder

enum class Kind { HLS, DASH, RTSP, PROGRESSIVE, NONE }

/** What the address tells about the stream. Pure functions, tested on the JVM. */
object Streams {
    /** Second value: the guess is weak, the other one of HLS / progressive may be tried once. */
    fun guess(url: String): Pair<Kind, Boolean> {
        val scheme = url.substringBefore("://", "").lowercase()
        when (scheme) {
            "rtsp", "rtsps" -> return Kind.RTSP to false
            "udp" -> return Kind.PROGRESSIVE to false
            "http", "https" -> {}
            else -> return Kind.NONE to false
        }
        val bare = url.substringBefore('#')
        val path = bare.substringBefore('?').lowercase()
        val query = bare.substringAfter('?', "").lowercase()
        return when {
            path.endsWith(".mpd") -> Kind.DASH to false
            path.endsWith(".m3u8") || path.endsWith(".m3u") -> Kind.HLS to true
            Regex("\\.(ts|mp4|mkv|mpg|mpeg|flv|m2ts|aac|mp3|webm)$").containsMatchIn(path) -> Kind.PROGRESSIVE to true
            Regex("(^|&)(type|output|format|ext)=(m3u8|hls)(&|$)").containsMatchIn(query) || "/hls/" in path -> Kind.HLS to true
            else -> Kind.PROGRESSIVE to true
        }
    }

    /** user:pass@ is not sent by the platform's HTTP client: address without it, and the login. */
    fun login(url: String): Pair<String, String?> {
        val m = Regex("^(https?://)([^/?#]*)@(.*)$", RegexOption.IGNORE_CASE).find(url) ?: return url to null
        val plain = runCatching { URLDecoder.decode(m.groupValues[2].replace("+", "%2B"), "UTF-8") }.getOrDefault(m.groupValues[2])
        return (m.groupValues[1] + m.groupValues[3]) to plain
    }

    /** Multicast addresses come as udp://@239.0.0.1:1234 */
    fun udp(url: String) = url.replaceFirst(Regex("^udp://@", RegexOption.IGNORE_CASE), "udp://")

    /** Codes of the TV player; HTTP_xxx besides. */
    fun code(errorCode: Int, http: Int?): String = when (errorCode) {
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> if (http == 404 || http == 410) "NOT_FOUND" else "HTTP_" + (http ?: 0)
        PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> "NOT_FOUND"
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT, PlaybackException.ERROR_CODE_TIMEOUT -> "TIMEOUT"
        PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED -> "DROP"      // a broken piece of a live stream
        PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
        PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED,
        PlaybackException.ERROR_CODE_PARSING_MANIFEST_UNSUPPORTED,
        PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
        PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES -> "FORMAT"
        in 2000..2999 -> "NET"
        in 6000..6999 -> "FORMAT"                                               // DRM
        else -> "PLAYER"
    }

    /** The server sent something else than the address promised. */
    fun wrongKind(errorCode: Int) = errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED ||
        errorCode == PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED
}
