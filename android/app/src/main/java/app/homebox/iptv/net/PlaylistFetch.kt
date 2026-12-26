package app.homebox.iptv.net

import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.charset.Charset

/** A playlist into a file, always UTF-8. The checks are those of /tv/fetch. */
class PlaylistFetch(private val downloader: Downloader, private val maxBytes: Long = 60L * 1024 * 1024) {
    fun toFile(raw: String, userAgent: String, referrer: String, cancel: Cancel, temp: () -> File): File {
        val address = Links.extractUrl(raw)
        if (address.isEmpty()) throw NetError("BAD_URL")
        val file = temp()
        try {
            val head = java.io.ByteArrayOutputStream()
            var checked = false
            fun check() {
                checked = true
                val text = String(head.toByteArray(), Charsets.ISO_8859_1).replace("\u0000", "")    // also UTF-16
                if (text.all { Links.isSpace(it) || it == '\u00ef' || it == '\u00bb' || it == '\u00bf' }) throw NetError("EMPTY")
                if (!isPlaylist(text)) throw NetError("NOT_M3U")
            }
            BufferedOutputStream(FileOutputStream(file), 65536).use { out ->
                downloader.get(address, Downloader.Options(maxBytes, maxBytes, userAgent, referrer), cancel) { b, n ->
                    out.write(b, 0, n)
                    if (!checked) { head.write(b, 0, n); if (head.size() >= 8192) check() }
                }
                if (!checked) check()
            }
            return toUtf8(file, temp)
        } catch (e: Throwable) { file.delete(); throw e }
    }

    companion object {
        fun isPlaylist(text: String) = text.contains("#EXTM3U", true) || text.contains("#EXTINF", true)

        /** The same choice as decodeBytes in store.js: UTF-16 by its mark, windows-1251 if hardly any letter is valid UTF-8. */
        fun detect(b: ByteArray, size: Int): Charset? {
            if (size >= 2 && b[0] == 0xff.toByte() && b[1] == 0xfe.toByte()) return Charsets.UTF_16LE
            if (size >= 2 && b[0] == 0xfe.toByte() && b[1] == 0xff.toByte()) return Charsets.UTF_16BE
            var good = 0; var bad = 0; var i = 0
            while (i < size) {
                val c = b[i].toInt() and 255
                val more = when { c < 0x80 -> { i += 1; continue }; c in 0xc2..0xdf -> 1; c in 0xe0..0xef -> 2; c in 0xf0..0xf4 -> 3; else -> 0 }
                if (more > 0 && i + more >= size) break                    // cut by the end of the sample
                if (more > 0 && (1..more).all { b[i + it].toInt() and 0xc0 == 0x80 }) { good += 1; i += more + 1 } else { bad += 1; i += 1 }
            }
            return if (bad > good) Charset.forName("windows-1251") else null
        }

        fun toUtf8(file: File, temp: () -> File): File {
            val sample = ByteArray(400000)
            var n = 0
            FileInputStream(file).use { s -> while (n < sample.size) { val r = s.read(sample, n, sample.size - n); if (r < 0) break; n += r } }
            val charset = detect(sample, n) ?: return file
            val out = temp()
            try {
                file.reader(charset).use { r -> out.writer(Charsets.UTF_8).use { w -> r.copyTo(w, 32768) } }
            } catch (e: Throwable) { out.delete(); throw e }
            file.delete()
            return out
        }
    }
}
