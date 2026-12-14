package org.thornex.musicparty.account;

import org.springframework.context.event.EventListener;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class AccountSocket implements HandshakeInterceptor {
    public static final String SESSION = "mp.account.session";
    public static final String GUEST = "mp.guest.actor";
    private static final String OWNER = "mp.account.actor";
    private final AccountHttp http;
    private final AccountService accounts;
    private final Map<String, WebSocketSession> sockets = new ConcurrentHashMap<>();

    public AccountSocket(AccountHttp http, AccountService accounts) {
        this.http = http;
        this.accounts = accounts;
    }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler handler, Map<String, Object> attributes) {
        if (!(request instanceof ServletServerHttpRequest servlet) || !AccountHttp.sameOrigin(servlet.getServletRequest())) return false;
        var httpRequest = servlet.getServletRequest();
        var session = http.session(httpRequest, false);
        if (session != null) {
            attributes.put(SESSION, session.id());
            attributes.put(OWNER, session.profile().id());
        }
        attributes.put(GUEST, AccountHttp.guestIdentity(AccountHttp.cookie(httpRequest, AccountHttp.GUEST)));
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler handler, Exception failure) {}

    public WebSocketHandler decorate(WebSocketHandler handler) {
        return new WebSocketHandlerDecorator(handler) {
            @Override
            public void afterConnectionEstablished(WebSocketSession socket) throws Exception {
                if (socket.getAttributes().containsKey(SESSION)) sockets.put(socket.getId(), socket);
                try { super.afterConnectionEstablished(socket); }
                catch (Exception failure) { sockets.remove(socket.getId()); throw failure; }
            }

            @Override
            public void afterConnectionClosed(WebSocketSession socket, CloseStatus status) throws Exception {
                sockets.remove(socket.getId());
                super.afterConnectionClosed(socket, status);
            }
        };
    }

    @EventListener
    public void revoked(AccountService.Revoked event) {
        sockets.values().forEach(socket -> {
            String id = (String) socket.getAttributes().get(SESSION);
            if (event.accountId().equals(socket.getAttributes().get(OWNER)) && !id.equals(event.keepId())
                    && (event.sessionId() == null || id.equals(event.sessionId()))) close(socket);
        });
    }

    @Scheduled(fixedDelay = 60_000)
    public void closeExpired() {
        sockets.values().forEach(socket -> {
            if (accounts.resolveId((String) socket.getAttributes().get(SESSION)) == null) close(socket);
        });
    }

    private void close(WebSocketSession socket) {
        try { socket.close(new CloseStatus(4001, "ACCOUNT_SESSION_ENDED")); }
        catch (IOException ignored) { /* the inbound interceptor still rejects the revoked identity */ }
    }
}
