package app.homebox.iptv.host

import java.io.FilterInputStream
import java.io.InputStream

/** Ends after [left] bytes. The page sees one byte more than it allows and knows that the file is too big. */
class CappedStream(source: InputStream, private var left: Long) : FilterInputStream(source) {
    override fun read(): Int = if (left <= 0) -1 else super.read().also { if (it >= 0) left-- }
    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (len == 0) return 0
        if (left <= 0) return -1
        return super.read(b, off, minOf(len.toLong(), left).toInt()).also { if (it > 0) left -= it }
    }
    override fun markSupported() = false
}
