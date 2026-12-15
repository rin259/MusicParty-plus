package site.ajdgsu.musicparty

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.graphics.Bitmap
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
    private var clearHistoryOnNextFinish = false
    private var lastNormalInsets: androidx.core.graphics.Insets? = null
    private var lastCutoutInsets: androidx.core.graphics.Insets? = null
    private var webLightStatusBars = false
    private var webLightNavBars = false
    private var webBackgroundColor = SystemBarAppearance.DEFAULT_DARK_BG
    private var immersiveMode = false

    private lateinit var status: android.widget.TextView
    private lateinit var progress: android.widget.ProgressBar
    private lateinit var failedPanel: View
    private lateinit var failedUrl: android.widget.TextView

    private val serviceIntent by lazy { Intent(this, MediaPlaybackService::class.java) }
    private var mediaServiceRequested = false

    private val pickServer = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val url = result.data?.getStringExtra(ConnectActivity.EXTRA_URL)
        if (result.resultCode == RESULT_OK && url != null) {
            connect(url, remember = true)
        } else {
            // 连接页不允许返回旧页面（此时 WebView 已卸载），非确认返回一律直接退出，避免露出黑/白屏
            finish()
        }
    }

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
        root = android.widget.FrameLayout(this)
        setContentView(root)

        // 页面自己用 --inset-* 排状态栏与手势条。沉浸模式下系统栏隐藏，仅保留挖孔安全区。
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val barsAndCutout = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            if (!immersiveMode || lastNormalInsets == null) {
                lastNormalInsets = barsAndCutout
            }
            lastCutoutInsets = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            if (::webView.isInitialized && webView.parent != null) {
                pushInsets()
            }
            insets
        }

        splash = bindSplash()
        buildError()
        buildWeb()
        applySystemBars()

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
            if (webView.parent == null) {
                val url = App.instance.roomUrl ?: return@setOnClickListener
                connect(url, remember = false)
                return@setOnClickListener
            }
            errorView.visibility = View.GONE
            webHost.root.visibility = View.VISIBLE
            applySystemBars()
            webView.reload()
        }
        errorB.change.setOnClickListener { openConnect() }
        errorView.visibility = View.GONE
    }

    private fun buildWeb() {
        webHost = ViewWebBinding.inflate(layoutInflater, root, false)
        root.addView(webHost.root)
        webHost.root.visibility = View.GONE
        attachWebView()
        webHost.root.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            if (webView.parent != null) webView.requestLayout()
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (isShowingWeb()) exitImmersiveFromBack()
                else finish()
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun attachWebView() {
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
        webView.setBackgroundColor(SystemBarAppearance.DEFAULT_DARK_BG)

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
                clearMedia()
                if (url == "about:blank") return
                seedIdentity()
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (url == "about:blank") return
                // 只认第一层文档结束，iframe 不算
                pushInsets() // 页面刚载入时 insets 早于文档就绪，这里补推一次
                if (url != "about:blank") syncWebShellUi()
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

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                MusicBridge.detach(view)
                webHost.root.removeView(view)
                view.destroy()
                webHost.root.visibility = View.GONE
                splash.visibility = View.GONE
                showError(getString(R.string.error_renderer))
                return true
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

        webView.addJavascriptInterface(Bridge(webView), "AndroidBridge")
        MusicBridge.attach(webView)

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
        immersiveMode = false
        ServerStore.setPending(this, App.instance.roomUrl ?: ServerStore.current(this))
        clearMedia()
        if (webView.parent != null) {
            webView.stopLoading()
            webView.loadUrl("about:blank")
        }
        webHost.root.visibility = View.GONE
        splash.visibility = View.VISIBLE
        failedPanel.visibility = View.GONE
        errorView.visibility = View.GONE
        applySystemBars()
        pickServer.launch(Intent(this, ConnectActivity::class.java))
    }

    private fun connect(url: String, remember: Boolean) {
        if (webView.parent == null) attachWebView()
        root.removeCallbacks(splashTimeout)
        immersiveMode = false
        webLightStatusBars = false
        webLightNavBars = false
        webBackgroundColor = SystemBarAppearance.DEFAULT_DARK_BG
        if (::webView.isInitialized) {
            webView.setBackgroundColor(SystemBarAppearance.DEFAULT_DARK_BG)
        }
        if (remember) ServerStore.setCurrent(this, url)
        App.instance.roomUrl = url

        errorView.visibility = View.GONE
        splash.visibility = View.VISIBLE
        failedPanel.visibility = View.GONE
        status.text = getString(R.string.splash_ready)
        progress.visibility = View.VISIBLE
        failedUrl.text = UrlNormalizer.display(url)
        applySystemBars()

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
        syncMediaService()
        applySystemBars()
    }

    private fun showError(detail: String?) {
        clearMedia()
        root.removeCallbacks(splashTimeout)
        if (!App.instance.isOnline()) {
            errorB.detail.text = getString(R.string.error_offline)
        } else {
            errorB.detail.text = detail ?: App.instance.roomUrl?.let { UrlNormalizer.display(it) }
        }
        errorView.visibility = View.VISIBLE
        applySystemBars()
    }

    private fun isShowingWeb(): Boolean =
        ::webHost.isInitialized &&
            webHost.root.visibility == View.VISIBLE &&
            errorView.visibility != View.VISIBLE &&
            splash.visibility != View.VISIBLE

    private fun applySystemBars() {
        val showingWeb = isShowingWeb()
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.isAppearanceLightStatusBars = showingWeb && webLightStatusBars
        controller.isAppearanceLightNavigationBars = showingWeb && webLightNavBars
        if (showingWeb && immersiveMode) {
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
        if (::webView.isInitialized && webView.parent != null) {
            pushInsets()
        }
    }

    private fun applyWebSystemBars(state: SystemBarAppearance.State) {
        webLightStatusBars = state.lightStatusBars
        webLightNavBars = state.lightNavBars
        webBackgroundColor = state.backgroundColor
        if (::webView.isInitialized && webView.parent != null) {
            webView.setBackgroundColor(state.backgroundColor)
        }
        applySystemBars()
    }

    private fun setImmersiveMode(enabled: Boolean) {
        if (immersiveMode == enabled) return
        immersiveMode = enabled
        applySystemBars()
        if (!enabled) {
            ViewCompat.requestApplyInsets(root)
        }
    }

    /**
     * 把安全区喂给页面。页面用 --inset-* 让开状态栏与手势条。
     * 沉浸模式下顶部与底部安全区归零（仅保留横屏挖孔左右留白），让页面铺满全屏。
     */
    private fun pushInsets() {
        val (top, bottom, left, right) = if (isShowingWeb() && immersiveMode) {
            val cutout = lastCutoutInsets
            intArrayOf(0, 0, cutout?.left ?: 0, cutout?.right ?: 0)
        } else {
            val bars = lastNormalInsets ?: return
            intArrayOf(bars.top, bars.bottom, bars.left, bars.right)
        }
        val density = resources.displayMetrics.density
        fun px(value: Int) = (value / density).toInt()
        val js = "(function(){var s=document.documentElement.style;" +
            "document.documentElement.setAttribute('data-host','android');" +
            "s.setProperty('--inset-top','${px(top)}px');" +
            "s.setProperty('--inset-bottom','${px(bottom)}px');" +
            "s.setProperty('--inset-left','${px(left)}px');" +
            "s.setProperty('--inset-right','${px(right)}px');})()"
        webView.evaluateJavascript(js, null)
    }

    /**
     * 兼容新版网页主动同步与旧版自架服务器的兜底监听：
     * 新版由 androidShell.js 直接在主题/弹窗/沉浸切换时上报；旧版在文档就绪后补装轻量监听。
     */
    private fun syncWebShellUi() {
        val js = """
            (function(){
              if(window.__mpAndroidShellManaged){
                if(typeof window.__mpSyncAndroidShell==='function') window.__mpSyncAndroidShell();
                return;
              }
              if(window.__mpNativeUiObserverInstalled){
                if(typeof window.__mpSyncAndroidFallback==='function') window.__mpSyncAndroidFallback();
                return;
              }
              window.__mpNativeUiObserverInstalled=true;
              var lastBars='',lastImm=null;
              function parseColor(v){
                if(!v)return null;
                v=v.trim();
                var m=v.match(/^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)(?:[,\/\s]+([0-9.]+))?\s*\)$/i);
                if(m)return{r:+m[1],g:+m[2],b:+m[3],a:m[4]!==undefined?+m[4]:1};
                m=v.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})$/);
                if(m)return{r:+m[1],g:+m[2],b:+m[3],a:1};
                return null;
              }
              function sync(){
                var r=document.documentElement;
                var bg=parseColor(r.style.getPropertyValue('--medical-50')||getComputedStyle(r).getPropertyValue('--medical-50'));
                if(!bg&&document.body)bg=parseColor(getComputedStyle(document.body).backgroundColor);
                if(!bg)bg=r.classList.contains('dark')?{r:14,g:17,b:22,a:1}:{r:249,g:250,b:251,a:1};
                var top=bg,bot=bg;
                var dlg=document.querySelector('dialog[open]');
                if(dlg){
                  var bd=parseColor(getComputedStyle(dlg,'::backdrop').backgroundColor)||{r:10,g:14,b:20,a:0.7};
                  var a=bd.a;
                  top={r:Math.round(bd.r*a+top.r*(1-a)),g:Math.round(bd.g*a+top.g*(1-a)),b:Math.round(bd.b*a+top.b*(1-a)),a:1};
                  bot={r:Math.round(bd.r*a+bot.r*(1-a)),g:Math.round(bd.g*a+bot.g*(1-a)),b:Math.round(bd.b*a+bot.b*(1-a)),a:1};
                }
                var payload={bgColor:'rgb('+bg.r+','+bg.g+','+bg.b+')',topColor:'rgb('+top.r+','+top.g+','+top.b+')',bottomColor:'rgb('+bot.r+','+bot.g+','+bot.b+')'};
                var key=JSON.stringify(payload);
                if(key!==lastBars&&window.AndroidBridge&&AndroidBridge.updateSystemBars){
                  lastBars=key;
                  AndroidBridge.updateSystemBars(key);
                }
                var imm=!!document.querySelector('.wallpaper-layout');
                if(imm!==lastImm&&window.AndroidBridge&&AndroidBridge.setImmersive){
                  lastImm=imm;
                  AndroidBridge.setImmersive(imm);
                }
              }
              window.__mpSyncAndroidFallback=sync;
              window.addEventListener('music-party:theme-change',sync);
              if(typeof MutationObserver!=='undefined'){
                new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme','style']});
                if(document.body){
                  new MutationObserver(function(ms){
                    for(var i=0;i<ms.length;i++){
                      var m=ms[i];
                      if((m.type==='attributes'&&m.target.nodeName==='DIALOG')||m.type==='childList'){sync();break;}
                    }
                  }).observe(document.body,{attributes:true,attributeFilter:['open'],childList:true,subtree:true});
                }
              }
              sync();
            })()
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    private fun exitImmersiveFromBack() {
        val js = """
            (function(){
              var ctrl=window.MusicPartyControl;
              if(ctrl&&typeof ctrl.exitImmersive==='function'){
                return !!ctrl.exitImmersive();
              }
              var btn=document.querySelector('.wallpaper-keyboard-exit');
              if(btn){
                btn.click();
                setTimeout(function(){window.__mpSyncAndroidFallback&&window.__mpSyncAndroidFallback();},0);
                return true;
              }
              return false;
            })()
        """.trimIndent()
        webView.evaluateJavascript(js) { raw ->
            if (isFinishing || isDestroyed) return@evaluateJavascript
            if (raw != "true") {
                setImmersiveMode(false)
                when {
                    isShowingWeb() && webView.canGoBack() -> webView.goBack()
                    isShowingWeb() -> openConnect()
                    else -> finish()
                }
            }
        }
    }


    /** Restore the guest nickname. Account sessions stay in the WebView cookie store. */
    private fun seedIdentity() {
        val name = ServerStore.userName(this)
        webView.evaluateJavascript(
            "(function(){var l=window.localStorage;" +
                "if(!l.getItem('mp_username'))l.setItem('mp_username','${escapeJs(name)}');})()",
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
                "var l=window.localStorage,out={n:l.getItem('mp_username'),p:{}};" +
                "for(var i=0;i<l.length;i++){var k=l.key(i);" +
                "if(k&&k.indexOf('mp_room_password')===0)out.p[k]=l.getItem(k);}" +
                "AndroidBridge.saveIdentity(JSON.stringify(out));}catch(e){}})()",
            null
        )
    }


    private fun escapeJs(value: String) = value.replace("\\", "\\\\").replace("'", "\\'")

    private fun controlWeb(action: String) {
        if (!isShowingWeb()) return
        val legacy = when (action) {
            "play", "pause" -> "togglePause"
            "next" -> "next"
            else -> return
        }
        webView.evaluateJavascript("""
            (function(){
              var controls=window.MusicPartyControl;
              if(!controls)return;
              if(typeof controls.mediaAction==='function')controls.mediaAction('$action');
              else if(typeof controls.$legacy==='function')controls.$legacy();
            })()
        """.trimIndent(), null)
    }

    private fun clearMedia() {
        MediaSessionManager.clear()
        syncMediaService()
    }

    private fun syncMediaService() {
        if (!MediaSessionManager.hasTrack()) {
            if (mediaServiceRequested) stopService(serviceIntent)
            mediaServiceRequested = false
        } else if (!mediaServiceRequested) {
            mediaServiceRequested = runCatching {
                startService(serviceIntent)
            }.isSuccess
        }
    }

    private fun sameHost(a: android.net.Uri, server: String): Boolean {
        val base = runCatching { android.net.Uri.parse(server) }.getOrNull() ?: return false
        return a.host == base.host && a.port == base.port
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
        applySystemBars()
        syncMediaService()
        if (isShowingWeb()) {
            webView.evaluateJavascript("window.dispatchEvent(new Event('music-party:android-resume'))", null)
        }
        UpdateDialog.maybeCheck(this)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applySystemBars()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBars()
    }

    override fun onPause() {
        super.onPause()
        android.webkit.CookieManager.getInstance().flush()
    }
    override fun onStop() = super.onStop()

    override fun onDestroy() {
        if (mediaServiceRequested) stopService(serviceIntent)
        MediaSessionManager.destroy()
        root.removeCallbacks(splashTimeout)
        MusicBridge.detach(webView)
        if (webView.parent != null) {
            webHost.root.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    /** 网页 → 原生通知栏（window.AndroidBridge.updateMedia(json)）。 */
    inner class Bridge(private val source: WebView) {
        @android.webkit.JavascriptInterface
        fun updateMedia(json: String) {
            if (json.length > 16_384) return
            runOnUiThread {
                if (isFinishing || isDestroyed || source !== webView || source.parent == null) return@runOnUiThread
                MediaSessionManager.update(json)
                if (isShowingWeb()) syncMediaService()
            }
        }

        /** 网页 → 原生系统栏外观（根据实际背景亮度自适应深浅图标）。 */
        @android.webkit.JavascriptInterface
        fun updateSystemBars(json: String) {
            val state = SystemBarAppearance.parse(json, webBackgroundColor) ?: return
            runOnUiThread {
                if (!isFinishing && !isDestroyed) applyWebSystemBars(state)
            }
        }

        /** 网页 → 原生沉浸全屏开关（隐藏/恢复状态栏与导航栏）。 */
        @android.webkit.JavascriptInterface
        fun setImmersive(enabled: Boolean) {
            runOnUiThread {
                if (!isFinishing && !isDestroyed) setImmersiveMode(enabled)
            }
        }

        /** Store the guest nickname and room passwords for the native launcher. */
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
