package app.homebox.iptv.player

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import android.graphics.Rect
import android.view.SurfaceView
import android.view.View
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import kotlin.math.roundToInt

/** Rectangle of the page in CSS px, with the width of the page to know its scale. */
data class PageRect(val x: Float, val y: Float, val w: Float, val h: Float, val pageWidth: Float, val ms: Long) {
    /** The page always fills [viewWidth] device px, whatever the density, the TV scaling or the split screen. */
    fun toDevice(viewWidth: Int): Rect4 {
        val k = if (pageWidth > 0) viewWidth / pageWidth else 1f
        val l = (x * k).roundToInt(); val t = (y * k).roundToInt()
        return Rect4(l, t, ((x + w) * k).roundToInt() - l, ((y + h) * k).roundToInt() - t)
    }
}

data class Rect4(val x: Int, val y: Int, val w: Int, val h: Int)

/** Size of the picture inside the box: "fit" keeps the shape; "fill" and "zoom" take all (zoom crops in the decoder's output). */
fun pictureSize(boxW: Int, boxH: Int, ratio: Float, aspect: String): Pair<Int, Int> = when {
    aspect != "fit" || ratio <= 0f || boxW <= 0 || boxH <= 0 -> boxW to boxH
    boxW.toFloat() / boxH > ratio -> (boxH * ratio).roundToInt() to boxH
    else -> boxW to (boxW / ratio).roundToInt()
}

/**
 * The picture under the page.
 *
 * SurfaceView and not TextureView: its surface goes straight to the display hardware. TV boxes need that for 4K, HDR and
 * smooth 50 fps, phones save a GPU copy of every frame, and the small window animates properly. It lies behind the
 * window and shows through a hole that the transparent WebView is then drawn over, so the page stays on top. The price:
 * the system cannot clip its corners, so the page paints rounded corners itself.
 */
class VideoBox(context: Context) : FrameLayout(context) {
    val surface = SurfaceView(context)
    /** Hides the last frame of the previous channel. */
    private val shutter = View(context).apply { setBackgroundColor(Color.BLACK) }
    private var ratio = 0f
    private var aspect = "fit"
    private var wanted: PageRect? = null
    private var small = false
    private var animator: ValueAnimator? = null

    init {
        setBackgroundColor(Color.BLACK)
        addView(surface, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        addView(shutter, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        visibility = INVISIBLE
    }

    fun setRatio(r: Float) { if (ratio != r) { ratio = r; requestLayout() } }
    fun setAspect(a: String) { if (aspect != a) { aspect = a; requestLayout() } }
    fun cover(on: Boolean) { shutter.visibility = if (on) VISIBLE else INVISIBLE }

    fun setRect(r: PageRect) { wanted = r; place(r.ms) }

    /** The small window of the system: the picture alone, over everything. */
    fun setSmall(on: Boolean) { small = on; place(0) }

    /** Call when the size of the parent changes. */
    fun replace() = place(0)

    fun covers(): Boolean {
        val p = parent as? View ?: return false
        return p.width > 0 && width >= p.width * 0.95f && height >= p.height * 0.9f
    }

    fun onScreen() = Rect(left, top, right, bottom)

    private fun place(ms: Long) {
        val p = parent as? View ?: return
        if (p.width == 0) return
        val to = if (small) Rect4(0, 0, p.width, p.height) else (wanted ?: return).toDevice(p.width)
        animator?.cancel(); animator = null
        if (ms <= 0 || width == 0) return put(to.x.toFloat(), to.y.toFloat(), to.w.toFloat(), to.h.toFloat())
        val lp = layoutParams as LayoutParams
        val x0 = lp.leftMargin.toFloat(); val y0 = lp.topMargin.toFloat(); val w0 = lp.width.toFloat(); val h0 = lp.height.toFloat()
        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = ms.coerceAtMost(600)
            interpolator = PathInterpolator(0.3f, 0.6f, 0.2f, 1f)
            addUpdateListener {
                val f = it.animatedValue as Float
                put(x0 + (to.x - x0) * f, y0 + (to.y - y0) * f, w0 + (to.w - w0) * f, h0 + (to.h - h0) * f)
            }
            start()
        }
    }

    private fun put(x: Float, y: Float, w: Float, h: Float) {
        val lp = (layoutParams as? LayoutParams) ?: LayoutParams(0, 0)
        lp.leftMargin = x.roundToInt(); lp.topMargin = y.roundToInt()
        lp.width = w.roundToInt(); lp.height = h.roundToInt()
        layoutParams = lp
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val w = r - l; val h = b - t
        val (pw, ph) = pictureSize(w, h, ratio, aspect)
        surface.measure(MeasureSpec.makeMeasureSpec(pw, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(ph, MeasureSpec.EXACTLY))
        surface.layout((w - pw) / 2, (h - ph) / 2, (w - pw) / 2 + pw, (h - ph) / 2 + ph)
        shutter.layout(0, 0, w, h)
    }
}
