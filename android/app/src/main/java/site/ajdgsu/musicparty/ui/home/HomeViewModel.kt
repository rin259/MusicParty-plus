package site.ajdgsu.musicparty.ui.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import site.ajdgsu.musicparty.data.Api
import site.ajdgsu.musicparty.data.RoomInfo

/** 房间列表。只读公开房，加入时按需过密码。 */
class HomeViewModel(private val api: Api) : ViewModel() {

    data class Ui(
        val rooms: List<RoomInfo> = emptyList(),
        val loading: Boolean = false,
        val error: String? = null,
        val joining: String? = null
    )

    private val _ui = MutableStateFlow(Ui())
    val ui: StateFlow<Ui> = _ui.asStateFlow()

    init { load() }

    fun load() {
        if (_ui.value.loading) return
        _ui.value = _ui.value.copy(loading = true, error = null)
        viewModelScope.launch {
            runCatching { api.rooms() }
                .onSuccess { _ui.value = _ui.value.copy(loading = false, rooms = it) }
                .onFailure { _ui.value = _ui.value.copy(loading = false, error = "列表加载失败") }
        }
    }

    /** 加入前过密码：没密码直接进，有密码交给界面弹输入。 */
    fun open(room: RoomInfo, onReady: (RoomInfo) -> Unit) {
        _ui.value = _ui.value.copy(joining = room.id)
        viewModelScope.launch {
            runCatching { api.openRoom(room) }
                .onSuccess { info ->
                    _ui.value = _ui.value.copy(joining = null)
                    onReady(info ?: room)
                }
                .onFailure { _ui.value = _ui.value.copy(joining = null, error = "进不去这个房间") }
        }
    }

    companion object {
        fun factory(base: String, deviceId: String) = object : androidx.lifecycle.ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T =
                HomeViewModel(Api(base, deviceId)) as T
        }
    }
}
