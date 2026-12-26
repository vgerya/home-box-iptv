package app.homebox.iptv.host

import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.BatteryManager
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent

/**
 * TV page or touch page. What the device says about itself comes first. Cheap TV boxes call themselves phones: when
 * the very first input is a remote key, that is remembered, and a finger on the screen takes it back.
 */
class Mode(private val context: Context) {
    private val prefs = context.getSharedPreferences("mode", Context.MODE_PRIVATE)
    private val pm = context.packageManager
    private var touched = false

    val touchscreen = pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)
    /** "auto", "tv" or "touch": what the viewer has chosen. */
    val setting: String get() = prefs.getString("setting", "auto") ?: "auto"
    private val learned get() = prefs.getBoolean("remote", false)

    private val realTv = (context.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) || pm.hasSystemFeature("amazon.hardware.fire_tv") ||
        !(touchscreen || pm.hasSystemFeature(PackageManager.FEATURE_FAKETOUCH))

    fun isTv() = when (setting) {
        "tv" -> true
        "touch" -> !touchscreen          // without a touch screen nobody could come back
        else -> realTv || learned
    }

    /** true: the page has to be changed. */
    fun set(value: String): Boolean {
        if (value !in setOf("auto", "tv", "touch")) return false
        val before = isTv()
        prefs.edit().putString("setting", value).putBoolean("remote", false).apply()
        return isTv() != before
    }

    /** A key while the touch page is shown. */
    fun key(e: KeyEvent): Boolean {
        if (setting != "auto" || isTv() || touched || e.action != KeyEvent.ACTION_DOWN || e.keyCode !in DPAD || typist(e)) return false
        prefs.edit().putBoolean("remote", true).apply()
        return true
    }

    /** A touch while the TV page may be shown. The pointer of an "air mouse" is not a finger. */
    fun touch(e: MotionEvent): Boolean {
        if (e.source and InputDevice.SOURCE_TOUCHSCREEN != InputDevice.SOURCE_TOUCHSCREEN) return false
        touched = true
        if (setting != "auto" || realTv || !learned) return false
        prefs.edit().putBoolean("remote", false).apply()
        return true
    }

    /** Arrows of a real keyboard on a phone or a tablet. A box has no battery, whatever its remote claims to be. */
    private fun typist(e: KeyEvent): Boolean {
        val letters = e.device?.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC && e.deviceId != KeyCharacterMap.VIRTUAL_KEYBOARD
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.getBooleanExtra(BatteryManager.EXTRA_PRESENT, true) ?: true
        return letters && battery
    }

    private companion object {
        val DPAD = setOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER)
    }
}
