package site.ajdgsu.musicparty

import android.graphics.Color
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SystemBarAppearanceTest {

    @Test
    fun luminanceThresholdSeparatesLightAndDarkColors() {
        assertTrue(SystemBarAppearance.isLightColor(Color.parseColor("#f9fafb")))
        assertTrue(SystemBarAppearance.isLightColor(Color.parseColor("#efefef")))
        assertFalse(SystemBarAppearance.isLightColor(Color.parseColor("#0e1116")))
        assertFalse(SystemBarAppearance.isLightColor(Color.parseColor("#0b0f14")))
    }

    @Test
    fun parsesSupportedCssColorFormats() {
        assertEquals(Color.rgb(14, 17, 22), SystemBarAppearance.parseColorOrNull("#0e1116"))
        assertEquals(Color.rgb(170, 187, 204), SystemBarAppearance.parseColorOrNull("#abc"))
        assertEquals(Color.rgb(239, 239, 239), SystemBarAppearance.parseColorOrNull("rgb(239, 239, 239)"))
        assertEquals(Color.rgb(10, 14, 20), SystemBarAppearance.parseColorOrNull("rgba(10, 14, 20, 0.7)"))
        assertEquals(Color.rgb(249, 250, 251), SystemBarAppearance.parseColorOrNull("249 250 251"))
        assertNull(SystemBarAppearance.parseColorOrNull("transparent"))
        assertNull(SystemBarAppearance.parseColorOrNull("not-a-color"))
    }

    @Test
    fun parsesJsonPayloadAndFallsBackWhenNeeded() {
        val lightState = SystemBarAppearance.parse(
            """{"bgColor":"#f9fafb","topColor":"#f9fafb","bottomColor":"#f9fafb","lightStatus":true,"lightNav":true}"""
        )
        assertNotNull(lightState)
        assertTrue(lightState!!.lightStatusBars)
        assertTrue(lightState.lightNavBars)
        assertEquals(Color.rgb(249, 250, 251), lightState.backgroundColor)

        val inferredFromColor = SystemBarAppearance.parse(
            """{"bgColor":"#f9fafb","topColor":"#4b4d51","bottomColor":"#f9fafb"}"""
        )
        assertNotNull(inferredFromColor)
        assertFalse(inferredFromColor!!.lightStatusBars)
        assertTrue(inferredFromColor.lightNavBars)

        assertNull(SystemBarAppearance.parse("not json"))
    }
}
