package site.ajdgsu.musicparty

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlNormalizerTest {

    @Test
    fun `bare host gets the chosen scheme`() {
        assertEquals("https://music.example.com", UrlNormalizer.normalize("music.example.com", "https://"))
        assertEquals("http://music.example.com", UrlNormalizer.normalize("music.example.com", "http://"))
    }

    @Test
    fun `port and path survive, trailing slash goes`() {
        assertEquals(
            "https://ajdgsu.site:50820",
            UrlNormalizer.normalize("  https://ajdgsu.site:50820/  ", "https://")
        )
        assertEquals(
            "http://192.168.31.24:18720/room/abc",
            UrlNormalizer.normalize("192.168.31.24:18720/room/abc", "http://")
        )
    }

    @Test
    fun `explicit scheme beats the selected one`() {
        assertEquals("https://a.example.com", UrlNormalizer.normalize("https://a.example.com", "http://"))
        assertEquals("http://a.example.com", UrlNormalizer.normalize("http://a.example.com", "https://"))
    }

    @Test
    fun `junk is rejected`() {
        assertNull(UrlNormalizer.normalize("", "https://"))
        assertNull(UrlNormalizer.normalize("   ", "https://"))
        assertNull(UrlNormalizer.normalize("abc 空白", "https://"))
        assertNull(UrlNormalizer.normalize("https://", "https://"))
    }

    @Test
    fun `private ranges are recognised`() {
        assertTrue(UrlNormalizer.isPrivate("192.168.1.7:18720"))
        assertTrue(UrlNormalizer.isPrivate("10.0.0.5"))
        assertTrue(UrlNormalizer.isPrivate("172.20.3.4"))
        assertTrue(UrlNormalizer.isPrivate("localhost:8080"))
        assertFalse(UrlNormalizer.isPrivate("ajdgsu.site"))
        assertFalse(UrlNormalizer.isPrivate("8.8.8.8"))
    }

    @Test
    fun `display strips the scheme`() {
        assertEquals("ajdgsu.site:50820", UrlNormalizer.display("https://ajdgsu.site:50820/"))
        assertEquals("192.168.1.7:18720", UrlNormalizer.display("http://192.168.1.7:18720"))
    }
}
