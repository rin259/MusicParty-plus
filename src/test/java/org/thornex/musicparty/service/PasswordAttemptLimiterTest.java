package org.thornex.musicparty.service;

import org.junit.jupiter.api.Test;
import org.thornex.musicparty.config.AppProperties;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 限流语义。三条都要钉住：
 * 冷却期内继续点不能延长冷却；到期后从完整额度重来；成功才清零。
 */
class PasswordAttemptLimiterTest {

    private AppProperties props(int max, int window, int block) {
        AppProperties p = mock(AppProperties.class);
        AppProperties.AuthConfig cfg = new AppProperties.AuthConfig();
        cfg.setRateLimitEnabled(true);
        cfg.setMaxAttempts(max);
        cfg.setWindowSeconds(window);
        cfg.setBlockDurationSeconds(block);
        when(p.getAuth()).thenReturn(cfg);
        return p;
    }

    @Test
    void blockedAttemptsDoNotExtendTheCooldown() {
        PasswordAttemptLimiter limiter = new PasswordAttemptLimiter(props(3, 60, 30));
        limiter.recordFailure("ip");
        limiter.recordFailure("ip");
        limiter.recordFailure("ip");

        long first = limiter.blockedSeconds("ip");
        assertThat(first).isBetween(29L, 30L);

        // 冷却期内连按 20 次，剩余秒数只会变少，不会变大
        for (int i = 0; i < 20; i++) {
            assertThat(limiter.blockedSeconds("ip")).isLessThanOrEqualTo(first);
            assertThat(limiter.failureCount("ip")).isEqualTo(3);
        }
    }

    @Test
    void expiredCooldownGivesTheFullQuotaBack() {
        PasswordAttemptLimiter limiter = new PasswordAttemptLimiter(props(3, 60, 1));
        limiter.recordFailure("ip");
        limiter.recordFailure("ip");
        limiter.recordFailure("ip");
        assertThat(limiter.blockedSeconds("ip")).isPositive();

        // 冷却已过（1 秒），再来一次失败也只是第 1 次，不该立刻又封
        sleep(1200);
        assertThat(limiter.blockedSeconds("ip")).isZero();
        limiter.recordFailure("ip");
        assertThat(limiter.failureCount("ip")).isEqualTo(1);
        assertThat(limiter.blockedSeconds("ip")).isZero();

        limiter.recordFailure("ip");
        assertThat(limiter.blockedSeconds("ip")).isZero();
        limiter.recordFailure("ip");
        assertThat(limiter.blockedSeconds("ip")).isPositive();
    }

    @Test
    void successClearsEverything() {
        PasswordAttemptLimiter limiter = new PasswordAttemptLimiter(props(3, 60, 30));
        limiter.recordFailure("ip");
        limiter.recordFailure("ip");
        limiter.clear("ip");
        assertThat(limiter.failureCount("ip")).isZero();
        assertThat(limiter.blockedSeconds("ip")).isZero();
    }

    @Test
    void keysAreIsolated() {
        PasswordAttemptLimiter limiter = new PasswordAttemptLimiter(props(1, 60, 30));
        limiter.recordFailure("room:a");
        assertThat(limiter.blockedSeconds("room:a")).isPositive();
        assertThat(limiter.blockedSeconds("room:b")).isZero();
    }

    @Test
    void failureWindowRollsForwardAfterExpiry() {
        PasswordAttemptLimiter limiter = new PasswordAttemptLimiter(props(5, 1, 30));
        limiter.recordFailure("ip");
        limiter.recordFailure("ip");
        assertThat(limiter.failureCount("ip")).isEqualTo(2);
        sleep(1200);
        // 窗口已过，计数从 1 开始
        limiter.recordFailure("ip");
        assertThat(limiter.failureCount("ip")).isEqualTo(1);
    }

    private void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
