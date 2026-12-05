package org.thornex.musicparty.service;

import org.junit.jupiter.api.Test;
import java.lang.reflect.Method;
import static org.assertj.core.api.Assertions.assertThat;

/** 续传要认得出「还是同一份文件」，即使签名地址里的时间戳变了。 */
class ResumeKeyTest {

    private static String key(String url) throws Exception {
        Method m = LocalCacheService.class.getDeclaredMethod("resumeKey", String.class);
        m.setAccessible(true);
        return (String) m.invoke(null, url);
    }

    @Test
    void timestampSegmentIsIgnoredButTheFileIdentityIsKept() throws Exception {
        String a = "http://m701.music.126.net/20261205215905/a51d5fa0/jdymusic/obj/wo3Dl/84642692684/";
        String b = "http://m701.music.126.net/20261205221510/a51d5fa0/jdymusic/obj/wo3Dl/84642692684/";
        assertThat(key(a)).isEqualTo(key(b));
    }

    @Test
    void differentFilesAreNotConfused() throws Exception {
        String a = "http://m701.music.126.net/20261205215905/a51d5fa0/jdymusic/obj/x/111/";
        String b = "http://m701.music.126.net/20261205215905/a51d5fa0/jdymusic/obj/x/222/";
        assertThat(key(a)).isNotEqualTo(key(b));
    }

    @Test
    void httpAndHttpsAreTheSameFile() throws Exception {
        assertThat(key("http://h/20261205215905/p/f"))
                .isEqualTo(key("https://h/20261205215905/p/f"));
    }
}
