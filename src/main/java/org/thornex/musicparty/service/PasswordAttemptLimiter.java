package org.thornex.musicparty.service;

import org.springframework.stereotype.Service;
import org.thornex.musicparty.config.AppProperties;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 密码尝试限流。
 *
 * <p>语义是「冷却期内一律不再计数」，钉死三条：</p>
 * <ul>
 *   <li>被封期间的请求只回剩余秒数，绝不延长冷却，也绝不清零冷却；</li>
 *   <li>冷却到期时整条记录作废，用户重新拿到完整额度（原先前一次失败会立刻再封一次）；</li>
 *   <li>成功才清除整条记录。</li>
 * </ul>
 *
 * <p>按 key 隔离：主房间用 IP，其它房间用 roomId，免得一个人试错把所有房间一起锁死。</p>
 */
@Service
public class PasswordAttemptLimiter {

    /** 一次失败序列。窗口内累计到阈值才封，窗口过期即重来。 */
    private static final class Attempt {
        int count;
        Instant firstFailureAt;
        Instant blockedUntil;
    }

    private final AppProperties.AuthConfig config;
    private final ConcurrentHashMap<String, Attempt> attempts = new ConcurrentHashMap<>();

    public PasswordAttemptLimiter(AppProperties appProperties) {
        this.config = appProperties.getAuth();
    }

    /**
     * 冷却还剩多少秒；0 表示可以尝试（并且已顺手清掉过期记录）。
     */
    public long blockedSeconds(String key) {
        if (!config.isRateLimitEnabled()) return 0;
        Attempt attempt = attempts.get(key);
        if (attempt == null || attempt.blockedUntil == null) return 0;

        Instant now = Instant.now();
        if (now.isBefore(attempt.blockedUntil)) {
            long left = Duration.between(now, attempt.blockedUntil).getSeconds();
            return Math.max(1, left); // 不足一秒也报 1，别让调用方以为能立刻重试
        }

        // 冷却结束：整条作废，下一次失败从 1 重新数
        attempts.remove(key);
        return 0;
    }

    /** 记一次失败；冷却期内调用不会重复计数。 */
    public void recordFailure(String key) {
        if (!config.isRateLimitEnabled()) return;

        Instant now = Instant.now();
        attempts.compute(key, (k, attempt) -> {
            // 冷却期内不计数，也不准延长
            if (attempt != null && attempt.blockedUntil != null) {
                if (now.isBefore(attempt.blockedUntil)) return attempt;
                attempt = null; // 冷却已过，重新开始
            }

            if (attempt == null || now.isAfter(attempt.firstFailureAt.plusSeconds(config.getWindowSeconds()))) {
                Attempt fresh = new Attempt();
                fresh.count = 1;
                fresh.firstFailureAt = now;
                if (fresh.count >= config.getMaxAttempts()) {
                    fresh.blockedUntil = now.plusSeconds(config.getBlockDurationSeconds());
                }
                return fresh;
            }

            attempt.count++;
            if (attempt.count >= config.getMaxAttempts()) {
                attempt.blockedUntil = now.plusSeconds(config.getBlockDurationSeconds());
            }
            return attempt;
        });
    }

    /** 验证通过：清空该 key 的失败记录。 */
    public void clear(String key) {
        attempts.remove(key);
    }

    /** 仅供测试。 */
    public int failureCount(String key) {
        Attempt attempt = attempts.get(key);
        return attempt == null ? 0 : attempt.count;
    }
}
