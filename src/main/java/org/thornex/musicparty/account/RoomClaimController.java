package org.thornex.musicparty.account;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.room.Room;
import org.thornex.musicparty.room.RoomRegistry;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.List;

import static org.thornex.musicparty.account.AccountDatabase.statement;
import static org.thornex.musicparty.account.AccountDatabase.update;

@RestController
public class RoomClaimController {
    private final AccountDatabase database;
    private final RoomRegistry rooms;
    private final AccountHttp http;
    private final String adminPassword;

    public RoomClaimController(AccountDatabase database, RoomRegistry rooms, AccountHttp http, AppProperties properties) {
        this.database = database;
        this.rooms = rooms;
        this.http = http;
        this.adminPassword = properties.getAdminPassword();
    }

    record LegacyRoom(String id, String name) {}
    record Claim(String code) {}
    record Ticket(String code, long expires) {}

    @GetMapping("/api/admin/legacy-rooms")
    List<LegacyRoom> legacy(HttpServletRequest request, HttpServletResponse response) {
        admin(request);
        response.setHeader("Cache-Control", "no-store");
        return rooms.listAll().stream().filter(RoomClaimController::legacy)
                .map(room -> new LegacyRoom(room.id(), room.name())).toList();
    }

    @PostMapping("/api/admin/legacy-rooms/{id}/claim")
    Ticket issue(@PathVariable String id, HttpServletRequest request, HttpServletResponse response) {
        AccountHttp.protect(request);
        admin(request);
        Room room = rooms.get(id);
        if (!legacy(room)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "这个房间无法认领");
        String code = AccountSecrets.token(24);
        long expires = System.currentTimeMillis() + Duration.ofHours(24).toMillis();
        database.write(db -> update(db, "INSERT INTO room_claim VALUES (?,?,?) ON CONFLICT(room) DO UPDATE SET code=excluded.code, expires=excluded.expires",
                id, AccountSecrets.digest(code), expires));
        response.setHeader("Cache-Control", "no-store");
        return new Ticket(code, expires);
    }

    @PostMapping("/api/account/claim-room")
    LegacyRoom claim(@RequestBody Claim body, HttpServletRequest request) {
        AccountHttp.protect(request);
        var session = http.require(request, true);
        if (body.code() == null || !body.code().matches("[A-Za-z0-9_-]{32}")) throw invalidClaim();
        return database.write(db -> {
            String id;
            try (var sql = statement(db, "SELECT room FROM room_claim WHERE code=? AND expires>?",
                    AccountSecrets.digest(body.code()), System.currentTimeMillis()); var result = sql.executeQuery()) {
                if (!result.next()) throw invalidClaim();
                id = result.getString("room");
            }
            rooms.claimLegacyRoom(id, session.profile().id());
            update(db, "DELETE FROM room_claim WHERE room=?", id);
            return new LegacyRoom(id, rooms.require(id).name());
        });
    }

    private static boolean legacy(Room room) {
        return room != null && !room.isMain() && (room.ownerDeviceId() == null || !room.ownerDeviceId().startsWith("acct-"));
    }

    private void admin(HttpServletRequest request) {
        String supplied = request.getHeader("X-Admin-Password");
        if (supplied == null || adminPassword == null || adminPassword.isBlank() || !MessageDigest.isEqual(
                supplied.getBytes(StandardCharsets.UTF_8), adminPassword.getBytes(StandardCharsets.UTF_8))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "需要站务权限");
        }
    }

    private static ResponseStatusException invalidClaim() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "认领码无效或已过期");
    }
}
