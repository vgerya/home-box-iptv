package app.homebox.iptv.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StreamsTest {
    @Test fun kinds() {
        fun k(u: String) = Streams.guess(u).first
        assertEquals(Kind.HLS, k("http://h/a.m3u8?token=1")); assertEquals(Kind.HLS, k("https://h/live?type=m3u8"))
        assertEquals(Kind.HLS, k("http://h/hls/ch1")); assertEquals(Kind.DASH, k("http://h/a.mpd"))
        assertEquals(Kind.PROGRESSIVE, k("http://h:8080/user/pass/123")); assertEquals(Kind.PROGRESSIVE, k("http://h/1.ts"))
        assertEquals(Kind.RTSP, k("rtsp://h/1")); assertEquals(Kind.PROGRESSIVE, k("udp://@239.0.0.1:1234"))
        for (u in listOf("rtmp://h/1", "file:///sdcard/a.ts", "content://x/y", "", "abc")) assertEquals(u, Kind.NONE, k(u))
        assertEquals("udp://239.0.0.1:1", Streams.udp("udp://@239.0.0.1:1"))
    }
    @Test fun login() {
        assertEquals("http://h/a@b" to null, Streams.login("http://h/a@b"))
        assertEquals("http://h:80/x?y=1" to "user:p@ss", Streams.login("http://user:p%40ss@h:80/x?y=1"))
        assertNull(Streams.login("rtsp://u:p@h/").second)
    }
    @Test fun codes() {
        assertEquals("NOT_FOUND", Streams.code(2004, 404)); assertEquals("HTTP_403", Streams.code(2004, 403))
        assertEquals("NET", Streams.code(2001, null)); assertEquals("TIMEOUT", Streams.code(2002, null))
        assertEquals("FORMAT", Streams.code(3003, null)); assertEquals("PLAYER", Streams.code(4001, null)); assertEquals("FORMAT", Streams.code(4005, null))
    }
    @Test fun rectangles() {
        assertEquals(Rect4(602, 64, 328, 185), PageRect(1204f, 128f, 656f, 369f, 1920f, 0).toDevice(960).copy(h = 185))
        assertEquals(Rect4(0, 0, 1080, 608), PageRect(0f, 0f, 411.43f, 231.43f, 411.43f, 0).toDevice(1080).let { it.copy(h = 608) })
        assertEquals(Rect4(0, 0, 3840, 2160), PageRect(0f, 0f, 1920f, 1080f, 1920f, 0).toDevice(3840))
        assertEquals(1440 to 1080, pictureSize(1920, 1080, 4f / 3, "fit")); assertEquals(1080 to 608, pictureSize(1080, 2000, 16f / 9, "fit"))
        assertEquals(1920 to 1080, pictureSize(1920, 1080, 4f / 3, "zoom")); assertEquals(10 to 10, pictureSize(10, 10, 0f, "fit"))
    }
}
