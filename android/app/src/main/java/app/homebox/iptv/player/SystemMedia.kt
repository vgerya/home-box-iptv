package app.homebox.iptv.player

import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState

/** Buttons of headsets, of the small window and of the system's media card. The platform class is enough: no service, no extra library. */
class SystemMedia(context: Context, private val session: PlayerSession, private val zap: (Int) -> Unit) {
    private val media = MediaSession(context, "HomeBox").apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() = session.resume()
            override fun onPause() = session.pause()
            override fun onStop() = session.pause()
            override fun onSkipToNext() = zap(1)
            override fun onSkipToPrevious() = zap(-1)
        })
    }
    private var title = ""
    private var subtitle = ""

    fun meta(title: String, subtitle: String) {
        if (this.title == title && this.subtitle == subtitle) return
        this.title = title; this.subtitle = subtitle
        media.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, -1).build())
    }

    fun update() {
        val s = when {
            session.channel == null || session.state == "idle" -> PlaybackState.STATE_STOPPED
            session.paused -> PlaybackState.STATE_PAUSED
            session.state == "playing" -> PlaybackState.STATE_PLAYING
            session.state == "error" -> PlaybackState.STATE_ERROR
            else -> PlaybackState.STATE_BUFFERING
        }
        media.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(s, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build())
        media.isActive = s != PlaybackState.STATE_STOPPED
    }

    fun release() = media.release()
}
