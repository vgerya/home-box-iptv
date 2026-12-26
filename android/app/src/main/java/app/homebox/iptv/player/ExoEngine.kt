package app.homebox.iptv.player

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.rtsp.RtspMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

@OptIn(UnstableApi::class)
class ExoEngine(private val context: Context, private val box: VideoBox) : Engine {
    private val main = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null
    private var listener: Player.Listener? = null
    private var aspect = "fit"
    private var volume = 1f

    /** Read by the page from another thread. */
    @Volatile var tracksJson = "[]"; private set

    private fun player(): ExoPlayer = player ?: ExoPlayer.Builder(context)
        .setRenderersFactory(DefaultRenderersFactory(context).setEnableDecoderFallback(true))
        .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(15_000, 40_000, 1_000, 3_000)
            .setTargetBufferBytes(bufferBytes(Runtime.getRuntime().maxMemory())).build())
        .build().also {
            it.setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), false)   // see SoundFocus
            it.setHandleAudioBecomingNoisy(true)
            it.setVideoSurfaceView(box.surface)
            it.trackSelectionParameters = it.trackSelectionParameters.buildUpon()
                .setPreferredAudioLanguage(Locale.getDefault().language)
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            it.volume = volume
            player = it
            applyAspect()
        }

    override fun open(channel: Channel, sink: Engine.Sink) {
        val (kind, weak) = Streams.guess(channel.url)
        if (kind == Kind.NONE) return sink.fail(if ("://" in channel.url) "FORMAT" else "BAD_URL")
        start(channel, sink, kind, weak)
    }

    private fun start(channel: Channel, sink: Engine.Sink, kind: Kind, mayRetry: Boolean) {
        val p = player()
        detach()
        tracksJson = "[]"
        box.cover(true)
        box.setRatio(0f)
        val l = object : Player.Listener {
            private var shown = false
            private var behind = 0
            private var told = false

            override fun onPlaybackStateChanged(state: Int) {
                when (state) {
                    Player.STATE_BUFFERING -> if (shown) sink.buffering()
                    Player.STATE_READY -> { shown = true; sink.playing() }
                    Player.STATE_ENDED ->
                        /* a file has a length and simply ends; a live stream was cut off */
                        if (p.duration != C.TIME_UNSET && !p.isCurrentMediaItemLive) sink.ended() else sink.fail("DROP")
                }
            }
            override fun onRenderedFirstFrame() = box.cover(false)
            override fun onVideoSizeChanged(s: VideoSize) {
                if (s.width == 0 || s.height == 0) return
                box.setRatio(s.width * s.pixelWidthHeightRatio / s.height)
                sink.size(s.width, s.height)
            }
            override fun onTracksChanged(t: Tracks) {
                tracksJson = describe(t).toString()
                /* MP2 and AC-3 are common in IPTV and many phones cannot decode them */
                val sound = t.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
                if (!told && sound.isNotEmpty() && sound.none { it.isSupported }) { told = true; sink.notice("NO_AUDIO") }
            }
            override fun onCues(g: CueGroup) =
                sink.subtitle(g.cues.mapNotNull { it.text?.toString() }.filter { it.isNotBlank() }.joinToString("\n"))
            override fun onPlayWhenReadyChanged(play: Boolean, reason: Int) {
                if (!play && reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) sink.pausedBySystem()   // headphones unplugged
            }
            override fun onPlayerError(e: PlaybackException) {
                if (e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW && behind++ < 3) {
                    p.seekToDefaultPosition(); p.prepare(); return
                }
                if (mayRetry && !shown && Streams.wrongKind(e.errorCode)) {
                    /* no extension, or a wrong one: a playlist where a stream was expected, or the reverse */
                    return start(channel, sink, if (kind == Kind.HLS) Kind.PROGRESSIVE else Kind.HLS, false)
                }
                var cause: Throwable? = e
                while (cause != null && cause !is HttpDataSource.InvalidResponseCodeException) cause = cause.cause
                sink.fail(Streams.code(e.errorCode, (cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode))
            }
        }
        listener = l
        p.addListener(l)
        try {
            p.setMediaSource(source(channel, kind))
            p.playWhenReady = true
            p.prepare()
        } catch (e: Exception) { return sink.fail("OPEN") }

        var last = -1L
        val tick = object : Runnable {
            override fun run() {
                if (listener !== l) return
                val pos = p.currentPosition
                /* during a phone call the picture stands still and that is all right */
                if (pos != last || p.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) sink.tick()
                last = pos
                main.postDelayed(this, 1000)
            }
        }
        main.postDelayed(tick, 1000)
    }

    private fun source(ch: Channel, kind: Kind): MediaSource {
        val (address, login) = Streams.login(ch.url)
        val item = MediaItem.fromUri(Uri.parse(if (kind == Kind.PROGRESSIVE) Streams.udp(address) else address))
        val agent = ch.userAgent ?: USER_AGENT
        if (kind == Kind.RTSP) return RtspMediaSource.Factory().setUserAgent(agent).createMediaSource(MediaItem.fromUri(ch.url))
        val http = DefaultHttpDataSource.Factory().setUserAgent(agent)
            .setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(10_000).setReadTimeoutMs(12_000)
        ch.referrer?.let { http.setDefaultRequestProperties(mapOf("Referer" to it)) }
        var data: androidx.media3.datasource.DataSource.Factory = DefaultDataSource.Factory(context, http)
        if (login != null) {
            val basic = "Basic " + Base64.encodeToString(login.toByteArray(), Base64.NO_WRAP)
            val host = item.localConfiguration?.uri?.authority
            /* the password goes to the server it was given for, not to the hosts of the segments */
            data = ResolvingDataSource.Factory(data) { spec ->
                if (spec.uri.authority == host) spec.withAdditionalHeaders(mapOf("Authorization" to basic)) else spec
            }
        }
        val ts = DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
        return when (kind) {
            Kind.HLS -> HlsMediaSource.Factory(data).setExtractorFactory(DefaultHlsExtractorFactory(ts, true)).createMediaSource(item)
            Kind.DASH -> DashMediaSource.Factory(data).createMediaSource(item)
            else -> ProgressiveMediaSource.Factory(data, DefaultExtractorsFactory().setTsExtractorFlags(ts)).createMediaSource(item)
        }
    }

    private fun detach() {
        listener?.let { player?.removeListener(it) }
        listener = null
    }

    override fun close() {
        detach()
        tracksJson = "[]"
        box.cover(true)
        player?.run { stop(); clearMediaItems() }
    }

    fun quiet(on: Boolean) { volume = if (on) 0.25f else 1f; player?.volume = volume }

    override fun pause() { player?.playWhenReady = false }
    override fun resume() {
        player?.run { if (isCurrentMediaItemLive) seekToDefaultPosition(); playWhenReady = true }
    }

    /** Gives the decoder back to the system. The next [open] makes a new player. */
    fun release() {
        detach()
        player?.release()
        player = null
    }

    fun setAspect(a: String) { aspect = a; box.setAspect(a); applyAspect() }

    private fun applyAspect() {
        player?.videoScalingMode =
            if (aspect == "zoom") C.VIDEO_SCALING_MODE_SCALE_TO_FIT_WITH_CROPPING else C.VIDEO_SCALING_MODE_SCALE_TO_FIT
    }

    /* ---------- tracks: numbered through all groups of a type ---------- */

    private fun each(t: Tracks, type: Int, block: (Tracks.Group, Int, Format) -> Unit) {
        for (g in t.groups) if (g.type == type) for (i in 0 until g.length) block(g, i, g.getTrackFormat(i))
    }

    private fun describe(t: Tracks): JSONArray {
        val out = JSONArray()
        for ((name, type) in TYPES) {
            var n = 0
            each(t, type) { g, i, f ->
                val lang = f.language?.takeIf { it != "und" } ?: ""
                out.put(JSONObject().put("type", name).put("index", n).put("lang", lang)
                    .put("label", f.label ?: lang.ifEmpty { (n + 1).toString() })
                    .put("channels", f.channelCount.coerceAtLeast(0)).put("codec", f.sampleMimeType ?: "")
                    .put("selected", g.isTrackSelected(i)).put("supported", g.isTrackSupported(i)))
                n++
            }
        }
        return out
    }

    fun setTrack(typeName: String, index: Int) {
        val p = player ?: return
        val type = TYPES[typeName] ?: return
        val b = p.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
        if (type == C.TRACK_TYPE_TEXT) b.setTrackTypeDisabled(type, index < 0)
        var n = 0
        each(p.currentTracks, type) { g, i, _ -> if (n++ == index) b.setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)) }
        p.trackSelectionParameters = b.build()
    }

    companion object {
        /** Old TV boxes give an app 96-128 MB in all. */
        fun bufferBytes(heap: Long) = minOf(64L * 1024 * 1024, heap / 4).toInt()

        const val USER_AGENT = "HomeBoxIPTV/1.0 (Android)"
        private val TYPES = linkedMapOf("AUDIO" to C.TRACK_TYPE_AUDIO, "TEXT" to C.TRACK_TYPE_TEXT)
    }
}
