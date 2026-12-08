package site.ajdgsu.musicparty.ui.room

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import site.ajdgsu.musicparty.data.Api
import site.ajdgsu.musicparty.data.RoomInfo
import site.ajdgsu.musicparty.data.RoomRepo
import site.ajdgsu.musicparty.data.Track

/**
 * 房间页面的状态与动作。
 *
 * 搜索、点歌、删除都走这里，界面只读 uiState、只调方法。
 */
class RoomViewModel(
    base: String,
    room: RoomInfo,
    userName: String,
    token: String,
    private val repo: RoomRepo = RoomRepo(base, room, userName, token, "")
) : ViewModel() {

    data class Ui(
        val query: String = "",
        val platform: String = "netease",
        val searching: Boolean = false,
        val results: List<Track> = emptyList(),
        val error: String? = null,
        val added: Set<String> = emptySet()
    )

    private val _ui = MutableStateFlow(Ui())
    val ui: StateFlow<Ui> = _ui.asStateFlow()

    val player = repo.state.stateIn(
        viewModelScope, SharingStarted.WhileSubscribed(5_000), repo.state.value
    )
    val connected = repo.connected.stateIn(
        viewModelScope, SharingStarted.WhileSubscribed(5_000), false
    )

    init {
        repo.open()
    }

    fun onQuery(value: String) {
        _ui.value = _ui.value.copy(query = value, error = null)
    }

    fun onPlatform(value: String) {
        _ui.value = _ui.value.copy(platform = value, results = emptyList())
    }

    fun search() {
        val q = _ui.value.query.trim()
        if (q.isEmpty()) return
        _ui.value = _ui.value.copy(searching = true, error = null, added = emptySet())
        viewModelScope.launch {
            runCatching { repo.api.search(_ui.value.platform, q) }
                .onSuccess { list -> _ui.value = _ui.value.copy(searching = false, results = list) }
                .onFailure { _ui.value = _ui.value.copy(searching = false, error = "搜索失败，检查网络或换源") }
        }
    }

    /** 粘贴链接点歌：交给网页的解析逻辑，成功后刷新队列。 */
    fun enqueueLink(url: String) {
        repo.openLink(url)
        viewModelScope.launch {
            kotlinx.coroutines.delay(1200)
            repo.resync()
        }
    }

    fun enqueue(track: Track) {
        repo.enqueue(track)
        _ui.value = _ui.value.copy(added = _ui.value.added + track.id)
    }

    fun next() = repo.next()
    fun togglePause() = repo.togglePause()
    fun seek(ms: Long) = repo.seek(ms)
    fun remove(queueId: String) = repo.remove(queueId)

    fun retryConnection() = repo.resync()

    fun clearError() {
        _ui.value = _ui.value.copy(error = null)
    }

    companion object {
        fun factory(base: String, room: RoomInfo, name: String, token: String) =
            object : androidx.lifecycle.ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T =
                    RoomViewModel(base, room, name, token) as T
            }
    }

    override fun onCleared() {
        repo.close()
    }
}
