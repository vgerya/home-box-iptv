package app.homebox.iptv.net

import app.homebox.iptv.epg.EpgFetch
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Behind HBNative.fetchText / fetchEpg / cancel. Results arrive on a worker thread as (reqId, token, code): exactly one
 * of token and code is set, exactly once for every request.
 */
class NetService(
    private val store: DlStore,
    playlists: Downloader = Downloader(totalMs = 240000),
    guides: Downloader = Downloader(),
    private val done: (reqId: String, token: String?, code: String?) -> Unit
) {
    private val playlist = PlaylistFetch(playlists)
    private val epg = EpgFetch(guides)
    private val running = ConcurrentHashMap<String, Cancel>()
    private fun pool(threads: Int, queue: Int) = ThreadPoolExecutor(threads, threads, 20, TimeUnit.SECONDS, LinkedBlockingQueue(queue))
        .apply { allowCoreThreadTimeOut(true) }
    private val texts = pool(3, 16)
    private val guide = pool(1, 4)                                             // one guide at a time: memory

    fun fetchText(reqId: String, url: String, userAgent: String = "", referrer: String = "") =
        run(texts, reqId) { playlist.toFile(url, userAgent, referrer, it, store::temp) }

    /** channels: token of a list that the page has posted */
    fun fetchEpg(reqId: String, url: String, channels: String) = run(guide, reqId) { cancel ->
        val list = store.take(channels) ?: throw NetError("BAD_REQUEST")
        epg.toFile(url, EpgFetch.channels(list), cancel, temp = store::temp)
    }

    fun cancel(reqId: String) { running[reqId]?.cancel() }

    /** The page starts anew: its requests are stopped and stay without an answer (its numbers may repeat). */
    fun reset() { val old = running.values.toList(); running.clear(); old.forEach { it.silent = true; it.cancel() } }

    fun stop() { running.values.forEach { it.cancel() }; texts.shutdown(); guide.shutdown() }

    private fun run(pool: ThreadPoolExecutor, reqId: String, work: (Cancel) -> File) {
        val cancel = Cancel()
        running[reqId] = cancel
        val task = Runnable {
            var token: String? = null
            var code: String? = null
            try { cancel.check(); val f = work(cancel); token = store.publish(f) }
            catch (e: NetError) { code = e.code }
            catch (e: OutOfMemoryError) { code = "TOO_BIG" }
            catch (e: Exception) { code = "NET" }                                // also a full disk
            if (cancel.cancelled) { token?.let { store.drop(it) }; token = null; code = "CANCELLED" }
            running.remove(reqId, cancel)
            if (!cancel.silent) done(reqId, token, code)
        }
        try { pool.execute(task) } catch (e: RejectedExecutionException) { running.remove(reqId, cancel); done(reqId, null, "BUSY") }
    }
}
