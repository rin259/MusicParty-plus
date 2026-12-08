package site.ajdgsu.musicparty

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network

/**
 * 进程级单例：持有当前房间地址。
 *
 * 原来是 MainActivity 重建时把它揣在字段里，旋转一次就丢。这里提到 Application 上，
 * 旋转、换主题都还能恢复「正在看哪一页」，返回键也知道该回哪。
 */
class App : Application() {

    override fun onCreate() {
        super.onCreate()
        instance = this
    }

    /** 当前已确认可达的房间地址；进程内唯一事实来源。 */
    @Volatile
    var roomUrl: String? = null

    /** 连接页最近一次校验失败后留下的地址，进页面时预填。 */
    @Volatile
    var pendingUrl: String? = null

    fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network: Network = cm.activeNetwork ?: return false
        return cm.getNetworkCapabilities(network)?.hasCapability(
            android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET
        ) == true
    }

    companion object {
        lateinit var instance: App
            private set
    }
}
