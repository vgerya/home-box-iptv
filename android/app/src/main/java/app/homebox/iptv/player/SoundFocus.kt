package app.homebox.iptv.player

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Audio focus. ExoPlayer can do this itself, but it lets go whenever a stream is closed, that is at every zap and every
 * reconnect; Android 15 may then refuse it to an app that is only a small window.
 */
class SoundFocus(context: Context, private val session: () -> PlayerSession, private val quiet: (Boolean) -> Unit) : Sound {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var held = false

    private val listener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> { held = true; quiet(false); session().soundBack() }
            AudioManager.AUDIOFOCUS_LOSS -> { held = false; session().soundLost(forNow = false); drop() }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> { held = false; session().soundLost(forNow = true) }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> quiet(true)        // Android 8+ does it itself and does not call
        }
    }
    private val request by lazy {
        if (Build.VERSION.SDK_INT < 26) null else AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
            .setOnAudioFocusChangeListener(listener, Handler(Looper.getMainLooper())).build()
    }

    override fun take(): Boolean {
        if (held) return true
        val r = if (Build.VERSION.SDK_INT >= 26) audio.requestAudioFocus(request!!)
        else @Suppress("DEPRECATION") audio.requestAudioFocus(listener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        held = r == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (held) quiet(false)
        return held
    }

    override fun give() { if (held) { held = false; drop() } }

    private fun drop() {
        if (Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest(request!!)
        else @Suppress("DEPRECATION") audio.abandonAudioFocus(listener)
    }
}
