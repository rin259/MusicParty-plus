package org.thornex.musicparty.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.dto.User;
import org.thornex.musicparty.service.api.IMusicApiService;
import org.thornex.musicparty.service.stream.LiveStreamService;
import org.springframework.context.ApplicationEventPublisher;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 控制指令冷却。
 *
 * <p>两条以前踩过的规矩：连点不能把基准一路往前推（否则永远冷却不好），
 * 不同动作之间不能互相挤占。</p>
 */
class ControlRateLimitTest {

    private MusicPlayerService player;

    private MusicPlayerService player(String session) {
        var props = new AppProperties();
        props.setNetease(new AppProperties.NeteaseApiConfig());
        props.setBilibili(new AppProperties.BilibiliApiConfig());
        var users = mock(UserService.class);
        when(users.getUser(session)).thenReturn(Optional.of(new User("alice", session, "Alice")));
        player = new MusicPlayerService(
                List.<IMusicApiService>of(),
                users,
                mock(LocalCacheService.class),
                mock(LiveStreamService.class),
                new MusicQueueManager(props),
                mock(ApplicationEventPublisher.class),
                props,
                "room");
        return player;
    }

    @AfterEach
    void tearDown() {
        if (player != null) player.shutdown();
    }

    @Test
    void repeatedPressesSoonNeverStarveTheCooldown() throws Exception {
        var p = player("s1");

        // 连续点 40 下、间隔 30ms，总跨度约 1.2s。间隔必须明显短于 1s 冷却，
        // 否则旧写法也能勉强放过——旧实现每下都会把基准推到当下，只有停手才过得去。
        int allowed = 0;
        long start = System.currentTimeMillis();
        for (int i = 0; i < 40; i++) {
            if (p.consumeControlQuota("s1", "pause")) allowed++;
            Thread.sleep(30);
        }
        long elapsed = System.currentTimeMillis() - start;

        // 1.2s 里至少该放行 2 次（起点与满 1s 后）。旧实现只会放行 1 次。
        assertThat(allowed)
                .as("连点 40 下（每 30ms）时放行次数应随冷却到期增长，而不是被连点饿死")
                .isGreaterThanOrEqualTo(2);
        assertThat(elapsed).isPositive();
    }

    @Test
    void differentActionsDoNotEatEachOthersQuota() {
        var p = player("s2");

        assertThat(p.consumeControlQuota("s2", "pause")).as("第一次暂停").isTrue();
        assertThat(p.consumeControlQuota("s2", "next")).as("紧接着下一首，另一条通道").isTrue();
        assertThat(p.consumeControlQuota("s2", "mode")).as("紧接着切模式，第三条通道").isTrue();
        assertThat(p.consumeControlQuota("s2", "pause")).as("同一通道立刻再按应被挡").isFalse();
    }

    @Test
    void systemCommandsBypassTheThrottle() {
        var p = player("s3");
        for (int i = 0; i < 5; i++) {
            assertThat(p.consumeControlQuota("SYSTEM", "pause")).isTrue();
        }
    }
}
