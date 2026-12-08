// File Path: src\main\java\org\thornex\musicparty\controller\AuthController.java

package org.thornex.musicparty.controller;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.event.RuntimeConfigChangedEvent;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    // 使用 AtomicReference 保证线程安全
    // null 表示未初始化（需要 Setup）
    // "" (空字符串) 表示已初始化，但不需要密码
    // "xxx" 表示已初始化，且有密码
    private final AtomicReference<String> roomPassword = new AtomicReference<>(null);
    private final String adminPassword;
    private final AppProperties.AuthConfig authConfig;
    private final ApplicationEventPublisher eventPublisher;

    // IP限流记录
    private final ConcurrentHashMap<String, FailedAttempt> ipAttempts = new ConcurrentHashMap<>();

    private static class FailedAttempt {
        int count;
        Instant firstAttemptTime;
        Instant blockedUntil;

        FailedAttempt() {
            this.count = 1;
            this.firstAttemptTime = Instant.now();
        }
    }

    public AuthController(AppProperties appProperties, ApplicationEventPublisher eventPublisher) {
        // 从配置中获取管理员密码
        this.adminPassword = appProperties.getAdminPassword();
        this.authConfig = appProperties.getAuth();
        this.eventPublisher = eventPublisher;
    }

    public void resetRoomPassword() {
        roomPassword.set(null); // 恢复到未初始化状态
        publishRuntimeConfigChanged();
    }

    // 🟢 新增：管理员强制设置密码
    public void forceSetPassword(String newPassword) {
        // 无论当前状态如何，强制覆写
        // 如果传入 null，视为 "" (无密码)
        roomPassword.set(newPassword == null ? "" : newPassword);
        publishRuntimeConfigChanged();
    }

    public void restoreRoomPassword(boolean initialized, String password) {
        roomPassword.set(initialized ? (password == null ? "" : password) : null);
    }

    /**
     * 检查房间状态
     * isSetup: 是否已经完成了初始化设置
     * hasProtection: 是否开启了密码保护
     */
    @GetMapping("/status")
    public ResponseEntity<Map<String, Boolean>> getStatus() {
        String current = roomPassword.get();
        boolean isSetup = current != null;
        // 只有当已设置且密码不为空时，才算有保护
        boolean hasProtection = isSetup && !current.isEmpty();

        return ResponseEntity.ok(Map.of(
                "isSetup", isSetup,
                "hasProtection", hasProtection
        ));
    }

    /**
     * 设置密码 (只有当前未设置密码时才允许)
     * 允许设置为空字符串，代表不需要密码
     */
    @PostMapping("/setup")
    public synchronized ResponseEntity<?> setupPassword(@RequestBody Map<String, String> body) {
        // 如果已经设置过密码，禁止再次设置（防止并发重置）
        if (roomPassword.get() != null) {
            return ResponseEntity.status(403).body("Password already set");
        }

        // 获取密码，如果是 null 则视为空字符串
        String newPassword = body.getOrDefault("password", "");

        // 保存（可能是空字符串）
        roomPassword.set(newPassword);
        publishRuntimeConfigChanged();
        return ResponseEntity.ok(Map.of("message", "Password set successfully"));
    }

    /**
     * 验证密码
     */
    @PostMapping("/verify")
    public ResponseEntity<?> verifyPassword(@RequestBody Map<String, String> body, HttpServletRequest request) {
        String clientIp = getClientIp(request);

        // 检查限流。被挡期间只回 429、不再记失败，并带上剩余秒数：
        // 原先调用方把它当普通 401，无限重试又都计入，解除时间被越推越远。
        if (authConfig.isRateLimitEnabled() && isBlocked(clientIp)) {
            long retry = kvRetrySeconds(clientIp);
            return ResponseEntity.status(429)
                    .header("Retry-After", String.valueOf(retry))
                    .body(Map.of("valid", false, "retryAfter", retry, "message", "尝试次数过多，请稍后再试"));
        }

        String inputPassword = body.getOrDefault("password", "");
        String currentPassword = roomPassword.get();

        // 1. 如果还没初始化，理论上应该去 setup，但暂时允许通过
        if (currentPassword == null) {
            return ResponseEntity.ok(Map.of("valid", true));
        }

        // 2. 如果是无密码模式（空字符串），直接通过
        if (currentPassword.isEmpty()) {
            return ResponseEntity.ok(Map.of("valid", true));
        }

        // 3. 如果输入的是管理员密码，直接通过 (万能钥匙)
        if (adminPassword != null && adminPassword.equals(inputPassword)) {
            clearAttempts(clientIp);
            return ResponseEntity.ok(Map.of("valid", true));
        }

        // 3. 比对密码
        if (currentPassword.equals(inputPassword)) {
            clearAttempts(clientIp);
            return ResponseEntity.ok(Map.of("valid", true));
        } else {
            recordFailure(clientIp);
            return ResponseEntity.status(401).body(Map.of("valid", false));
        }
    }

    private void recordFailure(String ip) {
        if (!authConfig.isRateLimitEnabled()) return;

        ipAttempts.compute(ip, (k, attempt) -> {
            Instant now = Instant.now();
            if (attempt == null) {
                return new FailedAttempt();
            }

            // 检查窗口是否已过，如果过了，重置
            if (now.isAfter(attempt.firstAttemptTime.plusSeconds(authConfig.getWindowSeconds()))) {
                return new FailedAttempt();
            }

            // 增加计数
            attempt.count++;
            
            // 检查是否达到封锁阈值
            if (attempt.count >= authConfig.getMaxAttempts()) {
                attempt.blockedUntil = now.plusSeconds(authConfig.getBlockDurationSeconds());
            }
            return attempt;
        });
    }

    private void clearAttempts(String ip) {
        ipAttempts.remove(ip);
    }

    private boolean isBlocked(String ip) {
        FailedAttempt attempt = ipAttempts.get(ip);
        if (attempt == null) return false;
        
        if (attempt.blockedUntil != null) {
            if (Instant.now().isBefore(attempt.blockedUntil)) {
                return true;
            } else {
                // 封锁时间已过，移除记录
                ipAttempts.remove(ip);
                return false;
            }
        }
        return false;
    }

    /** 距解封的秒数；无记录返回 0。 */
    private long kvRetrySeconds(String ip) {
        FailedAttempt a = ipAttempts.get(ip);
        if (a == null || a.blockedUntil == null) return 0;
        long left = Duration.between(Instant.now(), a.blockedUntil).getSeconds();
        return Math.max(0, left);
    }

    private String getClientIp(HttpServletRequest request) {
        String xfHeader = request.getHeader("X-Forwarded-For");
        if (xfHeader == null) {
            return request.getRemoteAddr();
        }
        return xfHeader.split(",")[0];
    }

    public String getRawPassword() {
        return roomPassword.get();
    }

    private void publishRuntimeConfigChanged() {
        eventPublisher.publishEvent(new RuntimeConfigChangedEvent(this));
    }
}
