package org.thornex.musicparty.account;

import org.springframework.stereotype.Component;
import org.thornex.musicparty.room.RoomPersistenceService;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;

@Component
public class AccountDatabase {
    private final String url;

    public AccountDatabase(RoomPersistenceService persistence) throws IOException {
        Path directory = persistence.dataDir().toPath().resolve("accounts");
        if (directory.getFileSystem().supportedFileAttributeViews().contains("posix")) {
            Files.createDirectories(directory, java.nio.file.attribute.PosixFilePermissions.asFileAttribute(
                    java.nio.file.attribute.PosixFilePermissions.fromString("rwx------")));
        } else {
            Files.createDirectories(directory);
        }
        url = "jdbc:sqlite:" + directory.resolve("musicparty.sqlite").toAbsolutePath();
        try (Connection db = open(); Statement sql = db.createStatement()) {
            sql.execute("PRAGMA journal_mode=WAL");
            sql.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS account (
                      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
                      password TEXT NOT NULL, recovery TEXT NOT NULL, recording_since INTEGER NOT NULL DEFAULT 0,
                      history_epoch INTEGER NOT NULL DEFAULT 0)
                    """);
            sql.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS account_session (
                      id TEXT PRIMARY KEY, secret TEXT NOT NULL UNIQUE,
                      account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
                      device TEXT NOT NULL, started INTEGER NOT NULL, seen INTEGER NOT NULL, expires INTEGER NOT NULL)
                    """);
            sql.executeUpdate("CREATE INDEX IF NOT EXISTS sessions_by_account ON account_session(account_id)");
            sql.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS listen_segment (
                      account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
                      id TEXT NOT NULL, playback TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
                      source TEXT NOT NULL, track TEXT NOT NULL, title TEXT NOT NULL,
                      artists TEXT NOT NULL, duration INTEGER NOT NULL, room TEXT NOT NULL,
                      PRIMARY KEY(account_id, id))
                    """);
            sql.executeUpdate("CREATE INDEX IF NOT EXISTS listens_by_time ON listen_segment(account_id, start)");
            sql.executeUpdate("CREATE INDEX IF NOT EXISTS listens_by_play ON listen_segment(account_id, playback)");
            sql.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS deleted_listen (
                      account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
                      playback TEXT NOT NULL, PRIMARY KEY(account_id, playback))
                    """);
            sql.executeUpdate("""
                    CREATE TABLE IF NOT EXISTS room_claim (
                      room TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL)
                    """);
        } catch (SQLException failure) {
            throw new IllegalStateException("Could not initialize account storage", failure);
        }
    }

    Connection open() throws SQLException {
        Connection db = DriverManager.getConnection(url);
        try (Statement setup = db.createStatement()) {
            setup.execute("PRAGMA foreign_keys=ON");
            setup.execute("PRAGMA busy_timeout=5000");
        } catch (SQLException failure) {
            db.close();
            throw failure;
        }
        return db;
    }

    static PreparedStatement statement(Connection db, String query, Object... values) throws SQLException {
        PreparedStatement sql = db.prepareStatement(query);
        for (int index = 0; index < values.length; index++) sql.setObject(index + 1, values[index]);
        return sql;
    }

    static int update(Connection db, String query, Object... values) throws SQLException {
        try (PreparedStatement sql = statement(db, query, values)) { return sql.executeUpdate(); }
    }

    <T> T read(Work<T> work) {
        try (Connection db = open()) { return work.run(db); }
        catch (SQLException failure) { throw new IllegalStateException("Account storage unavailable", failure); }
    }

    synchronized <T> T write(Work<T> work) {
        return read(db -> {
            db.setAutoCommit(false);
            try {
                T result = work.run(db);
                db.commit();
                return result;
            } catch (SQLException | RuntimeException failure) {
                db.rollback();
                throw failure;
            }
        });
    }

    @FunctionalInterface
    interface Work<T> { T run(Connection db) throws SQLException; }
}
