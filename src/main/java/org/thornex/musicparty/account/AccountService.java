package org.thornex.musicparty.account;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.thornex.musicparty.account.AccountDatabase.statement;
import static org.thornex.musicparty.account.AccountDatabase.update;

@Service
public class AccountService {
    public static final String COOKIE = "mp_session";
    public static final long MAX_AGE = Duration.ofDays(30).toSeconds();
    private static final long IDLE = Duration.ofDays(14).toMillis();
    private static final long SHARED = Duration.ofHours(12).toMillis();
    private static final long TOUCH = Duration.ofMinutes(5).toMillis();

    private final AccountDatabase database;
    private final ApplicationEventPublisher events;
    private final String dummyHash = AccountSecrets.createHash(AccountSecrets.token(32), "");

    public AccountService(AccountDatabase database, ApplicationEventPublisher events) {
        this.database = database;
        this.events = events;
    }

    public record Profile(String id, String username, String name, long recordingSince, long historyEpoch) {}
    public record Session(String id, Profile profile, long started, long seen, long expires) {}
    public record Device(String id, String name, long started, long seen, boolean current) {}
    record Login(String secret, String recoveryCode) {}
    public record Revoked(String accountId, String sessionId, String keepId) {}
    private record Credential(Profile profile, String password, String recovery) {}

    Login register(String input, String name, String password, String device, boolean remember, Session previous) {
        String username = AccountSecrets.username(input);
        String nickname = AccountSecrets.displayName(name, username);
        String hash = AccountSecrets.createHash(password, username);
        String recovery = AccountSecrets.token(24);
        String id = "acct-" + UUID.randomUUID();
        Login result = database.write(db -> {
            if (update(db, "INSERT OR IGNORE INTO account(id,username,name,password,recovery) VALUES (?,?,?,?,?)",
                    id, username, nickname, hash, AccountSecrets.digest(recovery)) == 0) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "这个账号名已被使用");
            }
            removePrevious(db, previous);
            return issue(db, id, device, remember, recovery);
        });
        notifyPrevious(previous);
        return result;
    }

    Login login(String input, String password, String device, boolean remember, Session previous) {
        String username = AccountSecrets.username(input);
        Credential credential = database.read(db -> credential(db, username));
        if (!AccountSecrets.matches(password, credential == null ? dummyHash : credential.password()) || credential == null) {
            throw invalidCredentials();
        }
        Login result = database.write(db -> {
            Credential current = credential(db, username);
            if (current == null || !current.password().equals(credential.password())) throw invalidCredentials();
            removePrevious(db, previous);
            return issue(db, current.profile().id(), device, remember, null);
        });
        notifyPrevious(previous);
        return result;
    }

    Login recover(String input, String code, String password, String device, Session previous) {
        String username = AccountSecrets.username(input);
        if (code == null || !code.matches("[A-Za-z0-9_-]{32}")) throw invalidCredentials();
        String codeHash = AccountSecrets.digest(code);
        Credential credential = database.read(db -> credential(db, username));
        if (credential == null || !java.security.MessageDigest.isEqual(codeHash.getBytes(java.nio.charset.StandardCharsets.US_ASCII),
                credential.recovery().getBytes(java.nio.charset.StandardCharsets.US_ASCII))) throw invalidCredentials();
        String hash = AccountSecrets.createHash(password, username);
        String nextCode = AccountSecrets.token(24);
        String id = credential.profile().id();
        Login result = database.write(db -> {
            if (update(db, "UPDATE account SET password=?, recovery=? WHERE id=? AND recovery=?", hash,
                    AccountSecrets.digest(nextCode), id, codeHash) != 1) throw invalidCredentials();
            update(db, "DELETE FROM account_session WHERE account_id=?", id);
            removePrevious(db, previous);
            return issue(db, id, device, true, nextCode);
        });
        events.publishEvent(new Revoked(id, null, null));
        notifyPrevious(previous);
        return result;
    }

    Login changePassword(Session session, String current, String password, String device) {
        Credential credential = database.read(db -> credential(db, session.profile().username()));
        if (credential == null || !AccountSecrets.matches(current, credential.password())) throw invalidCredentials();
        String hash = AccountSecrets.createHash(password, session.profile().username());
        String id = session.profile().id();
        boolean remember = session.expires() - session.started() > SHARED;
        Login result = database.write(db -> {
            if (update(db, "UPDATE account SET password=? WHERE id=? AND password=? AND EXISTS "
                    + "(SELECT 1 FROM account_session WHERE id=?)", hash, id, credential.password(), session.id()) != 1) {
                throw invalidCredentials();
            }
            update(db, "DELETE FROM account_session WHERE account_id=?", id);
            return issue(db, id, device, remember, null);
        });
        events.publishEvent(new Revoked(id, null, null));
        return result;
    }

    private Login issue(Connection db, String account, String device, boolean remember, String recovery) throws SQLException {
        long now = System.currentTimeMillis();
        String secret = AccountSecrets.token(32);
        update(db, "INSERT INTO account_session VALUES (?,?,?,?,?,?,?)", UUID.randomUUID().toString(),
                AccountSecrets.digest(secret), account, device, now, now, now + (remember ? MAX_AGE * 1000 : SHARED));
        return new Login(secret, recovery);
    }

    private static void removePrevious(Connection db, Session previous) throws SQLException {
        if (previous != null) update(db, "DELETE FROM account_session WHERE id=?", previous.id());
    }

    private void notifyPrevious(Session previous) {
        if (previous != null) events.publishEvent(new Revoked(previous.profile().id(), previous.id(), null));
    }

    private Credential credential(Connection db, String username) throws SQLException {
        try (var sql = statement(db, "SELECT * FROM account WHERE username=?", username); var result = sql.executeQuery()) {
            return result.next() ? new Credential(profile(result), result.getString("password"), result.getString("recovery")) : null;
        }
    }

    private static Profile profile(ResultSet result) throws SQLException {
        return new Profile(result.getString("id"), result.getString("username"), result.getString("name"),
                result.getLong("recording_since"), result.getLong("history_epoch"));
    }

    public Session resolve(String secret, boolean touch) {
        if (secret == null || !secret.matches("[A-Za-z0-9_-]{43}")) return null;
        return resolveColumn("s.secret", AccountSecrets.digest(secret), touch);
    }

    public Session resolveId(String id) { return resolveColumn("s.id", id, false); }

    private Session resolveColumn(String column, String value, boolean touch) {
        long now = System.currentTimeMillis();
        Session session = database.read(db -> {
            try (var sql = statement(db, "SELECT a.*, s.id AS sid, s.started, s.seen, s.expires FROM account_session s "
                    + "JOIN account a ON a.id=s.account_id WHERE " + column + "=? AND s.expires>? AND s.seen>?",
                    value, now, now - IDLE); var result = sql.executeQuery()) {
                return result.next() ? new Session(result.getString("sid"), profile(result), result.getLong("started"),
                        result.getLong("seen"), result.getLong("expires")) : null;
            }
        });
        if (touch && session != null && now - session.seen() >= TOUCH) {
            database.write(db -> update(db, "UPDATE account_session SET seen=? WHERE id=? AND seen<?", now, session.id(), now - TOUCH));
        }
        return session;
    }

    List<Device> devices(Session session) {
        long now = System.currentTimeMillis();
        return database.read(db -> {
            List<Device> list = new ArrayList<>();
            try (var sql = statement(db, "SELECT * FROM account_session WHERE account_id=? AND expires>? AND seen>? ORDER BY seen DESC",
                    session.profile().id(), now, now - IDLE); var result = sql.executeQuery()) {
                while (result.next()) {
                    String id = result.getString("id");
                    list.add(new Device(id, result.getString("device"), result.getLong("started"), result.getLong("seen"), id.equals(session.id())));
                }
            }
            return list;
        });
    }

    void revoke(Session session, String id, boolean others) {
        String account = session.profile().id();
        database.write(db -> update(db, others ? "DELETE FROM account_session WHERE account_id=? AND id<>?"
                : "DELETE FROM account_session WHERE account_id=? AND id=?", account, id));
        events.publishEvent(new Revoked(account, others ? null : id, others ? id : null));
    }

    void rename(Session session, String name) {
        String display = AccountSecrets.displayName(name, session.profile().username());
        database.write(db -> update(db, "UPDATE account SET name=? WHERE id=?", display, session.profile().id()));
    }

    void recording(Session session, boolean enabled) {
        database.write(db -> update(db, "UPDATE account SET recording_since=?, history_epoch=history_epoch+1 "
                + "WHERE id=? AND (recording_since>0)<>?", enabled ? System.currentTimeMillis() : 0,
                session.profile().id(), enabled ? 1 : 0));
    }

    @Scheduled(fixedDelay = 3_600_000)
    void purgeExpired() {
        long now = System.currentTimeMillis();
        database.write(db -> {
            update(db, "DELETE FROM room_claim WHERE expires<=?", now);
            return update(db, "DELETE FROM account_session WHERE expires<=? OR seen<=?", now, now - IDLE);
        });
    }

    static ResponseStatusException invalidCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "账号或凭证不正确");
    }
}
