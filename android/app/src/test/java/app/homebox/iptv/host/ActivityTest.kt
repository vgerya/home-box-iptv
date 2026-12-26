package app.homebox.iptv.host

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import app.homebox.iptv.MainActivity
import app.homebox.iptv.player.PageRect
import app.homebox.iptv.player.VideoBox
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** The activity on Robolectric: no real WebView, no real decoder. Checks the wiring, not the picture. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [23, 35])
class ActivityTest {
    private fun ViewGroup.all(): List<View> = (0 until childCount).map { getChildAt(it) }
    private fun MainActivity.root() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun MainActivity.web() = root().all().filterIsInstance<WebView>().single()

    private fun touch() = shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature(PackageManager.FEATURE_TOUCHSCREEN, true)

    @Test fun phonePageOverVideo() {
        touch()
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        val a = c.get()
        assertEquals(WebHost.ORIGIN + "/assets/mobile.html", shadowOf(a.web()).lastLoadedUrl)
        assertTrue(a.root().indexOfChild(a.web()) > a.root().all().indexOfFirst { it is VideoBox })
        assertEquals("touch", JSONObject(a.infoJson()).getString("mode"))
        assertFalse(a.web().settings.allowFileAccess)
        assertFalse(a.web().settings.allowContentAccess)
        c.pause().stop().start().resume().pause().stop().destroy()
    }

    @Test fun playPauseBackgroundAndReturn() {
        touch()
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        val a = c.get()
        val o = JSONObject("""{"gen":5,"id":"x","name":"N","url":" http://127.0.0.1:1/a.ts ","headers":{"userAgent":"A\nB","referrer":""}}""")
        val ch = Bridge.channel(o)
        assertEquals("http://127.0.0.1:1/a.ts", ch.url); assertEquals("AB", ch.userAgent); assertNull(ch.referrer)
        a.play(ch, PageRect(0f, 0f, 320f, 180f, 320f, 0))
        ShadowLooper.idleMainLooper(300, java.util.concurrent.TimeUnit.MILLISECONDS)
        assertEquals(View.VISIBLE, a.root().all().first { it is VideoBox }.visibility)
        a.aspect("zoom"); a.setTrack("AUDIO", 0); a.setRect(PageRect(0f, 0f, 320f, 470f, 320f, 200)); a.pause(); a.resume()
        c.pause().stop(); c.start().resume(); a.stop(); c.pause().stop().destroy()
    }

    @Test fun tvPageAndKeys() {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature(PackageManager.FEATURE_LEANBACK, true)
        val a = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        assertEquals(WebHost.ORIGIN + "/assets/index.html", shadowOf(a.web()).lastLoadedUrl)
        a.pageReady(); ShadowLooper.idleMainLooper()
        assertTrue(a.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_PROG_YELLOW)))
        assertTrue(shadowOf(a.web()).lastEvaluatedJavascript.contains("yellow"))
        a.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_BACK)); ShadowLooper.idleMainLooper()
        assertTrue(shadowOf(a.web()).lastEvaluatedJavascript.contains("back"))
        assertFalse(a.isFinishing)
        assertNull(RemoteKeys.name(KeyEvent.KEYCODE_VOLUME_UP))
        assertEquals("digit:7", RemoteKeys.name(KeyEvent.KEYCODE_NUMPAD_7))
    }

    @Test fun aFileSharedBeforeTheStartReachesThePageAndACrashIsSurvived() {
        touch()
        val u = Uri.parse("content://files/1")
        shadowOf(RuntimeEnvironment.getApplication().contentResolver).registerInputStream(u, "#EXTM3U".byteInputStream())
        val a = Robolectric.buildActivity(MainActivity::class.java, Intent(Intent.ACTION_VIEW).setDataAndType(u, "audio/x-mpegurl")).setup().get()
        val w = a.web(); val client = shadowOf(w).webViewClient
        client.onPageStarted(w, w.url, null)
        ShadowLooper.idleMainLooper()
        val host = org.robolectric.util.ReflectionHelpers.getField<WebHost>(a, "web")
        val js = org.robolectric.util.ReflectionHelpers.getField<app.homebox.iptv.bridge.LinkApi>(a, "link")
        /* what waits for the page to be ready */
        val seen = org.robolectric.util.ReflectionHelpers.getField<List<String>>(host, "queue").first { "shared" in it }
        val token = Regex("token\\\\\":\\\\\"([^\\\\]+)").find(seen)!!.groupValues[1]
        assertEquals("#EXTM3U", js.open(token)!!.stream.use { it.readBytes().decodeToString() })
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            assertTrue(client.onRenderProcessGone(w, object : android.webkit.RenderProcessGoneDetail() {
                override fun didCrash() = true
                override fun rendererPriorityAtExit() = 0
            }))
            assertTrue(a.web() !== w); assertFalse(a.isFinishing)
        }
    }

    @Test fun onlyOurPageAndNoPrivateFiles() {
        for (u in listOf("http://appassets.androidplatform.net/assets/index.html", "https://appassets.androidplatform.net:444/assets/index.html",
            "https://appassets.androidplatform.net.evil.com/assets/x", "https://x@evil.com/assets/", "file:///android_asset/index.html", "javascript:alert(1)", "https://appassets.androidplatform.net/dl/x"))
            assertFalse(u, WebHost.isOurs(Uri.parse(u)))
        assertTrue(WebHost.isOurs(Uri.parse(WebHost.ORIGIN + "/assets/mobile.html")))
        assertEquals("\"a\\u2028\\\"\"", WebHost.literal("a\u2028\""))
        touch()
        val i = Intent(Intent.ACTION_SEND).setType("audio/x-mpegurl").putExtra(Intent.EXTRA_STREAM, Uri.parse("file:///data/data/app.homebox.iptv/x"))
        val a = Robolectric.buildActivity(MainActivity::class.java, i).setup().get()
        a.pageReady(); ShadowLooper.idleMainLooper()
        assertFalse(shadowOf(a.web()).lastEvaluatedJavascript.orEmpty().contains("token"))
    }
}
