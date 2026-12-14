package org.thornex.musicparty.account;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.util.Arrays;

@Component
public class AccountHttp {
    public static final String GUEST = "mp_guest";
    private final AccountService accounts;

    public AccountHttp(AccountService accounts) { this.accounts = accounts; }

    public static String cookie(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        return cookies == null ? null : Arrays.stream(cookies).filter(cookie -> name.equals(cookie.getName()))
                .map(Cookie::getValue).findFirst().orElse(null);
    }

    public AccountService.Session session(HttpServletRequest request, boolean touch) {
        return accounts.resolve(cookie(request, AccountService.COOKIE), touch);
    }

    public AccountService.Session require(HttpServletRequest request, boolean touch) {
        var session = session(request, touch);
        if (session == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请登录账号");
        return session;
    }

    public static boolean sameOrigin(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin == null) return true;
        try {
            URI uri = URI.create(origin);
            if (uri.getHost() == null || uri.getUserInfo() != null || !uri.getRawPath().isEmpty()
                    || uri.getRawQuery() != null || uri.getRawFragment() != null) return false;
            String configured = System.getenv("BASE_URL");
            if (configured != null) {
                URI base = URI.create(configured);
                if (uri.getScheme().equals(base.getScheme()) && uri.getRawAuthority().equalsIgnoreCase(base.getRawAuthority())) return true;
            }
            return request.getScheme().equals(uri.getScheme()) && uri.getRawAuthority().equalsIgnoreCase(request.getHeader("Host"));
        } catch (IllegalArgumentException invalid) { return false; }
    }

    public static void protect(HttpServletRequest request) {
        String site = request.getHeader("Sec-Fetch-Site");
        if (!"1".equals(request.getHeader("X-MusicParty-Intent")) || !sameOrigin(request)
                || (site != null && !"same-origin".equals(site) && !"none".equals(site))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "请求来源不受信任");
        }
    }

    static ResponseCookie responseCookie(HttpServletRequest request, String name, String secret, long seconds) {
        // Public reverse proxies terminate TLS. Only loopback HTTP development uses plain cookies.
        String host = request.getServerName();
        boolean loopback = "localhost".equals(host) || "127.0.0.1".equals(host) || "[::1]".equals(host);
        boolean secure = request.isSecure() || !loopback;
        return ResponseCookie.from(name, secret).path("/").httpOnly(true).secure(secure).sameSite("Lax").maxAge(seconds).build();
    }

    public static String guestIdentity(String secret) {
        return secret != null && secret.matches("[A-Za-z0-9_-]{43}")
                ? "guest-" + AccountSecrets.digest(secret) : "guest-" + AccountSecrets.token(16);
    }
}
