package app.homebox.iptv.net

import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.security.SecureRandom

/**
 * Big texts between Kotlin and the page: a file in the cache folder and a one-time token, read with
 * fetch('https://appassets.androidplatform.net/dl/<token>'). Nothing here survives a restart.
 */
class DlStore(cacheDir: File, private val keepMs: Long = 10 * 60000L, private val now: () -> Long = System::currentTimeMillis) {
    /** file or source; keep: may be read again until [drop] (a file from the phone that the app may have to load twice). */
    private class Entry(val file: File?, var used: Long, val keep: Boolean = false, val source: (() -> InputStream)? = null)

    private val dir = File(cacheDir, "dl")
    private val entries = LinkedHashMap<String, Entry>()
    private val random = SecureRandom()

    init { dir.deleteRecursively(); dir.mkdirs() }

    private fun token(): String {
        val b = ByteArray(16)
        random.nextBytes(b)
        return b.joinToString("") { "%02x".format(it.toInt() and 255) }
    }

    /** A new empty file; it becomes readable through [publish]. */
    fun temp(): File { sweep(); dir.mkdirs(); return File(dir, token() + ".tmp") }

    fun publish(file: File, keep: Boolean = false): String {
        val t = token()
        val to = File(dir, t)
        if (!file.renameTo(to)) throw NetError("NET")
        synchronized(entries) { entries[t] = Entry(to, now(), keep) }
        return t
    }

    fun put(bytes: ByteArray): String { val f = temp(); FileOutputStream(f).use { it.write(bytes) }; return publish(f) }

    /** Something of another app, opened when it is read. The last few stay until then, also over a restart of the page. */
    fun adopt(source: () -> InputStream): String {
        val t = token()
        synchronized(entries) {
            entries[t] = Entry(null, now(), source = source)
            entries.filterValues { it.source != null }.keys.toList().dropLast(8).forEach { entries.remove(it) }
        }
        return t
    }

    /** For a list that the page sends in several pieces after put(empty). */
    fun append(token: String, text: String) {
        val file = synchronized(entries) { entries[token]?.also { it.used = now() } }?.file ?: return
        if (file.length() + text.length > MAX_POSTED) return drop(token)
        FileOutputStream(file, true).use { it.write(text.toByteArray()) }
    }

    
    /** Once only: the file is gone as soon as the stream is closed. */
    fun take(token: String): InputStream? {
        val e = synchronized(entries) { entries[token]?.also { if (!it.keep) entries.remove(token) } } ?: return null
        return try {
            if (e.file == null) e.source!!() else FileInputStream(e.file).also { if (!e.keep) e.file.delete() }   // the open stream keeps the content
        } catch (x: Exception) { null }                                    // also SecurityException of a content provider
    }

    fun drop(token: String) { synchronized(entries) { entries.remove(token) }?.file?.delete() }

    /** Forgets what nobody came for, and temporary files of broken downloads. */
    fun sweep() {
        val old = now() - keepMs
        val gone = synchronized(entries) { entries.filterValues { it.used < old && !it.keep && it.source == null }.keys.toList() }
        gone.forEach { drop(it) }
        dir.listFiles()?.forEach { if (it.name.endsWith(".tmp") && it.lastModified() < System.currentTimeMillis() - 30 * 60000L) it.delete() }
    }

    /** The page starts anew: its answers and lists go. */
    fun clear() = synchronized(entries) { entries.filterValues { !it.keep && it.source == null }.keys.toList() }.forEach { drop(it) }

    companion object { const val MAX_POSTED = 16 * 1024 * 1024L }
}
