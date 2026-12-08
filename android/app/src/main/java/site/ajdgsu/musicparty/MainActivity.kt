package site.ajdgsu.musicparty

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import site.ajdgsu.musicparty.ui.MainScreen
import site.ajdgsu.musicparty.ui.SplashState
import site.ajdgsu.musicparty.ui.theme.MusicPartyTheme
import site.ajdgsu.musicparty.ui.theme.ThemePrefs
import java.net.HttpURLConnection
import java.net.URL

/**
 * 启动页。验一次可达就进房间列表；连不上留在原地给重试与换服。
 *
 * 这里不加载网页——网页只在房间页里作为播放器存在。
 */
class MainActivity : AppCompatActivity() {

    private var splash by mutableStateOf<SplashState>(SplashState.Booting)

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val url = App.instance.roomUrl ?: ServerStore.current(this)

        setContent {
            MusicPartyTheme(
                theme = ThemePrefs.theme(this),
                darkOverride = ThemePrefs.dark(this)
            ) {
                MainScreen(
                    splash = splash,
                    webVisible = false,
                    errorDetail = null,
                    onWebViewReady = {},
                    onRetry = { url?.let { check(it) } },
                    onChangeServer = { openConnect() }
                )
            }
        }

        if (url != null) check(url) else openConnect()
    }

    private fun check(url: String) {
        App.instance.roomUrl = url
        splash = SplashState.Loading(UrlNormalizer.display(url))
        Thread {
            val ok = runCatching {
                val c = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6_000
                    readTimeout = 6_000
                    setRequestProperty("User-Agent", "MusicPartyAndroid/${BuildConfig.VERSION_NAME}")
                }
                c.responseCode
                c.disconnect()
            }.isSuccess
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                if (ok) {
                    startActivity(Intent(this, HomeActivity::class.java))
                    finish()
                } else {
                    splash = SplashState.Failed(UrlNormalizer.display(url))
                }
            }
        }.start()
    }

    private val pickServer = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val url = res.data?.getStringExtra(ConnectActivity.EXTRA_URL)
        when {
            res.resultCode == RESULT_OK && url != null -> check(url)
            App.instance.roomUrl == null -> finish()
            else -> check(ServerStore.current(this) ?: return@registerForActivityResult)
        }
    }

    private fun openConnect() {
        ServerStore.setPending(this, App.instance.roomUrl ?: ServerStore.current(this))
        pickServer.launch(Intent(this, ConnectActivity::class.java))
    }
}
