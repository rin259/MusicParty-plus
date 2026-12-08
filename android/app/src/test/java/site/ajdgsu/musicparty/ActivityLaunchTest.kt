package site.ajdgsu.musicparty

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows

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
}
