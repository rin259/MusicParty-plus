package site.ajdgsu.musicparty

import androidx.compose.runtime.Composable
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import org.junit.Rule
import org.junit.Test
import site.ajdgsu.musicparty.ui.MainScreen
import site.ajdgsu.musicparty.ui.SplashState
import site.ajdgsu.musicparty.ui.connect.ConnectScreen
import site.ajdgsu.musicparty.ui.theme.MusicPartyTheme

/** 界面目检。全部走 Compose，不依赖 XML。 */
class ScreensTest {

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = DeviceConfig.PIXEL_6,
        showSystemUi = true
    )

    private fun shot(composable: @Composable () -> Unit) {
        paparazzi.snapshot {
            MusicPartyTheme(theme = site.ajdgsu.musicparty.ui.theme.AppTheme.EMBER) { composable() }
        }
    }

    private fun connect(recent: List<String> = emptyList()) = @Composable {
        ConnectScreen(
            recent = recent,
            initialText = "",
            onConnect = { _, _ -> },
            onForget = {},
            onClearRecent = {},
            onStartScan = { _, _ -> },
            onTheme = {}
        )
    }

    @Test
    fun connect_empty() = shot(connect())

    @Test
    fun rooms() = shot {
        site.ajdgsu.musicparty.ui.home.RoomsScreen(
            rooms = listOf(
                site.ajdgsu.musicparty.data.RoomInfo("main", "主房间", mainRoom = true),
                site.ajdgsu.musicparty.data.RoomInfo("a", "whenFM", onlineCount = 2),
                site.ajdgsu.musicparty.data.RoomInfo("b", "琉璃的星间列车", listed = false)
            ),
            loading = false,
            error = null,
            joining = null,
            onOpen = {},
            onRefresh = {},
            onChangeServer = {}
        )
    }

    @Test
    fun room_playing() = shot {
        val track = site.ajdgsu.musicparty.data.Track(
            id = "1", platform = "netease", name = "As Time Slips Slowly",
            artists = listOf("Asterism"), duration = 175_000
        )
        site.ajdgsu.musicparty.ui.room.RoomScreen(
            roomName = "whenFM",
            state = site.ajdgsu.musicparty.data.PlayerState(
                nowPlaying = site.ajdgsu.musicparty.data.NowPlaying(track, "Asterism"),
                queue = listOf(
                    site.ajdgsu.musicparty.data.QueueItem("q1", "PENDING", track, "Asterism"),
                    site.ajdgsu.musicparty.data.QueueItem(
                        "q2", "FAILED",
                        site.ajdgsu.musicparty.data.Track("2", "netease", "Watercolor", listOf("x")),
                        "y"
                    )
                )
            ),
            connected = true,
            onSearch = {}, onNext = {}, onToggle = {}, onRemove = {}, onSeek = {}, onReconnect = {}
        )
    }

    @Test
    fun search_results() = shot {
        site.ajdgsu.musicparty.ui.room.SearchScreen(
            query = "time",
            platform = "netease",
            searching = false,
            results = listOf(
                site.ajdgsu.musicparty.data.Track("1", "netease", "As Time Slips Slowly", listOf("Asterism")),
                site.ajdgsu.musicparty.data.Track("2", "netease", "Time Machine", listOf("Bt"))
            ),
            added = setOf("1"),
            error = null,
            onQuery = {}, onPlatform = {}, onSearch = {}, onPick = {}, onOpenLink = {}, onBack = {}
        )
    }

    @Test
    fun connect_dark() = paparazzi.snapshot {
        MusicPartyTheme(theme = site.ajdgsu.musicparty.ui.theme.AppTheme.OCEAN, darkOverride = true) {
            connect()()
        }
    }

    @Test
    fun connect_ember() = paparazzi.snapshot {
        MusicPartyTheme(theme = site.ajdgsu.musicparty.ui.theme.AppTheme.EMBER, darkOverride = false) {
            connect()()
        }
    }

    @Test
    fun connect_with_recent() = shot(
        connect(
            listOf(
                "https://ajdgsu.site:50820",
                "http://192.168.31.24:18720"
            )
        )
    )

    @Test
    fun splash_loading() = shot {
        MainScreen(
            splash = SplashState.Loading("ajdgsu.site:50820"),
            webVisible = false,
            errorDetail = null,
            onWebViewReady = {},
            onRetry = {},
            onChangeServer = {}
        )
    }

    @Test
    fun splash_failed() = shot {
        MainScreen(
            splash = SplashState.Failed("ajdgsu.site:50820"),
            webVisible = false,
            errorDetail = null,
            onWebViewReady = {},
            onRetry = {},
            onChangeServer = {}
        )
    }

    @Test
    fun error_pane() = shot {
        MainScreen(
            splash = SplashState.Booting,
            webVisible = false,
            errorDetail = "ajdgsu.site:50820",
            onWebViewReady = {},
            onRetry = {},
            onChangeServer = {}
        )
    }
}
