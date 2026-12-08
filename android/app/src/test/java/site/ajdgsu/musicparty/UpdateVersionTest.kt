package site.ajdgsu.musicparty

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateVersionTest {

    @Test
    fun newerMajorsPatchAndMinorWin() {
        assertTrue(Updater.isNewer("2.1.1", "2.1.0"))
        assertTrue(Updater.isNewer("2.2.0", "2.1.9"))
        assertTrue(Updater.isNewer("3.0.0", "2.99.99"))
    }

    @Test
    fun sameOrOlderLose() {
        assertFalse(Updater.isNewer("2.1.0", "2.1.0"))
        assertFalse(Updater.isNewer("2.0.9", "2.1.0"))
        assertFalse(Updater.isNewer("1.9.9", "2.0.0"))
    }

    @Test
    fun missingSegmentsCountAsZero() {
        assertFalse(Updater.isNewer("2.1", "2.1.0"))
        assertTrue(Updater.isNewer("2.1.1", "2.1"))
    }
}
