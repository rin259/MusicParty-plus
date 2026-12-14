package org.thornex.musicparty.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.stereotype.Component;
import org.thornex.musicparty.account.AccountHttp;
import org.thornex.musicparty.account.AccountService;
import org.thornex.musicparty.account.AccountSocket;
import org.springframework.web.socket.messaging.SessionConnectEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import org.thornex.musicparty.room.Room;
import org.thornex.musicparty.room.RoomRegistry;
import org.thornex.musicparty.room.RoomRuntime;
import org.thornex.musicparty.room.RoomSessions;

/**
 * WebSocket 连接生命周期：按房间创建/注销用户。
 */
@Component
@Slf4j
public class WebSocketEventListener {

    private final RoomRegistry roomRegistry;
    private final RoomSessions roomSessions;
    private final AccountService accounts;

    public WebSocketEventListener(RoomRegistry roomRegistry, RoomSessions roomSessions, AccountService accounts) {
        this.roomRegistry = roomRegistry;
        this.roomSessions = roomSessions;
        this.accounts = accounts;
    }

    @EventListener
    public void handleWebSocketConnectListener(SessionConnectEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String sessionId = accessor.getSessionId();

        String roomId = accessor.getFirstNativeHeader("room-id");
        if (roomId == null || roomId.isBlank()) roomId = roomSessions.roomOf(sessionId);
        if (roomId == null || roomId.isBlank()) roomId = Room.MAIN_ROOM_ID;

        String initialName = accessor.getFirstNativeHeader("user-name");
        if (initialName != null) {
            initialName = initialName.replaceAll("\\p{Cntrl}", "").strip();
            initialName = initialName.substring(0, Math.min(initialName.length(), 20));
        }
        var attributes = accessor.getSessionAttributes();
        String accountSession = attributes == null ? null : (String) attributes.get(AccountSocket.SESSION);
        var account = accountSession == null ? null : accounts.resolveId(accountSession);
        if (accountSession != null && account == null) return;
        String actor = attributes == null ? AccountHttp.guestIdentity(null) : (String) attributes.get(AccountSocket.GUEST);

        if (sessionId == null) return;
        try {
            RoomRuntime runtime = roomRegistry.getOrCreateRuntime(roomId);
            roomSessions.bind(sessionId, roomId);
            if (account == null) runtime.users().handleConnect(sessionId, actor, initialName);
            else runtime.users().connectAccount(sessionId, account.profile().id(), account.profile().name());
            runtime.player().broadcastOnlineUsers();
        } catch (RuntimeException error) {
            log.warn("Unable to register session {} in room {}: {}", sessionId, roomId, error.toString());
        }
    }

    @EventListener
    public void handleWebSocketDisconnectListener(SessionDisconnectEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String sessionId = accessor.getSessionId();
        if (sessionId == null) return;

        String roomId = roomSessions.roomOf(sessionId);
        try {
            RoomRuntime runtime = roomRegistry.runtimeQuietly(roomId);
            if (runtime != null) {
                runtime.users().disconnectUser(sessionId);
                runtime.player().broadcastOnlineUsers();
            }
        } catch (RuntimeException error) {
            log.warn("Unable to unregister session {} from room {}: {}", sessionId, roomId, error.toString());
        } finally {
            roomSessions.unbind(sessionId);
        }
    }
}
