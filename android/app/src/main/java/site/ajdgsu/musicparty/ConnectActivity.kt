package site.ajdgsu.musicparty

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import site.ajdgsu.musicparty.databinding.ActivityConnectBinding
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 连接页。
 *
 * 校验分两步：先做格式规整（空/不像地址就地提示，不发请求），再探一次可达性。
 * 探测通过才回传地址给首页，所以首页不会在加载时才第一次发现地址错了。
 */
class ConnectActivity : AppCompatActivity() {

    private lateinit var b: ActivityConnectBinding
    private val io = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private var scheme = "https://"
    private var scanRunning = false
    private var lastBackPressedAt: Long? = null
    private var exitToast: Toast? = null

    private val recentAdapter = ServerAdapter(
        onPick = { load(it) },
        onForget = { url ->
            ServerStore.forget(this, url)
            renderRecent()
        },
        showForget = true
    )

    private val lanAdapter = ServerAdapter(
        onPick = { url ->
            scanner.stop()
            load(url)
        },
        onForget = null,
        showForget = false
    )

    private val scanner by lazy { LanScanner(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        applyDarkSystemBars()
        b = ActivityConnectBinding.inflate(layoutInflater)
        setContentView(b.root)
        applyInsets()

        b.recentList.layoutManager = LinearLayoutManager(this)
        b.recentList.adapter = recentAdapter
        b.lanList.layoutManager = LinearLayoutManager(this)
        b.lanList.adapter = lanAdapter

        bindPrefix()
        bindInput()
        bindActions()
        bindBackPress()

        // 上次失败的地址预填，光标停在末尾
        (ServerStore.pending(this) ?: ServerStore.current(this))?.let { prefill(it) }
        renderRecent()
    }

    private fun applyInsets() {
        val base = resources.displayMetrics.density * 32f
        ViewCompat.setOnApplyWindowInsetsListener(b.scroll) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.updatePadding(top = bars.top + base.toInt(), bottom = bars.bottom + (24 * resources.displayMetrics.density).toInt(), left = v.paddingLeft, right = v.paddingRight)
            insets
        }
    }

    private fun bindPrefix() {
        b.proto.setOnClickListener {
            scheme = if (scheme == "https://") "http://" else "https://"
            b.proto.text = scheme
            refreshValidity()
        }
    }

    private fun bindInput() {
        b.input.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, a: Int, c: Int, d: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, c: Int, d: Int) {
                b.clear.visibility = if (s.isNullOrEmpty()) View.GONE else View.VISIBLE
                // 内网地址自动切 http，省一次点按
                if (!s.isNullOrEmpty() && UrlNormalizer.isPrivate(s.toString()) && scheme != "http://") {
                    scheme = "http://"
                    b.proto.text = scheme
                }
                refreshValidity()
            }
            override fun afterTextChanged(s: Editable?) {}
        })

        b.input.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_GO) {
                submit()
                true
            } else false
        }

        b.clear.setOnClickListener {
            b.input.setText("")
            b.input.requestFocus()
        }
    }

    private fun bindActions() {
        b.connect.setOnClickListener { submit() }
        b.clearRecent.setOnClickListener {
            ServerStore.clearRecent(this)
            renderRecent()
        }
        b.scan.setOnClickListener { if (scanRunning) stopScan() else startScan() }
        b.help.setOnClickListener { showHelp() }
        b.update.setOnClickListener { UpdateDialog.check(this) }
        UpdateDialog.maybeCheck(this)
    }

    private fun refreshValidity() {
        val raw = b.currentText
        val ok = raw.isNotBlank() && UrlNormalizer.normalize(raw, scheme) != null
        b.connect.isEnabled = ok && !busy.get()
        b.connect.alpha = if (ok) 1f else 0.55f
        b.hint.text = when {
            raw.isBlank() -> getString(R.string.connect_hint_help)
            ok -> getString(R.string.connect_hint_help)
            else -> getString(R.string.connect_err_invalid)
        }
    }

    private fun submit() {
        val raw = b.currentText
        if (raw.isBlank()) {
            toast(R.string.connect_err_empty)
            return
        }
        val url = UrlNormalizer.normalize(raw, scheme)
        if (url == null) {
            toast(R.string.connect_err_invalid)
            return
        }
        if (!busy.compareAndSet(false, true)) return
        setBusy(true)

        io.execute {
            val reachable = probe(url)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                busy.set(false)
                setBusy(false)
                if (reachable) {
                    ServerStore.setPending(this, null)
                    setResult(RESULT_OK, Intent().putExtra(EXTRA_URL, url))
                    finish()
                } else {
                    toast(R.string.connect_err_unreachable)
                }
            }
        }
    }

    private fun probe(url: String): Boolean = try {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 6_000
            readTimeout = 6_000
            instanceFollowRedirects = true
            requestMethod = "GET"
            setRequestProperty("User-Agent", "MusicPartyAndroid/${BuildConfig.VERSION_NAME}")
            setRequestProperty("Accept", "text/html")
        }
        conn.responseCode
        conn.disconnect()
        true
    } catch (_: Exception) {
        false
    }

    private fun setBusy(on: Boolean) {
        b.connect.text = if (on) getString(R.string.connect_connecting) else getString(R.string.connect_action)
        b.connect.isEnabled = !on && UrlNormalizer.normalize(b.currentText, scheme) != null
        b.input.isEnabled = !on
        b.scan.isEnabled = !on
    }

    private fun prefill(url: String) {
        scheme = if (url.startsWith("http://")) "http://" else "https://"
        b.proto.text = scheme
        b.input.setText(url.removePrefix("https://").removePrefix("http://"))
        b.input.setSelection(b.input.text.length)
        refreshValidity()
    }

    private fun load(url: String) {
        ServerStore.setPending(this, null)
        setResult(RESULT_OK, Intent().putExtra(EXTRA_URL, url))
        finish()
    }

    private fun renderRecent() {
        val list = ServerStore.recent(this)
        b.recentHeader.visibility = if (list.isEmpty()) View.GONE else View.VISIBLE
        b.recentList.visibility = if (list.isEmpty()) View.GONE else View.VISIBLE
        b.recentEmpty.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
        recentAdapter.submit(list.map { ServerAdapter.Item(it, getString(R.string.connect_recent), false) })
    }

    // ---- 局域网扫描 ----

    private fun startScan() {
        scanRunning = true
        b.scan.text = getString(R.string.connect_lan_scanning)
        b.lanStatus.text = getString(R.string.connect_lan_scanning)
        b.lanList.visibility = View.GONE
        lanAdapter.submit(emptyList())

        scanner.start(object : LanScanner.Listener {
            override fun onFound(url: String, name: String) {
                val items = lanAdapter.items + ServerAdapter.Item(url, name, true)
                lanAdapter.submit(items)
                b.lanList.visibility = View.VISIBLE
                b.lanStatus.text = getString(R.string.connect_lan_hint)
            }

            override fun onFinished() {
                scanRunning = false
                b.scan.text = getString(R.string.connect_lan_scan)
                if (lanAdapter.items.isEmpty()) b.lanStatus.text = getString(R.string.connect_lan_empty)
            }

            override fun onFailed(reason: String) {
                scanRunning = false
                b.scan.text = getString(R.string.connect_lan_scan)
                b.lanStatus.text = reason
            }
        })
    }

    private fun stopScan() {
        scanRunning = false
        scanner.stop()
        b.scan.text = getString(R.string.connect_lan_scan)
    }

    /** 自架服务的地址从哪来，一段话讲清，省得用户去翻文档。 */
    private fun showHelp() {
        val body = layoutInflater.inflate(R.layout.dialog_help, null) as android.widget.LinearLayout
        body.findViewById<android.widget.TextView>(R.id.body).text = listOf(
            "歌曲不在这里，在服务器上。所以要先填地址。",
            "自己架：把 MusicParty 装在电脑或 NAS 上，地址就填那台机器（局域网一般是 http://192.168.x.x:端口）。",
            "朋友邀请：问他要地址。",
            "只想试试：清空输入框，直接点连接，会用默认的公共服务器。"
        ).joinToString("\n\n")

        com.google.android.material.dialog.MaterialAlertDialogBuilder(this)
            .setTitle(R.string.connect_help_title)
            .setView(body)
            .setPositiveButton(R.string.update_ok, null)
            .show()
    }

    private fun toast(res: Int) = Toast.makeText(this, res, Toast.LENGTH_SHORT).show()

    private val ActivityConnectBinding.currentText: String get() = input.text.toString()

    private fun bindBackPress() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val now = SystemClock.elapsedRealtime()
                val prev = lastBackPressedAt
                if (prev != null && now - prev in 0..EXIT_CONFIRM_WINDOW_MS) {
                    exitApp()
                } else {
                    lastBackPressedAt = now
                    exitToast?.cancel()
                    exitToast = Toast.makeText(
                        this@ConnectActivity,
                        R.string.connect_back_exit_hint,
                        Toast.LENGTH_SHORT
                    ).also { it.show() }
                }
            }
        })
    }

    private fun exitApp() {
        exitToast?.cancel()
        exitToast = null
        scanner.stop()
        MusicBridge.release()
        stopService(Intent(this, MediaPlaybackService::class.java))
        App.instance.roomUrl = null
        finishAffinity()
    }

    override fun onPause() {
        lastBackPressedAt = null
        super.onPause()
    }

    private fun applyDarkSystemBars() {
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
    }

    override fun onResume() {
        super.onResume()
        applyDarkSystemBars()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyDarkSystemBars()
    }

    override fun onDestroy() {
        exitToast?.cancel()
        exitToast = null
        scanner.stop()
        io.shutdownNow()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_URL = "extra_url"
        private const val EXIT_CONFIRM_WINDOW_MS = 2_000L
    }
}
