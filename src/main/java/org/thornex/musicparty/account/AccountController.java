package org.thornex.musicparty.account;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.thornex.musicparty.service.PasswordAttemptLimiter;

import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;

@RestController
@RequestMapping("/api/account")
public class AccountController {
    private final AccountService accounts;
    private final AccountHttp http;
    private final PasswordAttemptLimiter limiter;
    private final Semaphore hashing = new Semaphore(4);

    public AccountController(AccountService accounts, AccountHttp http, PasswordAttemptLimiter limiter) {
        this.accounts = accounts;
        this.http = http;
        this.limiter = limiter;
    }

    record State(AccountService.Profile account, String sessionId, long expires, String recoveryCode) {}
    record Credentials(String username, String name, String password, String code, Boolean remember) {}
    record Password(String current, String password) {}
    record Name(String name) {}
    record Recording(boolean enabled) {}

    @GetMapping
    State state(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        if (AccountHttp.cookie(request, AccountHttp.GUEST) == null) {
            cookie(request, response, AccountHttp.GUEST, AccountSecrets.token(32), 31_536_000);
        }
        return state(http.session(request, true), null);
    }

    @PostMapping("/{mode:register|login|recover}")
    State authenticate(@PathVariable String mode, @RequestBody Credentials body, HttpServletRequest request,
                       HttpServletResponse response) {
        AccountHttp.protect(request);
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        var previous = http.session(request, false);
        boolean remember = !Boolean.FALSE.equals(body.remember());
        String device = device(request);
        var login = limited(request, mode, () -> switch (mode) {
            case "register" -> accounts.register(body.username(), body.name(), body.password(), device, remember, previous);
            case "recover" -> accounts.recover(body.username(), body.code(), body.password(), device, previous);
            default -> accounts.login(body.username(), body.password(), device, remember, previous);
        });
        return login(request, response, login);
    }

    @PutMapping("/password")
    State password(@RequestBody Password body, HttpServletRequest request, HttpServletResponse response) {
        AccountHttp.protect(request);
        var session = http.require(request, true);
        return login(request, response, limited(request, "password", () ->
                accounts.changePassword(session, body.current(), body.password(), device(request))));
    }

    @PatchMapping("/profile")
    State rename(@RequestBody Name body, HttpServletRequest request, HttpServletResponse response) {
        AccountHttp.protect(request);
        accounts.rename(http.require(request, true), body.name());
        return state(request, response);
    }

    @PutMapping("/recording")
    State recording(@RequestBody Recording body, HttpServletRequest request, HttpServletResponse response) {
        AccountHttp.protect(request);
        accounts.recording(http.require(request, true), body.enabled());
        return state(request, response);
    }

    @GetMapping("/devices")
    List<AccountService.Device> devices(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        return accounts.devices(http.require(request, true));
    }

    @DeleteMapping("/devices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(@PathVariable String id, HttpServletRequest request, HttpServletResponse response) {
        AccountHttp.protect(request);
        var session = http.require(request, true);
        boolean others = "others".equals(id);
        String target = others || "current".equals(id) ? session.id() : id;
        accounts.revoke(session, target, others);
        if (!others && session.id().equals(target)) cookie(request, response, AccountService.COOKIE, "", 0);
    }

    private <T> T limited(HttpServletRequest request, String operation, Supplier<T> action) {
        String key = "account:" + operation + ":" + request.getRemoteAddr();
        if (limiter.blockedSeconds(key) > 0 || !hashing.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "操作太频繁，请稍后重试");
        }
        try {
            // Registration and recovery also cost resources when successful.
            boolean countAny = "register".equals(operation) || "recover".equals(operation);
            if (countAny) limiter.recordFailure(key);
            try {
                T result = action.get();
                if (!countAny) limiter.clear(key);
                return result;
            } catch (ResponseStatusException failure) {
                if (!countAny) limiter.recordFailure(key);
                throw failure;
            }
        } finally { hashing.release(); }
    }

    private State login(HttpServletRequest request, HttpServletResponse response, AccountService.Login login) {
        var session = accounts.resolve(login.secret(), false);
        cookie(request, response, AccountService.COOKIE, login.secret(),
                session.expires() - session.started() < AccountService.MAX_AGE * 1000 ? -1 : AccountService.MAX_AGE);
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        return state(session, login.recoveryCode());
    }

    private State state(AccountService.Session session, String recovery) {
        return session == null ? new State(null, null, 0, null)
                : new State(session.profile(), session.id(), session.expires(), recovery);
    }

    private static void cookie(HttpServletRequest request, HttpServletResponse response, String name, String value, long seconds) {
        response.addHeader(HttpHeaders.SET_COOKIE, AccountHttp.responseCookie(request, name, value, seconds).toString());
    }

    private static String device(HttpServletRequest request) {
        String agent = request.getHeader("User-Agent");
        if (agent == null) return "浏览器";
        if (agent.contains("Android")) return agent.contains("; wv") ? "MusicParty · Android" : "Android 浏览器";
        if (agent.contains("iPhone") || agent.contains("iPad")) return "iPhone / iPad";
        if (agent.contains("Windows")) return "Windows 浏览器";
        if (agent.contains("Macintosh")) return "Mac 浏览器";
        return "浏览器";
    }
}
