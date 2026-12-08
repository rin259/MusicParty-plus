package site.ajdgsu.musicparty

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import site.ajdgsu.musicparty.ui.connect.ConnectScreen
import site.ajdgsu.musicparty.ui.sheet.ThemeSheet
import site.ajdgsu.musicparty.ui.theme.AppTheme
import site.ajdgsu.musicparty.ui.theme.MusicPartyTheme
import site.ajdgsu.musicparty.ui.theme.ThemePrefs
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** 连接页：可达性探测在这里做，探通才把地址交回首页。 */
class ConnectActivity : AppCompatActivity() {

    private val io = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val initial = ServerStore.pending(this) ?: ServerStore.current(this)
        val scan = LanScanner(this)

        setContent {
            var theme by remember { mutableStateOf(ThemePrefs.theme(this)) }
            var darkOverride by remember { mutableStateOf(ThemePrefs.dark(this)) }
            var showTheme by remember { mutableStateOf(false) }
            var recent by remember { mutableStateOf(ServerStore.recent(this)) }

            MusicPartyTheme(theme = theme, darkOverride = darkOverride) {
                ConnectScreen(
                    recent = recent,
                    initialText = initial?.let { UrlNormalizer.display(it) }.orEmpty(),
                    onConnect = { url, done -> probeAsync(url, done) },
                    onForget = {
                        ServerStore.forget(this, it)
                        recent = ServerStore.recent(this)
                    },
                    onClearRecent = {
                        ServerStore.clearRecent(this)
                        recent = emptyList()
                    },
                    onStartScan = { found, finish ->
                        scan.start(object : LanScanner.Listener {
                            override fun onFound(url: String, name: String) = found(url, name)
                            override fun onFinished() = finish()
                            override fun onFailed(reason: String) = finish()
                        })
                    },
                    onTheme = { showTheme = true }
                )

                if (showTheme) {
                    ThemeSheet(
                        onDismiss = { showTheme = false },
                        onApply = { picked: AppTheme, dark: Boolean? ->
                            theme = picked
                            darkOverride = dark
                            ThemePrefs.save(this, picked, dark)
                            showTheme = false
                        }
                    )
                }
            }
        }
    }

    private fun probeAsync(url: String, done: (Boolean) -> Unit) {
        io.execute {
            val ok = probe(url)
            runOnUiThread {
                done(ok)
                if (ok) {
                    ServerStore.setPending(this, null)
                    setResult(RESULT_OK, Intent().putExtra(EXTRA_URL, url))
                    finish()
                }
            }
        }
    }

    private fun probe(url: String): Boolean = try {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 6_000
            readTimeout = 6_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "MusicPartyAndroid/${BuildConfig.VERSION_NAME}")
            setRequestProperty("Accept", "text/html")
        }
        conn.responseCode
        conn.disconnect()
        true
    } catch (_: Exception) {
        false
    }

    override fun onDestroy() {
        io.shutdownNow()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_URL = "extra_url"
    }
}
