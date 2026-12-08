package site.ajdgsu.musicparty.data

import kotlinx.coroutines.flow.StateFlow

/** 一个房间的会话：REST + 实时连接。界面只跟它打交道。 */
class RoomRepo(
    val base: String,
    val room: RoomInfo,
    userName: String,
    token: String,
    password: String
) {
    val api = Api(base)
    private val client = RoomClient(base, room.id, userName, token, password)

    val state: StateFlow<PlayerState> get() = client.state
    val connected: StateFlow<Boolean> get() = client.connected

    fun open() = client.connect()
    fun close() = client.close()

    fun enqueue(track: Track) = client.enqueue(track.platform, track.id)
    fun next() = client.next()
    fun togglePause() = client.togglePause()
    fun seek(ms: Long) = client.seek(ms)
    fun remove(queueId: String) = client.remove(queueId)
    fun resync() = client.resync()

    /** 链接点歌：网页里注册的入口负责解析与入队。 */
    fun openLink(url: String) {
        web?.evaluateJavascript(
            "window.MusicPartyAddLink && window.MusicPartyAddLink(${"\"${url.replace("\"", "\\\"")}\""})",
            null
        )
    }

    var web: android.webkit.WebView? = null
}
