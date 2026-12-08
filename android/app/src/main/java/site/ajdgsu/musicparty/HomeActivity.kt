package site.ajdgsu.musicparty

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.viewmodel.compose.viewModel
import site.ajdgsu.musicparty.ui.home.HomeViewModel
import site.ajdgsu.musicparty.ui.home.RoomsScreen
import site.ajdgsu.musicparty.ui.theme.MusicPartyTheme
import site.ajdgsu.musicparty.ui.theme.ThemePrefs
import site.ajdgsu.musicparty.ui.theme.themeOf

/** 主页：选房间。 */
class HomeActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setTheme(themeOf(this))
        val base = App.instance.roomUrl ?: run { finish(); return }

        setContent {
            MusicPartyTheme(
                theme = ThemePrefs.theme(this),
                darkOverride = ThemePrefs.dark(this)
            ) {
                val vm: HomeViewModel = viewModel(factory = HomeViewModel.factory(base, ServerStore.deviceId(this)))
                val ui by vm.ui.collectAsState()

                RoomsScreen(
                    rooms = ui.rooms,
                    loading = ui.loading,
                    error = ui.error,
                    joining = ui.joining,
                    onOpen = { room -> vm.open(room) { info -> goRoom(info) } },
                    onRefresh = vm::load,
                    onChangeServer = { pickServer.launch(android.content.Intent(this, ConnectActivity::class.java)) }
                )
            }
        }
    }

    private val pickServer = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val url = res.data?.getStringExtra(ConnectActivity.EXTRA_URL)
        if (res.resultCode == RESULT_OK && url != null) {
            App.instance.roomUrl = url
            ServerStore.setCurrent(this, url)
            recreate()
        }
    }

    private fun goRoom(info: site.ajdgsu.musicparty.data.RoomInfo) {
        startActivity(
            android.content.Intent(this, RoomActivity::class.java)
                .putExtra(RoomActivity.EXTRA_ROOM_ID, info.id)
                .putExtra(RoomActivity.EXTRA_ROOM_NAME, info.name)
        )
    }
}
