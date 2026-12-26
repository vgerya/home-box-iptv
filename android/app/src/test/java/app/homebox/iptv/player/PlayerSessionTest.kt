package app.homebox.iptv.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayerSessionTest {
    private class Clock : Scheduler {
        var t = 1_000_000L
        private val jobs = ArrayList<Triple<Long, Int, () -> Unit>>()
        private var n = 0
        override fun now() = t
        override fun after(ms: Long, block: () -> Unit): () -> Unit {
            val j = Triple(t + ms, n++, block); jobs.add(j); return { jobs.remove(j) }
        }
        fun tick(ms: Long) {
            val end = t + ms
            while (true) {
                val j = jobs.filter { it.first <= end }.minWithOrNull(compareBy({ it.first }, { it.second })) ?: break
                jobs.remove(j); t = j.first; j.third()
            }
            t = end
        }
    }
    private class Fake : Engine {
        val log = ArrayList<String>()
        val sinks = ArrayList<Engine.Sink>()
        val sink get() = sinks.last()
        override fun open(channel: Channel, sink: Engine.Sink) { log += "open " + channel.id; sinks += sink }
        override fun close() { log += "close" }
        override fun pause() { log += "pause" }
        override fun resume() { log += "resume" }
        fun opens() = log.filter { it.startsWith("open") }
    }
    private val clock = Clock()
    private val engine = Fake()
    private val out = ArrayList<String>()
    private object Focus : Sound {
        var allow = true; var held = false; var asked = 0
        override fun take(): Boolean { if (!held) { asked++; held = allow }; return held }
        override fun give() { held = false }
    }
    private val sound = Focus.apply { allow = true; held = false; asked = 0 }
    private val s = PlayerSession(engine, clock, sound) { e ->
        out += "${e.gen}:${e.state}" + (e.code?.let { "/$it" } ?: "") + (if (e.attempt > 0) "#${e.attempt}" else "") + (e.paused?.let { "=$it" } ?: "")
    }
    private fun ch(gen: Long) = Channel(gen, "c$gen", "n", "http://h/$gen")
    private fun start(gen: Long) { s.play(ch(gen)); clock.tick(300); engine.sink.playing() }

    @Test fun heldChannelKeyOpensOnlyTheLast() {
        s.play(ch(0)); clock.tick(1)
        for (i in 1L..20) { s.play(ch(i)); clock.tick(100) }
        clock.tick(300)
        assertEquals(listOf("open c0", "open c20"), engine.opens())
    }
    @Test fun staleCallbacksAreIgnored() {
        s.play(ch(1)); clock.tick(300); val old = engine.sink
        s.play(ch(2)); old.playing(); old.fail("NET"); clock.tick(300); old.ended(); old.fail("NET")
        engine.sink.playing()
        assertEquals(listOf("2:playing"), out)
        s.stop(); engine.sink.playing(); assertEquals("idle", s.state); assertEquals("close", engine.log.last())
    }
    @Test fun reconnectThenError() {
        start(1); clock.tick(5000); out.clear()
        engine.sink.fail("DROP")
        for (d in listOf(1000L, 2000, 4000, 8000)) {
            val n = engine.sinks.size
            clock.tick(d - 1); assertEquals(n, engine.sinks.size)
            clock.tick(1); assertEquals(n + 1, engine.sinks.size)
            engine.sink.fail("NET")
        }
        assertEquals(listOf("1:loading/DROP#1", "1:loading/NET#2", "1:loading/NET#3", "1:loading/NET#4", "1:error/NET#4"), out)
        clock.tick(100_000); assertEquals("error", s.state)
        s.networkBack(); assertEquals("loading", s.state)
    }
    @Test fun stablePlaybackResetsTheCount() {
        start(1); engine.sink.fail("DROP"); clock.tick(1000); engine.sink.playing()
        repeat(12) { clock.tick(1000); engine.sink.tick() }
        out.clear(); engine.sink.fail("DROP")
        assertEquals(listOf("1:loading/DROP#1"), out)
    }
    @Test fun frozenStreamIsNoticedAndDoesNotLoopForEver() {
        start(1); out.clear()
        repeat(5) { clock.tick(20_000); clock.tick(8000); engine.sink.playing() }
        assertTrue(out.toString(), out.contains("1:error/STALL#4"))
    }
    @Test fun openTimeout() { s.play(ch(1)); clock.tick(20_001); assertEquals("1:loading/TIMEOUT#1", out.last()) }
    @Test fun fatalIsFinal() { s.play(ch(1)); clock.tick(1); engine.sink.fail("FORMAT"); assertEquals("1:error/FORMAT", out.last()) }
    @Test fun pauseIsNotAStall() {
        start(1); s.pause(); clock.tick(25_000); assertEquals("playing", s.state)
        s.resume(); assertEquals("resume", engine.log.last())
        assertEquals(listOf("1:playing", "1:pause=true", "1:pause=false"), out)
    }
    @Test fun refusedSoundIsAPauseNotAnError() {
        sound.allow = false
        s.play(ch(1)); clock.tick(60_000)
        assertEquals(listOf("1:pause=true"), out); assertTrue(s.paused); assertEquals(0, engine.sinks.size)
        s.resume(); assertEquals("1:pause=true", out.last()); assertTrue(s.paused)
        sound.allow = true
        s.resume(); engine.sink.playing(); assertEquals("1:playing", out.last())
    }
    @Test fun callWhileOpening() {
        s.play(ch(1)); clock.tick(300); sound.held = false; s.soundLost(true)
        engine.sink.playing(); clock.tick(25_000)
        assertEquals(listOf("1:pause=true"), out); assertEquals("pause", engine.log.last())
        s.soundBack(); assertEquals("resume", engine.log.last()); assertEquals(listOf("1:pause=true", "1:pause=false", "1:playing"), out)
    }
    @Test fun streamLostWhilePausedWaitsForPlay() {
        start(1); s.soundLost(false); engine.sink.fail("NET"); clock.tick(60_000); assertEquals(1, engine.sinks.size)
        s.soundBack(); assertTrue(s.paused); s.resume(); assertEquals(2, engine.sinks.size)
    }
    @Test fun soundIsHeldOverZapsAndReconnects() {
        start(1); s.play(ch(2)); clock.tick(300); engine.sink.fail("NET"); clock.tick(1000); engine.sink.playing()
        assertEquals(1, sound.asked); assertTrue(sound.held)
        s.pause(); assertFalse(sound.held); s.resume(); assertTrue(sound.held); s.stop(); assertFalse(sound.held)
    }
    @Test fun callThatCoversTheApp() { start(1); s.soundLost(true); s.suspend(); assertFalse(s.paused); s.wake(); assertEquals(2, engine.sinks.size) }
    @Test fun pauseWhileReconnecting() { start(1); engine.sink.fail("NET"); s.pause(); clock.tick(60_000); assertEquals(1, engine.sinks.size); s.resume(); assertEquals(2, engine.sinks.size) }
    @Test fun longPauseOpensAgain() { start(1); engine.sink.pausedBySystem(); assertTrue(s.paused); clock.tick(60_000); s.resume(); assertEquals(2, engine.sinks.size) }
    @Test fun hideAndShow() {
        start(1); s.suspend(); assertEquals("close", engine.log.last())
        clock.tick(60_000); assertEquals(1, engine.sinks.size)
        s.wake(); assertEquals(2, engine.sinks.size); engine.sink.playing()
        s.pause(); s.suspend(); s.wake(); assertEquals(2, engine.sinks.size); s.resume(); assertEquals(3, engine.sinks.size)
        s.suspend(); s.play(ch(2)); clock.tick(1000); assertEquals(3, engine.sinks.size); s.wake(); assertEquals("open c2", engine.log.last())
        s.stop(); s.suspend(); s.wake(); assertEquals(4, engine.sinks.size)
        assertFalse(s.paused)
    }
    @Test fun hiddenWhileReconnecting() { start(1); engine.sink.fail("NET"); s.suspend(); clock.tick(60_000); assertEquals(1, engine.sinks.size); s.wake(); assertEquals(2, engine.sinks.size) }
    @Test fun networkBackDoesNotWait() { start(1); engine.sink.fail("NET"); s.networkBack(); assertEquals(2, engine.sinks.size); clock.tick(5000); assertEquals(2, engine.sinks.size) }
}
