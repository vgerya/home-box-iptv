package app.homebox.iptv.host

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.webkit.WebView
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import app.homebox.iptv.R

/** The screen for a device whose WebView is missing, broken or too old for the page. Plain system views: they always work. */
class Trouble(private val activity: Activity, again: () -> Unit) : LinearLayout(activity) {
    init {
        orientation = VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(activity.resources.getColor(R.color.room, null))
        val pad = dp(32)
        setPadding(pad, pad, pad, pad)
        isClickable = true                                  // nothing under it may be touched
        addView(TextView(activity).apply {
            setText(R.string.page_failed)
            setTextColor(0xfff6eefb.toInt())
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            gravity = Gravity.CENTER
            maxWidth = dp(560)
        }, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
        val update = button(R.string.webview_update) { openStore() }
        button(R.string.try_again, again)
        post { update.requestFocus() }
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun button(text: Int, action: () -> Unit) = Button(activity).also {
        it.setText(text)
        it.setOnClickListener { _: View -> action() }
        addView(it, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(20) })
    }

    private fun openStore() {
        val name = (if (Build.VERSION.SDK_INT >= 26) runCatching { WebView.getCurrentWebViewPackage()?.packageName }.getOrNull() else null)
            ?: "com.google.android.webview"
        for (u in listOf("market://details?id=$name", "https://play.google.com/store/apps/details?id=$name")) {
            if (runCatching { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))) }.isSuccess) return
        }
    }
}
