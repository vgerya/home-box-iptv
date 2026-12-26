package app.homebox.iptv.host

import android.view.KeyEvent

/** Remote control -> names of HB.keys (app/js/core/keys.js). */
object RemoteKeys {
    private val names = mapOf(
        KeyEvent.KEYCODE_DPAD_CENTER to "ok", KeyEvent.KEYCODE_ENTER to "ok", KeyEvent.KEYCODE_NUMPAD_ENTER to "ok",
        KeyEvent.KEYCODE_BUTTON_A to "ok",
        KeyEvent.KEYCODE_DPAD_UP to "up", KeyEvent.KEYCODE_DPAD_DOWN to "down",
        KeyEvent.KEYCODE_DPAD_LEFT to "left", KeyEvent.KEYCODE_DPAD_RIGHT to "right",
        KeyEvent.KEYCODE_BACK to "back", KeyEvent.KEYCODE_ESCAPE to "back", KeyEvent.KEYCODE_BUTTON_B to "back",
        KeyEvent.KEYCODE_CHANNEL_UP to "chup", KeyEvent.KEYCODE_PAGE_UP to "chup", KeyEvent.KEYCODE_MEDIA_NEXT to "chup",
        KeyEvent.KEYCODE_CHANNEL_DOWN to "chdown", KeyEvent.KEYCODE_PAGE_DOWN to "chdown", KeyEvent.KEYCODE_MEDIA_PREVIOUS to "chdown",
        KeyEvent.KEYCODE_INFO to "info", KeyEvent.KEYCODE_GUIDE to "guide", KeyEvent.KEYCODE_SEARCH to "search",
        KeyEvent.KEYCODE_PROG_RED to "red", KeyEvent.KEYCODE_PROG_GREEN to "green",
        KeyEvent.KEYCODE_PROG_YELLOW to "yellow", KeyEvent.KEYCODE_PROG_BLUE to "blue",
        KeyEvent.KEYCODE_F1 to "red", KeyEvent.KEYCODE_F2 to "green", KeyEvent.KEYCODE_F3 to "yellow", KeyEvent.KEYCODE_F4 to "blue",
        KeyEvent.KEYCODE_BOOKMARK to "yellow",
        KeyEvent.KEYCODE_MENU to "green",             // playlists and settings; many remotes have no colour keys
        KeyEvent.KEYCODE_MEDIA_PLAY to "play", KeyEvent.KEYCODE_MEDIA_PAUSE to "pause",
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to "playpause", KeyEvent.KEYCODE_HEADSETHOOK to "playpause",
        KeyEvent.KEYCODE_MEDIA_STOP to "stop",
    )

    fun name(code: Int): String? = when (code) {
        in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> "digit:" + (code - KeyEvent.KEYCODE_0)
        in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> "digit:" + (code - KeyEvent.KEYCODE_NUMPAD_0)
        else -> names[code]
    }
}
