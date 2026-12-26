package app.homebox.iptv
import android.app.Activity
import android.os.Bundle
import androidx.media3.exoplayer.ExoPlayer
class MainActivity : Activity() {
    override fun onCreate(b: Bundle?) { super.onCreate(b); ExoPlayer.Builder(this).build().release() }
}
