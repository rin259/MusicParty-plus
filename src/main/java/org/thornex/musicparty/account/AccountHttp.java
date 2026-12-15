package org.thornex.musicparty.account;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.stream.Stream;

@Component
public class AccountHttp {
    public static final String GUEST = "mp_guest";
    private static final List<URI> TRUSTED_ORIGINS = trustedOrigins(System.getenv("BASE_URL"),
            System.getenv("ACCOUNT_TRUSTED_ORIGINS"));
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
        return sameOrigin(request, TRUSTED_ORIGINS);
    }

    static List<URI> trustedOrigins(String baseUrl, String additionalOrigins) {
        return Stream.concat(Stream.ofNullable(baseUrl),
                        Stream.ofNullable(additionalOrigins).flatMap(value -> Arrays.stream(value.split(","))))
                .map(AccountHttp::parseHttpOrigin)
                .filter(Objects::nonNull)
                .toList();
    }

    private static URI parseHttpOrigin(String value) {
        try {
            URI uri = URI.create(value.strip());
            if (uri.getHost() != null && uri.getUserInfo() == null
                    && ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))) return uri;
        } catch (IllegalArgumentException invalid) { /* malformed entries do not grant access */ }
        return null;
    }

    static boolean sameOrigin(HttpServletRequest request, List<URI> trustedOrigins) {
        String origin = request.getHeader("Origin");
        if (origin == null) return true;
        URI uri = parseHttpOrigin(origin);
        if (uri == null || !uri.getRawPath().isEmpty() || uri.getRawQuery() != null || uri.getRawFragment() != null) return false;
        if (trustedOrigins.stream().anyMatch(trusted -> trusted.getScheme().equalsIgnoreCase(uri.getScheme())
                && trusted.getRawAuthority().equalsIgnoreCase(uri.getRawAuthority()))) return true;
        return request.getScheme().equalsIgnoreCase(uri.getScheme()) && uri.getRawAuthority().equalsIgnoreCase(request.getHeader("Host"));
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
