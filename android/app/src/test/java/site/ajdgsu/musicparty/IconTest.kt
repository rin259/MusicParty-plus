package site.ajdgsu.musicparty

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import org.junit.Rule
import org.junit.Test
import site.ajdgsu.musicparty.ui.Mark
import site.ajdgsu.musicparty.ui.theme.MusicPartyTheme

/** 图标单测渲染。 */
class IconTest {

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = DeviceConfig.PIXEL_6,
        showSystemUi = false
    )

    @Test
    fun mark() {
        paparazzi.snapshot {
            MusicPartyTheme(theme = site.ajdgsu.musicparty.ui.theme.AppTheme.EMBER) {
                Row(Modifier.padding(40.dp)) {
                    Mark(size = 96.dp)
                    Spacer(Modifier.size(24.dp))
                    Mark(size = 40.dp)
                }
            }
        }
    }
}
