package site.ajdgsu.musicparty

import android.view.ViewGroup
import android.webkit.WebView

/**
 * 持有当前 WebView，供「用户关闭 App」时真正停止播放。
 *
 * <p>音频在 WebView 的 `<audio>` 里，结束 Activity 并不会停止解码；只有卸载页面或销毁
 * WebView 才会停下来。这里处理系统先通知服务的情况，Activity 销毁时也会释放自己的 WebView。</p>
 */
object MusicBridge {
    @Volatile
    private var webView: WebView? = null

    fun attach(view: WebView) {
        webView = view
    }

    fun detach(view: WebView) {
        if (webView === view) webView = null
    }

    /** Called by the service on the main thread when the task is removed. */
    fun release() {
        val view = webView ?: return
        webView = null
        (view.parent as? ViewGroup)?.removeView(view)
        view.destroy()
    }
}
