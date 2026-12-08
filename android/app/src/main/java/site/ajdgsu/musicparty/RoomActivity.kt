package site.ajdgsu.musicparty

import android.annotation.SuppressLint
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.viewmodel.compose.viewModel
import site.ajdgsu.musicparty.data.RoomInfo
import site.ajdgsu.musicparty.ui.room.RoomScreen
import site.ajdgsu.musicparty.ui.room.RoomViewModel
import site.ajdgsu.musicparty.ui.room.SearchScreen
import site.ajdgsu.musicparty.ui.theme.MusicPartyTheme
import site.ajdgsu.musicparty.ui.theme.ThemePrefs
import site.ajdgsu.musicparty.ui.theme.themeOf

/**
 * 房间页。
 *
 * 音频仍在网页里放，WebView 铺满底层但被隐到底下（1dp 透明），原生界面盖上去。
 * 这样既有原生 UI，又不用重写整套播放器；锁屏控制靠网页的 mediaSession 与原生桥。
 */
class RoomActivity : AppCompatActivity() {

    private lateinit var webLayer: FrameLayout
    private var web: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setTheme(themeOf(this))

        val base = App.instance.roomUrl ?: run { finish(); return }
        val roomId = intent.getStringExtra(EXTRA_ROOM_ID) ?: run { finish(); return }
        val roomName = intent.getStringExtra(EXTRA_ROOM_NAME).orEmpty()
        val password = ServerStore.roomPassword(this, roomId).orEmpty()

        // 底层播放器
        webLayer = FrameLayout(this)
        setContentView(webLayer)
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(v: android.webkit.WebView, url: String) {
                    // 原生与网页共用同一份身份，否则房间里会出现两个人
                    v.evaluateJavascript(
                        "localStorage.setItem('mp_user_token','${ServerStore.deviceId(this@RoomActivity)}');" +
                            "localStorage.setItem('mp_username','${ServerStore.userName(this@RoomActivity)}');" +
                            "localStorage.setItem('mp_room_password','${ServerStore.roomPassword(this@RoomActivity, roomId).orEmpty()}');",
                        null
                    )
                }
            }
            addJavascriptInterface(Bridge(), "AndroidBridge")
            setBackgroundColor(0x00000000)
        }
        webLayer.addView(
            web,
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        web?.let { MusicBridge.attach(it) }
        web?.loadUrl("$base/?room=$roomId")

        setContent {
            MusicPartyTheme(
                theme = ThemePrefs.theme(this),
                darkOverride = ThemePrefs.dark(this)
            ) {
                val vm: RoomViewModel = viewModel(
                    factory = RoomViewModel.factory(base, RoomInfo(roomId, roomName), ServerStore.userName(this), ServerStore.deviceId(this))
                )
                val state by vm.player.collectAsState()
                val connected by vm.connected.collectAsState()
                val ui by vm.ui.collectAsState()
                var searching by remember { mutableStateOf(false) }

                if (searching) {
                    SearchScreen(
                        query = ui.query,
                        platform = ui.platform,
                        searching = ui.searching,
                        results = ui.results,
                        added = ui.added,
                        error = ui.error,
                        onQuery = vm::onQuery,
                        onPlatform = vm::onPlatform,
                        onSearch = vm::search,
                        onPick = vm::enqueue,
                        onOpenLink = { vm.enqueueLink(it) },
                        onBack = { searching = false }
                    )
                } else {
                    RoomScreen(
                        roomName = roomName,
                        state = state,
                        connected = connected,
                        onSearch = { searching = true },
                        onNext = vm::next,
                        onToggle = vm::togglePause,
                        onRemove = vm::remove,
                        onSeek = vm::seek,
                        onReconnect = vm::retryConnection
                    )
                }
            }
        }
    }

    override fun onDestroy() {
        if (isFinishing) {
            MusicBridge.release()
        } else {
            web?.let { MusicBridge.detach(it) }
        }
        super.onDestroy()
    }

    /** 网页 → 原生通知。 */
    private class Bridge {
        @android.webkit.JavascriptInterface
        fun updateMedia(json: String) = MediaSessionManager.update(json)
    }

    companion object {
        const val EXTRA_ROOM_ID = "room_id"
        const val EXTRA_ROOM_NAME = "room_name"
    }
}
