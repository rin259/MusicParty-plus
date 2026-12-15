package site.ajdgsu.musicparty

import android.app.Notification
import android.support.v4.media.session.PlaybackStateCompat
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MediaSessionManagerTest {
    private val manager = MediaSessionManager

    @After
    fun releaseSession() = manager.destroy()

    @Test
    fun progressUpdatesReuseNotificationAndIdleClearsControls() {
        manager.init(ApplicationProvider.getApplicationContext<App>())
        val actions = mutableListOf<String>()
        manager.onControl = { actions.add(it) }
        manager.update("""{"title":"Track", "duration":120, "position":1}""")
        val notification = manager.currentNotification()
        assertEquals("Track", notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        manager.update("""{"title":"Track", "duration":120, "position":6}""")
        assertSame(notification, manager.currentNotification())

        manager.control("play")
        manager.control("pause")
        manager.update("""{"title":"Track", "paused":true, "canNext":false}""")
        manager.control("pause")
        manager.control("next")
        manager.control("play")
        assertEquals(listOf("pause", "play"), actions)

        manager.update("""{"idle":true}""")
        manager.control("play")
        assertFalse(manager.hasTrack())
        assertEquals(listOf("pause", "play"), actions)
    }

    @Test
    fun pausedAndBufferingProgressDoesNotAdvance() {
        val paused = checkNotNull(MediaSessionManager.State.parse(JSONObject("""{"title":"Track", "paused":true, "position":18, "duration":12}""")))
        assertEquals(12_000L, paused.position)
        assertEquals(0f, paused.speed)
        val buffering = checkNotNull(MediaSessionManager.State.parse(JSONObject("""{"title":"Track", "buffering":true}""")))
        assertEquals(PlaybackStateCompat.STATE_BUFFERING, buffering.playback)
        assertEquals(0f, buffering.speed)
    }
}
