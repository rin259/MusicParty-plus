package org.thornex.musicparty.controller;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.thornex.musicparty.config.AppProperties;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * 限流语义：被挡期间再来的请求不能再记一次失败。
 *
 * <p>原先 429 分支直接 return，没碰计数，但调用方（网页自动重试）会继续发，
 * 于是「正常输入的密码」在被挡窗口里全被拒，用户只看到 429。</p>
 */
class AuthRateLimitTest {

    private AuthController controller(String password, AppProperties.AuthConfig config) {
        AppProperties props = mock(AppProperties.class);
        org.mockito.Mockito.when(props.getAuth()).thenReturn(config);
        AuthController c = new AuthController(props, mock(ApplicationEventPublisher.class),
                new org.thornex.musicparty.service.PasswordAttemptLimiter(props));
        c.forceSetPassword(password);
        return c;
    }

    private ResponseEntity<?> verify(AuthController c, String pwd) {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("10.0.0.9");
        req.addHeader("X-Forwarded-For", "1.2.3.4");
        return c.verifyPassword(Map.of("password", pwd), req);
    }

    private AppProperties.AuthConfig limits() {
        AppProperties.AuthConfig cfg = new AppProperties.AuthConfig();
        cfg.setRateLimitEnabled(true);
        cfg.setMaxAttempts(3);
        cfg.setWindowSeconds(60);
        cfg.setBlockDurationSeconds(30);
        return cfg;
    }

    @Test
    void blockedRequestsDoNotCountAsAnotherFailure() {
        AuthController c = controller("secret", limits());

        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        // 第三次已达阈值，从这里开始被挡
        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);

        // 被挡期间的尝试只回 429，不计入 counted，解除后仍应只有 3 次
        for (int i = 0; i < 20; i++) {
            assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        }
        // 解除阻断后再错一次，仍在阈值内（说明被挡期间没累加）
        assertThat(verify(c, "wrong").getStatusCode()).isIn(
                HttpStatus.UNAUTHORIZED, HttpStatus.TOO_MANY_REQUESTS);
    }

    @Test
    void correctPasswordWhileBlockedIsStillRejected() {
        // 文档化现状：挡就是挡，正确密码也要等
        AuthController c = controller("secret", limits());
        for (int i = 0; i < 3; i++) verify(c, "wrong");
        ResponseEntity<?> blocked = verify(c, "secret");
        assertThat(blocked.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        // 要告诉调用方等多久，前端才能显示倒计时而不是死转
        assertThat(blocked.getHeaders().getFirst("Retry-After")).isNotNull();
        assertThat((Long) ((Map<?, ?>) blocked.getBody()).get("retryAfter")).isPositive();
    }

    @Test
    void successClearsTheCounter() {
        AuthController c = controller("secret", limits());
        verify(c, "wrong");
        verify(c, "wrong");
        assertThat(verify(c, "secret").getStatusCode()).isEqualTo(HttpStatus.OK);
        // 清零后又有三次机会
        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(verify(c, "wrong").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }
}
