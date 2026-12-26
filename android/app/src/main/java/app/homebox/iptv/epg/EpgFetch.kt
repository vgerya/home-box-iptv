package app.homebox.iptv.epg

import app.homebox.iptv.net.Cancel
import app.homebox.iptv.net.Downloader
import app.homebox.iptv.net.Json
import app.homebox.iptv.net.Links
import app.homebox.iptv.net.NetError
import java.io.File
import java.io.InputStream

/** Guide addresses + channel list -> NDJSON file; the same as POST /tv/epg on the TV. */
class EpgFetch(private val downloader: Downloader, private val limits: EpgLimits = limitsFor(Runtime.getRuntime().maxMemory())) {
    fun toFile(raw: String, channels: List<EpgChannel>, cancel: Cancel, now: Long = System.currentTimeMillis(), temp: () -> File): File {
        val urls = Links.guideUrls(raw)
        if (urls.isEmpty()) throw NetError("BAD_URL")
        val collector = EpgCollector(channels, now, limits)
        val options = Downloader.Options(limits.raw, limits.unpacked)
        var error: NetError? = null
        var good = 0
        var file: File? = null
        try {
            for (url in urls) {
                collector.newFile()
                try {
                    downloader.get(url, options, cancel) { b, n -> collector.write(b, n) }
                    collector.endFile()
                    good += 1
                } catch (e: NetError) {
                    if (e.code == "CANCELLED") throw e
                    if (error == null) error = e
                    if (collector.programmes > 0) good += 1                    // cut off half-way: what we have is still useful
                }
            }
            if (good == 0) throw error ?: NetError("NET")
            file = temp()
            file.bufferedWriter(bufferSize = 65536).use { collector.finish(it) }
            cancel.check()
            return file
        } catch (e: OutOfMemoryError) { file?.delete(); throw NetError("TOO_BIG") } catch (e: Throwable) { file?.delete(); throw e }
    }

    companion object {
        /** The limits of the TV service, less where Android gives the app a small heap. */
        fun limitsFor(heap: Long) = EpgLimits(store = minOf(24L * 1024 * 1024, heap / 10))

        /** One JSON object {id, name, tvgId?, alt?} per line. */
        fun channels(lines: InputStream): List<EpgChannel> {
            fun Map<*, *>.text(k: String) = this[k]?.toString() ?: ""
            return lines.bufferedReader().useLines { all ->
                all.take(100000).mapNotNull { Json.parseObject(it) }.filter { it["id"] != null }
                    .map { EpgChannel(it.text("id"), it.text("tvgId"), it.text("name"), it.text("alt")) }.toList()
            }
        }
    }
}
