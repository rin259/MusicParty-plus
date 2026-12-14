package org.thornex.musicparty.room;

import org.springframework.stereotype.Component;
import org.springframework.scheduling.annotation.Scheduled;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * WebSocket 会话 -> 房间 的映射。
 *
 * <p>房间归属在 CONNECT 帧里确定（拦截器写入），之后所有 @MessageMapping 都从这里取，
 * 绝不相信客户端在消息体里自报的 roomId。
 */
@Component
public class RoomSessions {

    private final Map<String, String> sessionToRoom = new ConcurrentHashMap<>();
    private record AccountConnection(String session, String room, long ended) {}
    private final Map<String, AccountConnection> accountSessions = new ConcurrentHashMap<>();

    public void bind(String sessionId, String roomId) {
        if (sessionId == null) return;
        sessionToRoom.put(sessionId, roomId == null || roomId.isBlank() ? Room.MAIN_ROOM_ID : roomId);
    }

    public String roomOf(String sessionId) {
        if (sessionId == null) return Room.MAIN_ROOM_ID;
        return sessionToRoom.getOrDefault(sessionId, Room.MAIN_ROOM_ID);
    }

    public String boundRoom(String sessionId) { return sessionId == null ? null : sessionToRoom.get(sessionId); }

    public void bindAccount(String socket, String session) {
        if (socket != null) accountSessions.put(socket, new AccountConnection(session, boundRoom(socket), 0));
    }

    public String accountRoom(String socket, String session, long end) {
        var connection = socket == null ? null : accountSessions.get(socket);
        return connection != null && session.equals(connection.session()) && (connection.ended() == 0 || end <= connection.ended() + 2000)
                ? connection.room() : null;
    }

    @Scheduled(fixedDelay = 60_000)
    public void pruneDisconnected() {
        long cutoff = System.currentTimeMillis() - 180_000;
        accountSessions.values().removeIf(connection -> connection.ended() > 0 && connection.ended() < cutoff);
    }

    public void unbind(String sessionId) {
        if (sessionId != null) {
            accountSessions.computeIfPresent(sessionId, (key, connection) -> connection.ended() == 0
                    ? new AccountConnection(connection.session(), connection.room(), System.currentTimeMillis()) : connection);
            sessionToRoom.remove(sessionId);
        }
    }
}
