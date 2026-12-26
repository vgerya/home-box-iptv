package app.homebox.iptv

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.OpenableColumns
import android.util.Rational
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.homebox.iptv.bridge.LinkApi
import app.homebox.iptv.host.Bridge
import app.homebox.iptv.host.CappedStream
import app.homebox.iptv.host.Mode
import app.homebox.iptv.host.RemoteKeys
import app.homebox.iptv.host.Trouble
import app.homebox.iptv.host.WebHost
import app.homebox.iptv.link.createLink
import app.homebox.iptv.net.installTlsRoots
import app.homebox.iptv.player.Channel
import app.homebox.iptv.player.ExoEngine
import app.homebox.iptv.player.PageRect
import app.homebox.iptv.player.PlayerEvent
import app.homebox.iptv.player.PlayerSession
import app.homebox.iptv.player.Scheduler
import app.homebox.iptv.player.SoundFocus
import app.homebox.iptv.player.SystemMedia
import app.homebox.iptv.player.VideoBox
import org.json.JSONObject
import java.io.IOException
import java.net.CookieHandler
import java.net.CookieManager
import java.util.concurrent.Executors

/** One activity: the video at the bottom, the page over it. Rotation and resizing do not recreate it, so the stream goes on. */
class MainActivity : Activity(), Bridge.App {
    private val main = Handler(Looper.getMainLooper())
    private var tv = false
    private lateinit var mode: Mode
    private var trouble: Trouble? = null
    /** Other apps' files may be slow to answer: never on the main thread. */
    private val files = Executors.newSingleThreadExecutor()
    private var pip = false
    private var askedScreenOn = false
    private var barsHidden = false
    private lateinit var root: FrameLayout
    private lateinit var box: VideoBox
    private lateinit var engine: ExoEngine
    private lateinit var session: PlayerSession
    private lateinit var media: SystemMedia
    private lateinit var web: WebHost
    private lateinit var link: LinkApi
    private var network: ConnectivityManager.NetworkCallback? = null
    private val accessibility by lazy { getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager }
    /** TalkBack: the page then keeps its controls on the screen. */
    @Volatile private var reader = false
    private val readerChanged = AccessibilityManager.TouchExplorationStateChangeListener { on ->
        reader = on
        web.emit("reader", JSONObject().put("reader", on))
    }
    @Volatile private var safe = JSONObject()

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        installTlsRoots()                        // Android 6 and 7 do not know the newer certificate authorities
        mode = Mode(this)
        tv = mode.isTv()
        if (CookieHandler.getDefault() == null) CookieHandler.setDefault(CookieManager())   // some portals tie a stream to a cookie
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= 28) {
            window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        }
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        box = VideoBox(this)
        root.addView(box, FrameLayout.LayoutParams(1, 1))
        setContentView(root, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        bars().apply { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false }

        engine = ExoEngine(this, box)
        session = PlayerSession(engine, object : Scheduler {
            override fun now() = SystemClock.elapsedRealtime()
            override fun after(ms: Long, block: () -> Unit): () -> Unit {
                val r = Runnable(block)
                main.postDelayed(r, ms)
                return { main.removeCallbacks(r) }
            }
        }, SoundFocus(this, { session }, engine::quiet), ::playerEvent)
        media = SystemMedia(this, session) { step ->
            val name = if (step > 0) "chup" else "chdown"
            web.key(name, down = true, repeat = false)
            web.key(name, down = false, repeat = false)
        }
        session.changed = ::playerChanged

        web = WebHost(this, root, tv, Bridge(this) { link }, { link.open(it) }, onPageStart = {
            session.stop()
            link.resetPage()
        }, onTrouble = ::showTrouble)
        link = createLink(applicationContext, web, tv)

        root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob ->
            if (r - l != or - ol || b - t != ob - ot) root.post { box.replace() }
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            onInsets(insets)
            WindowInsetsCompat.CONSUMED         // the page makes room itself; newer WebViews would do it a second time
        }
        reader = accessibility.isTouchExplorationEnabled
        accessibility.addTouchExplorationStateChangeListener(readerChanged)
        web.start()
        if (tv) hideBars(true)
        watchNetwork()
        if (saved == null) incoming(intent)
    }

    /* ---------- life ---------- */

    override fun onStart() {
        super.onStart()
        web.resume()
        link.setVisible(true)
        session.wake()
    }

    /** Home, another app, a locked screen, a closed small window. While the small window is open this is not called. */
    override fun onStop() {
        super.onStop()
        session.suspend()
        engine.release()
        link.setVisible(false)
        web.pause()
    }

    override fun onDestroy() {
        network?.let { n -> runCatching { connectivity().unregisterNetworkCallback(n) } }
        accessibility.removeTouchExplorationStateChangeListener(readerChanged)
        session.changed = {}
        session.stop()
        engine.release()
        media.release()
        web.destroy()
        files.shutdown()
        link.close()
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    override fun onConfigurationChanged(c: Configuration) {
        super.onConfigurationChanged(c)
        web.emit("font", JSONObject().put("fontScale", fontScale()))
        web.emit("orientation", JSONObject().put("landscape", c.orientation == Configuration.ORIENTATION_LANDSCAPE))
    }

    override fun onWindowFocusChanged(focus: Boolean) {
        super.onWindowFocusChanged(focus)
        if (focus && barsHidden) hideBars(true)          // the bars come back after dialogs
    }

    private fun fontScale() = resources.configuration.fontScale.coerceIn(0.85f, 1.3f).toDouble()

    private fun connectivity() = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private fun watchNetwork() {
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(n: Network) { main.postDelayed({ session.networkBack() }, 500) }
        }
        runCatching {
            connectivity().registerNetworkCallback(
                NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb)
            network = cb
        }
    }

    private fun onInsets(i: WindowInsetsCompat) {
        val s = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
        val keyboard = i.getInsets(WindowInsetsCompat.Type.ime()).bottom
        val d = resources.displayMetrics.density
        fun css(px: Int) = Math.round(px / d)
        val o = JSONObject().put("top", css(s.top)).put("bottom", css(s.bottom)).put("left", css(s.left)).put("right", css(s.right))
        safe = o
        web.emit("safe", JSONObject(o.toString()).put("keyboard", css(keyboard)))
    }

    /* ---------- keys ---------- */

    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        if (trouble != null) return super.dispatchKeyEvent(e)         // plain buttons
        if (!tv && mode.key(e)) { recreate(); return true }
        val name = if (tv) RemoteKeys.name(e.keyCode) else null
        if (name == null) return super.dispatchKeyEvent(e)
        val down = e.action == KeyEvent.ACTION_DOWN
        if (name == "back") {
            if (!down && !e.isCanceled) goBack()
            return true
        }
        if (e.action == KeyEvent.ACTION_DOWN || e.action == KeyEvent.ACTION_UP) web.key(name, down, down && e.repeatCount > 0)
        return true
    }

    override fun dispatchTouchEvent(e: MotionEvent): Boolean {
        if (mode.touch(e)) { recreate(); return true }
        return super.dispatchTouchEvent(e)
    }

    override fun setMode(value: String) { if (mode.set(value)) recreate() }

    private fun showTrouble(on: Boolean) {
        trouble?.let { root.removeView(it) }
        trouble = null
        if (!on) { web.view?.requestFocus(); return }
        session.stop()
        trouble = Trouble(this) { showTrouble(false); web.destroy(); web.start() }.also {
            root.addView(it, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
    }

    @Deprecated("The page decides; predictive back is off for this app")
    override fun onBackPressed() = goBack()

    private fun goBack() { if (web.isReady && trouble == null) web.emit("back", JSONObject()) else finish() }

    /* ---------- player ---------- */

    private fun playerEvent(e: PlayerEvent) {
        val o = JSONObject().put("gen", e.gen).put("state", e.state)
        e.code?.let { o.put("code", it) }
        if (e.attempt > 0) o.put("attempt", e.attempt).put("delay", e.delay)
        if (e.w > 0) o.put("w", e.w).put("h", e.h)
        e.paused?.let { o.put("paused", it) }
        e.text?.let { o.put("text", it) }
        web.emit("player", o)
    }

    /** The channel swipe in the small picture may start at the edge: there the system must not take it for "Back". */
    private fun keepSwipes() {
        if (Build.VERSION.SDK_INT < 29 || tv) return
        val on = box.visibility == View.VISIBLE && !pip && !box.covers()
        box.systemGestureExclusionRects = if (on) listOf(Rect(0, 0, box.width, box.height)) else emptyList()
    }

    private fun playerChanged() {
        box.visibility = if (session.channel == null) View.INVISIBLE else View.VISIBLE
        media.update()
        screenOn()
        updatePip()
        root.post { keepSwipes() }
    }

    /** A phone stays on while something plays. On a TV only a full-screen picture holds back the screensaver. */
    private fun screenOn() {
        val active = session.channel != null && !session.paused && session.state != "idle" && session.state != "error"
        val on = askedScreenOn || (active && (!tv || box.covers()))
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun play(channel: Channel, rect: PageRect) {
        media.meta(channel.name, "")
        box.setRect(rect)
        session.play(channel)
    }
    override fun setRect(rect: PageRect) {
        box.setRect(rect)
        root.postDelayed({ screenOn(); updatePip(); keepSwipes() }, rect.ms + 100)
    }
    override fun stop() = session.stop()
    override fun pause() = session.pause()
    override fun resume() = session.resume()
    override fun setTrack(type: String, index: Int) = engine.setTrack(type, index)
    override fun aspect(value: String) { if (value in setOf("fit", "fill", "zoom")) engine.setAspect(value) }
    override fun meta(title: String, subtitle: String) = media.meta(title, subtitle)
    override fun tracksJson() = engine.tracksJson

    /* ---------- small window ---------- */

    private val canPip by lazy {
        !tv && Build.VERSION.SDK_INT >= 26 && packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    }
    private fun wantsPip() = canPip && session.channel != null && !session.paused && session.state == "playing"

    private fun pipParams(): PictureInPictureParams? {
        if (Build.VERSION.SDK_INT < 26) return null
        val b = PictureInPictureParams.Builder()
        /* the system refuses shapes outside 1:2.39 .. 2.39:1 */
        val w = box.surface.width; val h = box.surface.height
        if (w > 0 && h > 0) {
            val r = w.toFloat() / h
            b.setAspectRatio(if (r in 0.42f..2.38f) Rational(w, h) else Rational(16, 9))
        }
        if (!pip) b.setSourceRectHint(box.onScreen())
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(wantsPip()).setSeamlessResizeEnabled(true)
        return b.build()
    }
    private fun updatePip() {
        if (canPip && Build.VERSION.SDK_INT >= 26) runCatching { pipParams()?.let { setPictureInPictureParams(it) } }
    }
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT in 26..30 && wantsPip()) runCatching { pipParams()?.let { enterPictureInPictureMode(it) } }
    }
    override fun onPictureInPictureModeChanged(on: Boolean, c: Configuration) {
        super.onPictureInPictureModeChanged(on, c)
        pip = on
        web.view?.visibility = if (on) View.INVISIBLE else View.VISIBLE
        box.setSmall(on)
        web.emit("pip", JSONObject().put("active", on))
    }

    /* ---------- links and files from outside ---------- */

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        setIntent(i)
        incoming(i)
    }

    private fun incoming(i: Intent?) {
        if (i == null || i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        when (i.action) {
            Intent.ACTION_SEND -> {
                @Suppress("DEPRECATION") val file = i.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
                val text = i.getStringExtra(Intent.EXTRA_TEXT)
                if (file != null) offer("shared", file) else if (!text.isNullOrBlank()) shareText(text)
            }
            Intent.ACTION_VIEW -> i.data?.let { u ->
                if (u.scheme == "http" || u.scheme == "https") shareText(u.toString()) else offer("shared", u)
            }
        }
    }

    private fun shareText(s: String) = web.emit("shared", JSONObject().put("text", s.trim().take(8000)))

    /** Only content:// : a file:// address could point another app at our own private files. */
    private fun offer(event: String, u: Uri) {
        if (u.scheme != "content") return web.emit(event, JSONObject().put("cancelled", true))
        val resolver = applicationContext.contentResolver
        files.execute {
            var name: String? = null
            var size = 0L
            runCatching {
                resolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
                    if (it.moveToFirst()) { name = it.getString(0); size = it.getLong(1) }
                }
            }
            val token = link.adopt { CappedStream(resolver.openInputStream(u) ?: throw IOException("no stream"), MAX_FILE + 1) }
            web.emit(event, JSONObject().put("token", token).put("name", (name ?: u.lastPathSegment ?: "").take(200)).put("size", size))
        }
    }

    override fun pickFile() {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION)          // choosing a file is not leaving: no small window
        try { @Suppress("DEPRECATION") startActivityForResult(i, PICK) } catch (e: ActivityNotFoundException) {
            web.emit("file", JSONObject().put("cancelled", true))
        }
    }

    @Deprecated("Enough for one request")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(request, result, data)
        if (request != PICK) return
        val u = data?.data
        if (result == RESULT_OK && u != null) offer("file", u) else web.emit("file", JSONObject().put("cancelled", true))
    }

    /* ---------- system ---------- */

    override fun infoJson(): String = JSONObject().put("mode", if (tv) "tv" else "touch")
        .put("reader", reader).put("setting", mode.setting).put("touchscreen", mode.touchscreen).put("sdk", Build.VERSION.SDK_INT)
        .put("version", BuildConfig.VERSION_NAME).put("lang", resources.configuration.let {
            if (Build.VERSION.SDK_INT >= 24) it.locales[0] else @Suppress("DEPRECATION") it.locale }.toLanguageTag())
        .put("pip", canPip).put("fontScale", fontScale()).put("safe", safe).toString()

    override fun pageReady() {
        web.pageReady()
        ViewCompat.requestApplyInsets(root)
    }

    override fun clipboard(): String = runCatching {
        val c = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        c.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()?.trim()?.take(8000)
    }.getOrNull() ?: ""

    override fun exit() { if (tv) finishAndRemoveTask() else finish() }

    override fun orientation(value: String) {
        requestedOrientation = when (value) {
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    private fun bars() = WindowCompat.getInsetsController(window, root)
    private fun hideBars(on: Boolean) {
        barsHidden = on
        bars().apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (on) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
        }
    }
    override fun immersive(on: Boolean) = hideBars(on || tv)
    override fun keepScreenOn(on: Boolean) { askedScreenOn = on; screenOn() }
    override fun haptic() { root.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS) }
    override fun openUrl(url: String) {
        if (!Regex("^(https?://|mailto:)", RegexOption.IGNORE_CASE).containsMatchIn(url)) return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)) }
    }

    private companion object {
        const val PICK = 7
        const val MAX_FILE = 60L * 1024 * 1024      // the same limit as for a file from the phone page
    }
}
