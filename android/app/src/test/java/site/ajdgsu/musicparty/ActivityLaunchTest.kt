package site.ajdgsu.musicparty

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows
import org.robolectric.shadows.ShadowSystemClock
import org.robolectric.shadows.ShadowToast
import java.time.Duration

/** 真的把 Activity 起起来，抓闪退。Paparazzi 只 inflate，跑不到 onCreate。 */
@RunWith(AndroidJUnit4::class)
class ActivityLaunchTest {

    private val app: App get() = ApplicationProvider.getApplicationContext()

    @Test
    fun connectActivity_launches() {
        val c = Robolectric.buildActivity(ConnectActivity::class.java).setup()
        assertNotNull(c.get())
        c.pause().stop().destroy()
    }

    @Test
    fun mainActivity_noSavedServer_goesToConnect() {
        ServerStore.clearRecent(app)
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        assertNotNull(c.get())
        c.pause().stop().destroy()
    }

    @Test
    fun mainActivity_withSavedServer_startsWebShell() {
        ServerStore.setCurrent(app, "https://ajdgsu.site:50820")
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        assertNotNull(c.get())
        c.pause().stop().destroy()
    }

    @Test
    fun connectActivity_singleBackShowsExitHintAndStaysOpen() {
        val c = Robolectric.buildActivity(ConnectActivity::class.java).setup()
        val activity = c.get()
        activity.onBackPressedDispatcher.onBackPressed()
        assertFalse(activity.isFinishing)
        assertEquals(activity.getString(R.string.connect_back_exit_hint), ShadowToast.getTextOfLatestToast())
        c.pause().stop().destroy()
    }

    @Test
    fun connectActivity_doubleBackWithinWindowExitsApp() {
        app.roomUrl = "https://ajdgsu.site:50820"
        val c = Robolectric.buildActivity(ConnectActivity::class.java).setup()
        val activity = c.get()
        activity.onBackPressedDispatcher.onBackPressed()
        assertFalse(activity.isFinishing)
        activity.onBackPressedDispatcher.onBackPressed()
        assertTrue(activity.isFinishing)
        assertNull(app.roomUrl)
        c.pause().stop().destroy()
    }

    @Test
    fun connectActivity_secondBackAfterTimeoutDoesNotExit() {
        val c = Robolectric.buildActivity(ConnectActivity::class.java).setup()
        val activity = c.get()
        activity.onBackPressedDispatcher.onBackPressed()
        assertFalse(activity.isFinishing)
        ShadowSystemClock.advanceBy(Duration.ofMillis(2_500L))
        activity.onBackPressedDispatcher.onBackPressed()
        assertFalse(activity.isFinishing)
        assertEquals(activity.getString(R.string.connect_back_exit_hint), ShadowToast.getTextOfLatestToast())
        c.pause().stop().destroy()
    }
}
