package app.homebox.iptv.player

/** What to play. [gen] is given by the page: events carry it back, so the page can drop those of a channel already left. */
data class Channel(
    val gen: Long,
    val id: String,
    val name: String,
    val url: String,
    val userAgent: String? = null,
    val referrer: String? = null,
)

data class PlayerEvent(
    val gen: Long,
    val state: String,
    val code: String? = null,
    val attempt: Int = 0,
    val delay: Long = 0,
    val w: Int = 0,
    val h: Int = 0,
    val paused: Boolean? = null,
    val text: String? = null,
)

/** Drives the media. One stream at a time; [open] always follows [close]. */
interface Engine {
    fun open(channel: Channel, sink: Sink)
    fun close()
    fun pause()
    fun resume()

    interface Sink {
        fun playing()
        fun buffering()
        /** Called about once a second while the picture moves (or is held by a phone call). */
        fun tick()
        fun ended()
        fun fail(code: String)
        fun size(w: Int, h: Int)
        fun subtitle(text: String)
        /** The system paused playback: headphones were unplugged, another app took the sound. */
        fun pausedBySystem()
        /** Something the viewer should know while the picture goes on. */
        fun notice(code: String)
    }
}

/** The right to make sound. Held from the first channel on, over zaps and reconnects, until playback really stops. */
interface Sound {
    /** false: refused, for example during a phone call. */
    fun take(): Boolean
    fun give()
}

interface Scheduler {
    fun now(): Long
    /** Runs [block] later on the same thread; the result cancels it. */
    fun after(ms: Long, block: () -> Unit): () -> Unit
}

/**
 * The same rules as the TV player (app/js/core/player.js): the last play() wins, a lost stream is opened again after
 * 1, 2, 4 and 8 s, a silent one is noticed after 20 s, the count starts over after 10 s of real playback.
 * It lives here and not in the page because the page sleeps in the small window. Main thread only, no Android classes.
 */
class PlayerSession(
    private val engine: Engine,
    private val clock: Scheduler,
    private val sound: Sound = object : Sound { override fun take() = true; override fun give() {} },
    private val emit: (PlayerEvent) -> Unit,
) {
    var channel: Channel? = null; private set
    var state = "idle"; private set
    var paused = false; private set
    var changed: () -> Unit = {}

    private var serial = 0
    private var tries = 0
    private var opened = false
    private var suspended = false
    private var retrying = false
    private var ready = false
    private var waitsForSound = false
    private var lastPlay = Long.MIN_VALUE / 2
    private var lastTick = 0L
    private var pausedAt = 0L
    private var lastCode = ""
    private var openTimer: (() -> Unit)? = null
    private var watchTimer: (() -> Unit)? = null
    private var stableTimer: (() -> Unit)? = null

    fun play(ch: Channel) {
        clear()
        channel = ch
        tries = 0
        paused = false
        waitsForSound = false
        set("loading", quiet = true)               // the page has shown it already
        if (suspended) return
        val wait = if (clock.now() - lastPlay < ZAP_GAP) ZAP_GAP else 0
        lastPlay = clock.now()
        openTimer = clock.after(wait) { open() }
    }

    fun stop() {
        clear()
        close()
        channel = null
        paused = false
        waitsForSound = false
        sound.give()
        set("idle", quiet = true)
    }

    /** By the viewer, the headphones or another app. Also while a channel is being opened. */
    fun pause() {
        if (channel == null || paused || state == "idle" || state == "error") return
        halt()
        sound.give()
    }

    /** Another app has taken the sound; [forNow]: it will give it back (a call), then playback goes on by itself. */
    fun soundLost(forNow: Boolean) {
        if (channel == null || paused || state == "idle" || state == "error") return
        halt()
        waitsForSound = forNow
    }

    fun soundBack() { if (waitsForSound) resume() }

    private fun halt() {
        val ch = channel ?: return
        paused = true
        waitsForSound = false
        pausedAt = clock.now()
        cancelWatch()
        stableTimer?.invoke(); stableTimer = null
        if (opened) engine.pause() else { openTimer?.invoke(); openTimer = null; retrying = false }
        emit(PlayerEvent(ch.gen, "pause", paused = true))
        changed()
    }

    fun resume() {
        val ch = channel ?: return
        if (!paused) return
        if (!suspended && !sound.take()) {                             // still in a call: the page has to show "paused" again
            emit(PlayerEvent(ch.gen, "pause", paused = true))
            waitsForSound = true
            return
        }
        paused = false
        waitsForSound = false
        emit(PlayerEvent(ch.gen, "pause", paused = false))
        if (suspended) { changed(); return }
        if (!opened || clock.now() - pausedAt > LONG_PAUSE) reopen()   // the server has dropped it, or it is far behind
        else {
            engine.resume()
            if (ready) onPlaying() else { if (state == "playing") set("buffering"); watch(STALL, "STALL") }
        }
        changed()
    }

    fun toggle() = if (paused) resume() else pause()

    /** The app is not visible: free the decoder and the connection, remember the channel. */
    fun suspend() {
        if (suspended) return
        suspended = true
        clear()
        close()
        if (waitsForSound) {                       // the call has covered the app: go on when the viewer is back
            paused = false
            waitsForSound = false
            channel?.let { emit(PlayerEvent(it.gen, "pause", paused = false)) }
        }
        sound.give()
    }

    fun wake() {
        if (!suspended) return
        suspended = false
        if (channel != null && !paused && state != "idle" && state != "error") reopen()
    }

    /** The network is back: do not wait for the next attempt. */
    fun networkBack() {
        if (channel == null || suspended || paused) return
        if (retrying || (state == "error" && lastCode in NETWORK)) reopen()
    }

    private fun reopen() {
        tries = 0
        set("loading")
        open()
    }

    private fun open() {
        clear()
        close()
        val ch = channel ?: return
        if (!sound.take()) { halt(); waitsForSound = true; return }
        val me = serial
        opened = true
        ready = false
        watch(OPEN_TIMEOUT, "TIMEOUT")
        engine.open(ch, object : Engine.Sink {
            private inline fun live(block: () -> Unit) { if (me == serial) block() }
            override fun playing() = live { ready = true; onPlaying() }
            override fun buffering() = live {
                ready = false
                if (paused) return@live
                stableTimer?.invoke(); stableTimer = null
                set("buffering")
                watch(STALL, "STALL")
            }
            override fun tick() = live {
                if (paused) return@live
                lastTick = clock.now()
                if (state == "playing") watch(STALL, "STALL")
            }
            override fun ended() = live { clear(); close(); sound.give(); emit(PlayerEvent(ch.gen, "ended")); state = "idle"; changed() }
            override fun fail(code: String) = live { lost(code) }
            override fun size(w: Int, h: Int) = live { emit(PlayerEvent(ch.gen, "size", w = w, h = h)) }
            override fun subtitle(text: String) = live { emit(PlayerEvent(ch.gen, "subtitle", text = text)) }
            override fun pausedBySystem() = live { pause() }
            override fun notice(code: String) = live { emit(PlayerEvent(ch.gen, "notice", code = code)) }
        })
    }

    private fun onPlaying() {
        if (paused) return
        lastTick = clock.now()
        watch(STALL, "STALL")
        if (stableTimer == null) armStable()
        set("playing")
    }

    private fun armStable() {
        val me = serial
        stableTimer = clock.after(STABLE) {
            if (me == serial) { if (clock.now() - lastTick < 3000) tries = 0 else armStable() }
        }
    }

    private fun lost(code: String) {
        clear()
        close()
        lastCode = code
        val ch = channel ?: return
        if (paused) return                         // opened again by Play
        if (code in FATAL || tries >= DELAYS.size) {
            state = "error"
            sound.give()
            emit(PlayerEvent(ch.gen, "error", code = code, attempt = tries))
            changed()
            return
        }
        val wait = DELAYS[tries++]
        state = "loading"
        retrying = true
        emit(PlayerEvent(ch.gen, "loading", code = code, attempt = tries, delay = wait))
        changed()
        openTimer = clock.after(wait) { open() }
    }

    private fun set(s: String, quiet: Boolean = false) {
        if (state == s) return
        state = s
        channel?.let { if (!quiet) emit(PlayerEvent(it.gen, s)) }
        changed()
    }

    private fun watch(ms: Long, code: String) {
        cancelWatch()
        val me = serial
        watchTimer = clock.after(ms) { if (me == serial) lost(code) }
    }

    private fun cancelWatch() { watchTimer?.invoke(); watchTimer = null }

    /** Everything that belongs to the present stream becomes stale. */
    private fun clear() {
        serial++
        retrying = false
        openTimer?.invoke(); openTimer = null
        stableTimer?.invoke(); stableTimer = null
        cancelWatch()
    }

    private fun close() { if (opened) { opened = false; engine.close() } }

    companion object {
        val DELAYS = longArrayOf(1000, 2000, 4000, 8000)
        const val ZAP_GAP = 250L
        const val OPEN_TIMEOUT = 20_000L
        const val STALL = 20_000L
        const val STABLE = 10_000L
        const val LONG_PAUSE = 30_000L
        val FATAL = setOf("FORMAT", "BAD_URL")
        val NETWORK = setOf("NET", "TIMEOUT", "STALL", "DROP")
    }
}
