package site.ajdgsu.musicparty

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper

/**
 * 局域网服务发现。
 *
 * 只认自架的 `_musicparty._tcp` 广播（服务端可由用户自行登记，或退化为手动输入 IP）。
 * 找到就报出 `http://ip:port`，连接页直接列出，省去在手机上打 IP。
 *
 * 注意：NsdManager 的 resolve 不能并发调用，这里排队串行，且 resolve 失败直接跳过。
 */
class LanScanner(private val context: Context) {

    interface Listener {
        fun onFound(url: String, name: String)
        fun onFinished()
        fun onFailed(reason: String)
    }

    private val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val main = Handler(Looper.getMainLooper())
    private var discovery: NsdManager.DiscoveryListener? = null
    private var running = false
    private val seen = mutableSetOf<String>()

    fun start(listener: Listener) {
        if (running) return
        running = true
        seen.clear()

        val dl = object : NsdManager.DiscoveryListener {
            override fun onStartDiscoveryFailed(type: String, code: Int) =
                finish(listener, "启动扫描失败（$code）")

            override fun onStopDiscoveryFailed(type: String, code: Int) = Unit

            override fun onDiscoveryStopped(type: String) = Unit

            override fun onDiscoveryStarted(type: String) {
                main.postDelayed({ stop(listener) }, TIMEOUT_MS)
            }

            override fun onServiceFound(info: NsdServiceInfo) {
                if (info.serviceType.contains("_musicparty", true)) resolve(info, listener)
            }

            override fun onServiceLost(info: NsdServiceInfo) = Unit
        }
        discovery = dl
        runCatching { nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, dl) }
            .onFailure { finish(listener, it.message ?: "启动扫描失败") }
    }

    private fun resolve(info: NsdServiceInfo, listener: Listener) {
        try {
            nsd.resolveService(info, object : NsdManager.ResolveListener {
                override fun onResolveFailed(info: NsdServiceInfo, code: Int) = Unit
                override fun onServiceResolved(found: NsdServiceInfo) {
                    val host = found.host?.hostAddress ?: return
                    val url = "http://$host:${found.port}"
                    if (!seen.add(url)) return
                    main.post { listener.onFound(url, found.serviceName) }
                }
            })
        } catch (_: Exception) {
            // 并发 resolve 会抛，丢掉这条即可
        }
    }

    fun stop(listener: Listener? = null) {
        if (!running) return
        running = false
        runCatching { discovery?.let { nsd.stopServiceDiscovery(it) } }
        discovery = null
        val l = listener
        if (l != null) main.post { l.onFinished() }
    }

    private fun finish(listener: Listener, reason: String) {
        stop()
        main.post { listener.onFailed(reason) }
    }

    companion object {
        private const val SERVICE_TYPE = "_musicparty._tcp"
        private const val TIMEOUT_MS = 6_000L
    }
}
