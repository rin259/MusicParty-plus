package site.ajdgsu.musicparty

import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import org.junit.Rule
import org.junit.Test

/** 只渲染图标，方便逐版对照标识。 */
class IconTest {

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = DeviceConfig.PIXEL_6,
        theme = "Theme.MusicParty",
        showSystemUi = false
    )

    @Test
    fun mark_on_dark() {
        val view = paparazzi.inflate<android.widget.LinearLayout>(R.layout.view_mark_poster)
        paparazzi.snapshot(view)
    }
}
