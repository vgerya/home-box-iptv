package app.homebox.iptv.bridge

import org.json.JSONObject
import java.io.InputStream

/** Sends an event to the page (HB.native). May be called from any thread; events keep their order. */
fun interface Events {
    fun emit(event: String, data: JSONObject)
}

/**
 * Downloads, the programme guide and the page for the phone. Implemented in net/, epg/ and link/ (see link/LinkFactory.kt),
 * used by the WebView host. The methods must return at once and may be called from any thread.
 *
 * Events for the page:
 *  - "net"  {reqId, ok:true, token} | {reqId, ok:false, code}     answer to [fetchText]; codes as in the TV service
 *  - "epg"  {reqId, ok:true, token} | {reqId, ok:false, code}     answer to [fetchEpg]; the token may be sent as soon as
 *           the first NDJSON line exists, [open] then streams the rest
 *  - "link" {url, key, ip, port}      the page for the phone is up or its address changed; {} when it could not start
 *  - "link" {cmd:{id, at, type:'phone'|'add'|'remove'|'rename', name?, playlistId?, source?, epgUrl?, token?, again?}}
 *           the same fields as the commands of the TV service; `token` is the text of a sent file. A command is kept
 *           and sent again (again:true) after [startLink] until [ackCommand] was called for its id.
 */
interface LinkApi {
    /** Downloads a playlist (redirects, gzip, login in the address, limits). [options] {userAgent?, referrer?} */
    fun fetchText(reqId: String, url: String, options: JSONObject)

    /** A list that the page sends in pieces: one JSON object {id, name, tvgId?, alt?} per line. */
    fun postOpen(): String
    fun postAppend(token: String, chunk: String)

    /** Downloads the guide for the channels in [channels] (a token of [postOpen], released afterwards). */
    fun fetchEpg(reqId: String, url: String, channels: String)

    fun cancel(reqId: String)

    /** Makes a token for a file that was shared with the app or picked. [source] is called later, off the main thread. */
    fun adopt(source: () -> InputStream): String

    /** The contents behind /dl/<token>; works once. null = unknown token. Called on a WebView thread. */
    fun open(token: String): Download?

    /** Frees a token that nobody will read. */
    fun drop(token: String)

    /** TV mode: starts the server for the phone, or repeats the "link" event and the unconfirmed commands. */
    fun startLink()
    fun report(state: JSONObject)
    fun ackCommand(id: Long)

    /** The page starts anew: cancel requests, forget its tokens and lists. The server for the phone stays. */
    fun resetPage()

    /** The app has gone to the background or has come back. */
    fun setVisible(visible: Boolean)

    fun close()
}

class Download(val stream: InputStream, val mime: String = "application/octet-stream")

