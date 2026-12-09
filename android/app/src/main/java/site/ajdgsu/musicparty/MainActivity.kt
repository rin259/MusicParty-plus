package site.ajdgsu.musicparty

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import site.ajdgsu.musicparty.databinding.ActivityMainBinding
import site.ajdgsu.musicparty.databinding.ViewErrorBinding
import site.ajdgsu.musicparty.databinding.ViewWebBinding

/**
 * 主界面：Splash → WebView。
 *
 * 关键取舍：
 *  - 退后台、锁屏不暂停 WebView（音频继续），由前景服务保活。
 *  - 播放页返回 = 网页后退；已退到头再按 = 回连接页换服务器。
 *  - 各占位（启动、错误）就地显示，加载成功即隐藏，不重载 Activity。
 */
class MainActivity : AppCompatActivity() {

    private lateinit var root: android.widget.FrameLayout
    private lateinit var splash: android.view.View
    private lateinit var errorView: View
    private lateinit var errorB: ViewErrorBinding
    private lateinit var webHost: ViewWebBinding
    private lateinit var webView: WebView
    private var lastInsets: androidx.core.graphics.Insets? = null
    private var clearHistoryOnNextFinish = false

    private lateinit var status: android.widget.TextView
    private lateinit var progress: android.widget.ProgressBar
    private lateinit var failedPanel: View
    private lateinit var failedUrl: android.widget.TextView

    private val serviceIntent by lazy { Intent(this, MediaPlaybackService::class.java) }

    private val pickServer = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val url = result.data?.getStringExtra(ConnectActivity.EXTRA_URL)
        if (result.resultCode == RESULT_OK && url != null) {
            connect(url, remember = true)
        } else {
            // 连接页不允许返回旧页面（此时 WebView 已卸载），非确认返回一律直接退出，避免露出黑/白屏
            finish()
        }
    }

    private val askNotification = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) toast(getString(R.string.notif_denied))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        root = android.widget.FrameLayout(this)
        setContentView(root)

        splash = bindSplash()
        buildError()
        buildWeb()

        maybeAskNotification()
        UpdateDialog.maybeCheck(this)

        MediaSessionManager.init(this)
        MediaSessionManager.onControl = { action -> runOnUiThread { controlWeb(action) } }

        val url = App.instance.roomUrl
        if (url != null) {
            connect(url, remember = false)
        } else {
            val current = ServerStore.current(this)
            if (current != null) {
                // 先原地试一次，失败留在启动页给重试/换服，不甩给用户一个空连接页
                connect(current, remember = false)
            } else {
                pickServer.launch(Intent(this, ConnectActivity::class.java))
            }
        }
    }

    // ---------- 视图 ----------

    private fun bindSplash(): android.view.View {
        val v = layoutInflater.inflate(R.layout.activity_main, root, false)
        root.addView(v)
        status = v.findViewById(R.id.status)
        progress = v.findViewById(R.id.progress)
        failedPanel = v.findViewById(R.id.failed)
        failedUrl = v.findViewById(R.id.failed_url)
        v.findViewById<View>(R.id.retry).setOnClickListener {
            App.instance.roomUrl?.let { connect(it, remember = false) }
        }
        v.findViewById<View>(R.id.change).setOnClickListener { openConnect() }
        return v
    }

    private fun buildError() {
        errorB = ViewErrorBinding.inflate(layoutInflater, root, false)
        errorView = errorB.root
        root.addView(errorView)
        errorB.retry.setOnClickListener {
            errorView.visibility = View.GONE
            webHost.root.visibility = View.VISIBLE
            webView.reload()
        }
        errorB.change.setOnClickListener { openConnect() }
        errorView.visibility = View.GONE
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildWeb() {
        webHost = ViewWebBinding.inflate(layoutInflater, root, false)
        root.addView(webHost.root)
        webHost.root.visibility = View.GONE

        // 层级：webHost.root → webView。不做下拉刷新——它总会跟页面内的滚动打架，
        // 刷新交给浏览器的正常重载。
        webView = WebView(this)
        webHost.root.addView(webView, android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = userAgentString + " MusicPartyAndroid/${BuildConfig.VERSION_NAME}"
        }
        webView.setBackgroundColor(0xFF0B0F14.toInt())

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val target = request.url
                val server = App.instance.roomUrl
                if (server != null && !sameHost(target, server)) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, target)) }
                    return true
                }
                return false
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                if (url == "about:blank") return
                seedIdentity()
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (url == "about:blank") return
                // 只认第一层文档结束，iframe 不算
                pushInsets() // 页面刚载入时 insets 早于文档就绪，这里补推一次
                ensureIdentity()
                persistProfile()
                if (view.url?.let { sameHost(android.net.Uri.parse(it), App.instance.roomUrl ?: "") } != false) {
                    if (clearHistoryOnNextFinish) {
                        clearHistoryOnNextFinish = false
                        view.clearHistory()
                    }
                    showWeb()
                    ServerStore.touchRecent(this@MainActivity, url)
                    ServerStore.setCurrent(this@MainActivity, url)
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, err: WebResourceError) {
                if (request.isForMainFrame) showError(err.description?.toString())
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                android.util.Log.d("MusicPartyWeb", "${m.message()} @${m.lineNumber()}")
                return true
            }

            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (newProgress > 60) progress.visibility = View.INVISIBLE
            }
        }

        webView.addJavascriptInterface(Bridge(), "AndroidBridge")
        MusicBridge.attach(webView)

        // 页面自己用 env(safe-area-inset-*) 排状态栏与手势条。WebView 里这些值恒为 0，
        // 不喂的话顶栏会直接压在状态栏下。横屏左右留白一并给。
        webView.setOnApplyWindowInsetsListener { _, insets ->
            lastInsets = WindowInsetsCompat.toWindowInsetsCompat(insets).getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            pushInsets()
            insets
        }

        webHost.root.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> webView.requestLayout() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    webHost.root.visibility == View.VISIBLE && webView.canGoBack() -> webView.goBack()
                    webHost.root.visibility == View.VISIBLE -> openConnect()
                    else -> finish()
                }
            }
        })
    }

    // ---------- 流程 ----------


    /**
     * singleTop 下重复启动不会再走 onCreate。
     * 通知/媒体按钮唤起时 intent 不带数据，保持现状；点开站内链接则切过去。
     */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val linked = intent.dataString ?: return
        if (linked.startsWith("http") && linked != App.instance.roomUrl) {
            App.instance.roomUrl = linked.substringBefore("/?").trimEnd('/')
            ServerStore.setCurrent(this, App.instance.roomUrl!!)
            connect(App.instance.roomUrl!!, remember = true)
        }
    }

    private fun openConnect() {
        root.removeCallbacks(splashTimeout)
        ServerStore.setPending(this, App.instance.roomUrl ?: ServerStore.current(this))
        webView.stopLoading()
        webView.loadUrl("about:blank")
        webHost.root.visibility = View.GONE
        splash.visibility = View.VISIBLE
        failedPanel.visibility = View.GONE
        errorView.visibility = View.GONE
        pickServer.launch(Intent(this, ConnectActivity::class.java))
    }

    private fun connect(url: String, remember: Boolean) {
        root.removeCallbacks(splashTimeout)
        if (remember) ServerStore.setCurrent(this, url)
        App.instance.roomUrl = url

        errorView.visibility = View.GONE
        splash.visibility = View.VISIBLE
        failedPanel.visibility = View.GONE
        status.text = getString(R.string.splash_ready)
        progress.visibility = View.VISIBLE
        failedUrl.text = UrlNormalizer.display(url)

        ContextCompat.startForegroundService(this, serviceIntent)
        clearHistoryOnNextFinish = true
        webView.loadUrl(url)

        // 8 秒内没进页面就把「连不上」摆出来
        root.postDelayed(splashTimeout, TIMEOUT_MS)
    }

    private val splashTimeout = Runnable {
        if (webHost.root.visibility != View.VISIBLE) {
            status.text = getString(R.string.splash_failed)
            progress.visibility = View.INVISIBLE
            failedPanel.visibility = View.VISIBLE
        }
    }

    private fun showWeb() {
        root.removeCallbacks(splashTimeout)
        splash.visibility = View.GONE
        errorView.visibility = View.GONE
        webHost.root.visibility = View.VISIBLE
    }

    private fun showError(detail: String?) {
        root.removeCallbacks(splashTimeout)
        if (!App.instance.isOnline()) {
            errorB.detail.text = getString(R.string.error_offline)
        } else {
            errorB.detail.text = detail ?: App.instance.roomUrl?.let { UrlNormalizer.display(it) }
        }
        errorView.visibility = View.VISIBLE
    }

    /**
     * 把安全区喂给页面。页面用 --inset-* 让开状态栏与手势条。
     * insets 可能在页面载入前就到达，所以载入完成后由 onPageFinished 再推一次。
     */
    private fun pushInsets() {
        val bars = lastInsets ?: return
        val density = resources.displayMetrics.density
        fun px(value: Int) = (value / density).toInt()
        val js = "(function(){var s=document.documentElement.style;" +
            "document.documentElement.setAttribute('data-host','android');" +
            "s.setProperty('--inset-top','${px(bars.top)}px');" +
            "s.setProperty('--inset-bottom','${px(bars.bottom)}px');" +
            "s.setProperty('--inset-left','${px(bars.left)}px');" +
            "s.setProperty('--inset-right','${px(bars.right)}px');})()"
        webView?.evaluateJavascript(js, null)
    }


    /**
     * 身份种子。
     *
     * 设备 id 就是网页的 mp_user_token，服务端拿它判房主（删房、改房、机房上限）。
     * 它只存在网页 localStorage 里，而 App 一旦清数据/换 WebView 就会生成新值，
     * 房主随即丢失。所以原生这边存一份，每次进页都写回去。
     */
    private fun seedIdentity() {
        val token = ServerStore.deviceId(this)
        val name = ServerStore.userName(this)
        webView.evaluateJavascript(
            "(function(){var l=window.localStorage;l.setItem('mp_user_token','$token');" +
                "if(!l.getItem('mp_username'))l.setItem('mp_username','${escapeJs(name)}');})()",
            null
        )
    }

    /** 页面若已自行生成了不同 token，纠正回去，保证与服务端认得的房主一致。 */
    private fun ensureIdentity() {
        val token = ServerStore.deviceId(this)
        webView.evaluateJavascript(
            "(function(){var l=window.localStorage;" +
                "if(l.getItem('mp_user_token')!=='$token'){l.setItem('mp_user_token','$token');}" +
                "window.dispatchEvent(new Event('mp-identity-restored'));})()",
            null
        )
    }


    /**
     * 把网页当前的身份与房间密码回写到原生。
     * 网页是唯一知道这些值变化的地方（改名、设密码、进新房），由它驱动更可靠。
     */
    private fun persistProfile() {
        webView.evaluateJavascript(
            "(function(){try{" +
                "var l=window.localStorage,out={t:l.getItem('mp_user_token'),n:l.getItem('mp_username'),p:{}};" +
                "for(var i=0;i<l.length;i++){var k=l.key(i);" +
                "if(k&&k.indexOf('mp_room_password')===0)out.p[k]=l.getItem(k);}" +
                "AndroidBridge.saveIdentity(JSON.stringify(out));}catch(e){}})()",
            null
        )
    }


    private fun escapeJs(value: String) = value.replace("\\", "\\\\").replace("'", "\\'")

    private fun controlWeb(action: String) {
        val js = when (action) {
            "play", "pause" -> "window.MusicPartyControl && window.MusicPartyControl.togglePause()"
            "next" -> "window.MusicPartyControl && window.MusicPartyControl.next()"
            else -> ""
        }
        if (js.isNotEmpty() && webHost.root.visibility == View.VISIBLE) webView.evaluateJavascript(js, null)
    }

    private fun sameHost(a: android.net.Uri, server: String): Boolean {
        val base = runCatching { android.net.Uri.parse(server) }.getOrNull() ?: return false
        return a.host == base.host && a.port == base.port
    }

    private fun maybeAskNotification() {
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS) !=
            android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            askNotification.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

    // ---------- 生命周期 ----------

    // 刻意不暂停 WebView：退后台/锁屏音频与网络要继续
    /**
     * 每次回到前台都补一次检查。只在 onCreate 查的话，App 常驻后台就再也等不到；
     * 频率由 UpdateDialog 的节流兜住，这里不用再判断。
     */
    override fun onResume() {
        super.onResume()
        UpdateDialog.maybeCheck(this)
    }

    override fun onPause() = super.onPause()
    override fun onStop() = super.onStop()

    override fun onDestroy() {
        MediaSessionManager.onControl = null
        root.removeCallbacks(splashTimeout)
        if (isFinishing) {
            MusicBridge.release()
            stopService(serviceIntent)
        } else {
            MusicBridge.detach(webView)
        }
        super.onDestroy()
    }

    /** 网页 → 原生通知栏（window.AndroidBridge.updateMedia(json)）。 */
    inner class Bridge {
        @android.webkit.JavascriptInterface
        fun updateMedia(json: String) = MediaSessionManager.update(json)

        /** 网页 → 原生身份存档（设备 id / 昵称 / 各房密码）。 */
        @android.webkit.JavascriptInterface
        fun saveIdentity(json: String) {
            runCatching {
                val obj = org.json.JSONObject(json)
                val passwords = mutableMapOf<String, String>()
                obj.optJSONObject("p")?.let { p ->
                    p.keys().forEach { raw ->
                        // 网页里是 mp_room_password（全局）或 mp_room_password:<房间>
                        val room = if (raw.contains(':')) raw.substringAfter(':') else ""
                        passwords[room] = p.optString(raw)
                    }
                }
                Identity.sync(
                    this@MainActivity,
                    obj.optString("t").takeIf { it.isNotBlank() },
                    obj.optString("n").takeIf { it.isNotBlank() },
                    passwords
                )
            }
        }
    }

    companion object {
        private const val TIMEOUT_MS = 8_000L
    }
}
