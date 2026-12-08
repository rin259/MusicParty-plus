package site.ajdgsu.musicparty.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import ua.naiksoftware.stomp.Stomp
import ua.naiksoftware.stomp.StompClient
import ua.naiksoftware.stomp.dto.StompHeader
import java.util.UUID

/**
 * 房间实时连接。
 *
 * 一条 STOMP 连接干三件事：收播放器状态、收队列、发指令。
 * 断线自动重连；重连后由服务端重推，界面靠 StateFlow 自愈。
 */
class RoomClient(
    private val base: String,
    private val roomId: String,
    private val userName: String,
    private val userToken: String,
    private val roomPassword: String
) {

    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    private val _state = MutableStateFlow(PlayerState())
    val state: StateFlow<PlayerState> = _state.asStateFlow()

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected.asStateFlow()

    private var stateSub: io.reactivex.disposables.Disposable? = null
    private var queueSub: io.reactivex.disposables.Disposable? = null

    private val client: StompClient = Stomp.over(
        Stomp.ConnectionProvider.OKHTTP,
        base.replaceFirst("http", "ws").trimEnd('/') + "/ws"
    )

    fun connect() {
        client.lifecycle().subscribe {
            if (it.type == ua.naiksoftware.stomp.dto.LifecycleEvent.Type.OPENED ||
                it.type == ua.naiksoftware.stomp.dto.LifecycleEvent.Type.OPENED
            ) {
                _connected.value = true
            } else if (it.type == ua.naiksoftware.stomp.dto.LifecycleEvent.Type.CLOSED ||
                it.type == ua.naiksoftware.stomp.dto.LifecycleEvent.Type.ERROR
            ) {
                _connected.value = false
            }
        }

        client.connect(
            listOf(
                StompHeader("user-name", userName),
                StompHeader("user-token", userToken),
                StompHeader("device-id", userToken),
                StompHeader("room-id", roomId),
                StompHeader("room-password", roomPassword)
            )
        )

        stateSub = client.topic("/topic/r/$roomId/player/state")
            .subscribe({ msg -> decodeState(msg.payload) }, {})
        queueSub = client.topic("/topic/r/$roomId/player/queue")
            .subscribe({ msg -> decodeQueue(msg.payload) }, {})
    }

    private fun decodeState(payload: String?) {
        val raw = payload ?: return
        runCatching { json.decodeFromString<PlayerState>(raw) }
            .onSuccess { _state.value = it }
    }

    private fun decodeQueue(payload: String?) {
        val raw = payload ?: return
        runCatching { json.decodeFromString<List<QueueItem>>(raw) }
            .onSuccess { list -> _state.value = _state.value.copy(queue = list) }
    }

    // ---- 指令 ----

    fun enqueue(platform: String, musicId: String) {
        val body = buildJsonObject {
            put("platform", platform)
            put("musicId", musicId)
            put("requestId", UUID.randomUUID().toString())
        }.toString()
        client.send("/app/enqueue", body)
    }

    fun next() = client.send("/app/control/next", "{}")
    fun togglePause() = client.send("/app/control/toggle-pause", "{}")
    fun seek(ms: Long) = client.send("/app/control/seek", ms.toString())
    fun remove(queueId: String) =
        client.send("/app/queue/remove", buildJsonObject { put("queueId", queueId) }.toString())
    fun resync() = client.send("/app/player/resync", "{}")

    fun close() {
        runCatching { stateSub?.dispose() }
        runCatching { queueSub?.dispose() }
        runCatching { client.disconnect() }
    }
}
