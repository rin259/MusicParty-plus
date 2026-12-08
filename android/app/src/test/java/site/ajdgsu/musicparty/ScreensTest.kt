package site.ajdgsu.musicparty

import android.view.View
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import org.junit.Rule
import org.junit.Test

/** 全部界面状态都渲染一遍，用来目检排版。 */
class ScreensTest {

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = DeviceConfig.PIXEL_6,
        theme = "Theme.MusicParty",
        showSystemUi = true
    )

    @Test fun connect_empty() = shot(R.layout.activity_connect)

    @Test fun connect_scanning() = shot(R.layout.activity_connect) { v ->
        v.findViewById<android.widget.TextView>(R.id.scan).text = "扫描中…"
        v.findViewById<android.widget.TextView>(R.id.lan_status).text = "扫描中…"
        val list = v.findViewById<androidx.recyclerview.widget.RecyclerView>(R.id.lan_list)
        list.layoutManager = androidx.recyclerview.widget.LinearLayoutManager(list.context)
        list.adapter = ServerAdapter({}, null, false).apply {
            submit(listOf(ServerAdapter.Item("http://192.168.1.7:18720", "whenFM @ NAS", true)))
        }
        list.visibility = View.VISIBLE
    }

    @Test fun connect_invalid() = shot(R.layout.activity_connect) { v ->
        v.findViewById<android.widget.TextView>(R.id.input).apply { setText("abc 空白") }
        v.findViewById<android.widget.TextView>(R.id.hint).text = "地址格式不对"
    }

    @Test fun help_dialog() = shot(R.layout.dialog_help)

    @Test fun main_splash() = shot(R.layout.activity_main)

    @Test fun main_failed() = shot(R.layout.activity_main) { v ->
        v.findViewById<android.widget.TextView>(R.id.status).text = "连不上服务器"
        v.findViewById<View>(R.id.progress).visibility = View.INVISIBLE
        v.findViewById<View>(R.id.failed).visibility = View.VISIBLE
        v.findViewById<android.widget.TextView>(R.id.failed_url).text = "ajdgsu.site:50820"
    }

    @Test fun error_page() = shot(R.layout.view_error) { v ->
        v.findViewById<android.widget.TextView>(R.id.detail).text = "ajdgsu.site:50820"
    }

    @Test fun error_page_offline() = shot(R.layout.view_error) { v ->
        v.findViewById<android.widget.TextView>(R.id.detail).text = "当前没有网络"
    }

    /** 列表要真正 layout 过才有内容，先按屏幕宽度量一遍再交给 Paparazzi。 */
    private fun shot(layout: Int, tweak: ((View) -> Unit)? = null) {
        val v = paparazzi.inflate<View>(layout)
        tweak?.invoke(v)
        val width = View.MeasureSpec.makeMeasureSpec(1080, View.MeasureSpec.EXACTLY)
        v.measure(width, View.MeasureSpec.makeMeasureSpec(2400, View.MeasureSpec.AT_MOST))
        v.layout(0, 0, v.measuredWidth, v.measuredHeight)
        paparazzi.snapshot(v)
    }
}
