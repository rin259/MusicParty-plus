package site.ajdgsu.musicparty.ui.web

import android.annotation.SuppressLint
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView

/** 承载 WebView。外部负责配置与生命周期。 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebHost(onReady: (WebView) -> Unit) {
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { ctx ->
            WebView(ctx).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                settings.userAgentString = settings.userAgentString + " MusicPartyAndroid/1.0"
                webViewClient = WebViewClient()
                addJavascriptInterface(Bridge(), "AndroidBridge")
                onReady(this)
            }
        }
    )
}

/** 网页 → 原生通知。 */
private class Bridge {
    @android.webkit.JavascriptInterface
    fun updateMedia(json: String) = site.ajdgsu.musicparty.MediaSessionManager.update(json)
}
