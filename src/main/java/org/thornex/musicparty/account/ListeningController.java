package org.thornex.musicparty.account;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.thornex.musicparty.room.RoomRegistry;
import org.thornex.musicparty.room.RoomSessions;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

import static org.thornex.musicparty.account.AccountDatabase.statement;
import static org.thornex.musicparty.account.AccountDatabase.update;

@RestController
@RequestMapping("/api/account/listening")
public class ListeningController {
    private final AccountDatabase database;
    private final AccountHttp http;
    private final RoomRegistry rooms;
    private final RoomSessions sessions;

    public ListeningController(AccountDatabase database, AccountHttp http, RoomRegistry rooms, RoomSessions sessions) {
        this.database = database;
        this.http = http;
        this.rooms = rooms;
        this.sessions = sessions;
    }

    record Sample(String id, String socket, String playback, long start, long end, long elapsed, long advanced) {}
    record Batch(long epoch, String accountId, List<Sample> samples) {}
    record Segment(String playback, long start, long end, String source, String track, String title, String artists,
                   long duration, String room) {}
    record Play(String playback, long at, long milliseconds, String source, String track, String title, String artists,
                String room, boolean counted) {}
    record Rank(String label, String detail, long milliseconds, int count) {}
    record Summary(long milliseconds, int plays, int tracks, Map<LocalDate, Long> days, List<Rank> songs,
                   List<Rank> artists, List<Play> history, boolean more, int historyTotal) {}

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void record(@RequestBody Batch batch, HttpServletRequest request) {
        AccountHttp.protect(request);
        var session = http.require(request, false);
        if (batch.samples() == null || batch.samples().size() > 32) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var profile = session.profile();
        if (!profile.id().equals(batch.accountId()) || profile.recordingSince() == 0 || profile.historyEpoch() != batch.epoch()) return;
        long now = System.currentTimeMillis();
        database.write(db -> {
            for (Sample sample : batch.samples()) {
                if (sample == null || sample.id() == null || !sample.id().matches("[a-f0-9-]{36}") || sample.playback() == null
                        || sample.start() < Math.max(profile.recordingSince(), now - 180_000) || sample.end() > now + 3000
                        || sample.elapsed() < 1000 || sample.elapsed() > 30_000 || sample.end() - sample.start() != sample.elapsed()
                        || sample.advanced() < sample.elapsed() / 2 || sample.advanced() > sample.elapsed() * 2) continue;
                String room = sessions.accountRoom(sample.socket(), session.id(), sample.end());
                var runtime = rooms.runtimeQuietly(room);
                var track = runtime == null ? null : runtime.player().listenTrack(sample.playback(), now);
                if (track == null || sample.start() < track.started() - 1500) continue;
                var music = track.music();
                String artists = music.artists() == null ? "" : String.join(" / ", music.artists());
                update(db, """
                        INSERT OR IGNORE INTO listen_segment(account_id,id,playback,start,end,source,track,title,artists,duration,room)
                        SELECT ?,?,?,?,?,?,?,?,?,?,?
                        WHERE EXISTS(SELECT 1 FROM account WHERE id=? AND recording_since>0 AND history_epoch=?)
                          AND EXISTS(SELECT 1 FROM account_session WHERE id=?)
                          AND NOT EXISTS(SELECT 1 FROM deleted_listen WHERE account_id=? AND playback=?)
                        """, profile.id(), sample.id(), sample.playback(), sample.start(), sample.end(), music.platform(), music.id(),
                        music.name(), artists, music.duration(), room, profile.id(), batch.epoch(), session.id(), profile.id(), sample.playback());
            }
            return null;
        });
    }

    @GetMapping
    Summary summary(@RequestParam(defaultValue = "30") int days, @RequestParam(defaultValue = "UTC") String zone,
                    @RequestParam(defaultValue = "") String query, @RequestParam(required = false) LocalDate date,
                    @RequestParam(defaultValue = "time") String order, @RequestParam(defaultValue = "0") int offset,
                    @RequestParam(defaultValue = "50") int limit,
                    HttpServletRequest request, HttpServletResponse response) {
        String account = http.require(request, true).profile().id();
        ZoneId timezone = zone(zone);
        long since = since(days, date, timezone);
        long until = date == null ? Long.MAX_VALUE : date.plusDays(1).atStartOfDay(timezone).toInstant().toEpochMilli();
        response.setHeader("Cache-Control", "no-store");
        return summarize(segments(account, since, until), since, until, timezone, query, order,
                Math.max(0, offset), Math.clamp(limit, 1, 50));
    }

    @GetMapping("/export")
    List<Play> export(HttpServletRequest request, HttpServletResponse response) {
        String account = http.require(request, true).profile().id();
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Disposition", "attachment; filename=musicparty-listening.json");
        return summarize(segments(account, 0, Long.MAX_VALUE), 0, Long.MAX_VALUE,
                ZoneId.of("UTC"), "", "time", 0, Integer.MAX_VALUE).history();
    }

    @DeleteMapping({"", "/{playback}"})
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void erase(@PathVariable(required = false) String playback, HttpServletRequest request) {
        AccountHttp.protect(request);
        String id = http.require(request, true).profile().id();
        database.write(db -> {
            if (playback == null) {
                update(db, "UPDATE account SET history_epoch=history_epoch+1, recording_since="
                        + "CASE WHEN recording_since>0 THEN ? ELSE 0 END WHERE id=?", System.currentTimeMillis(), id);
                update(db, "DELETE FROM listen_segment WHERE account_id=?", id);
                update(db, "DELETE FROM deleted_listen WHERE account_id=?", id);
            } else {
                int removed = update(db, "DELETE FROM listen_segment WHERE account_id=? AND playback=?", id, playback);
                if (removed > 0) update(db, "INSERT OR IGNORE INTO deleted_listen VALUES (?,?)", id, playback);
            }
            return null;
        });
    }

    private List<Segment> segments(String id, long since, long until) {
        return database.read(db -> {
            List<Segment> segments = new ArrayList<>();
            try (var sql = statement(db, "SELECT * FROM listen_segment WHERE account_id=? AND end>? AND start<? ORDER BY start,end,id",
                    id, since, until); var result = sql.executeQuery()) {
                while (result.next()) segments.add(new Segment(result.getString("playback"), result.getLong("start"), result.getLong("end"),
                        result.getString("source"), result.getString("track"), result.getString("title"), result.getString("artists"),
                        result.getLong("duration"), result.getString("room")));
            }
            return segments;
        });
    }

    private record Accumulated(Segment first, long duration) {}

    static Summary summarize(List<Segment> segments, long since, long until, ZoneId timezone, String query,
                             String order, int offset, int limit) {
        var byPlay = new HashMap<String, Accumulated>();
        var trend = new TreeMap<LocalDate, Long>();
        long total = 0, through = since;
        for (Segment segment : segments) {
            long start = Math.max(through, segment.start());
            long end = Math.min(until, segment.end());
            if (end <= start) continue;
            long amount = end - start;
            through = end;
            total += amount;
            byPlay.merge(segment.playback(), new Accumulated(segment, amount),
                    (old, next) -> new Accumulated(old.first(), old.duration() + next.duration()));
            while (start < end) {
                LocalDate day = Instant.ofEpochMilli(start).atZone(timezone).toLocalDate();
                long boundary = Math.min(end, day.plusDays(1).atStartOfDay(timezone).toInstant().toEpochMilli());
                trend.merge(day, boundary - start, Long::sum);
                start = boundary;
            }
        }

        var songs = new HashMap<String, Rank>();
        var artists = new HashMap<String, Rank>();
        var history = new ArrayList<Play>();
        String needle = query.strip().toLowerCase(Locale.ROOT);
        int count = 0;
        for (var record : byPlay.values()) {
            var track = record.first();
            long threshold = track.duration() > 0 ? Math.min(30_000, (track.duration() + 1) / 2) : 30_000;
            boolean counted = record.duration() >= threshold;
            if (counted) count++;
            add(songs, track.source() + ":" + track.track(), track.title(), track.artists(), record.duration(), counted);
            for (String artist : new LinkedHashSet<>(Arrays.asList(track.artists().split(" / ")))) {
                if (!artist.isBlank()) add(artists, artist, artist, "", record.duration(), counted);
            }
            if (record.duration() >= 5000 && (track.title() + " " + track.artists()).toLowerCase(Locale.ROOT).contains(needle)) {
                history.add(new Play(track.playback(), Math.max(since, track.start()), record.duration(), track.source(), track.track(),
                        track.title(), track.artists(), track.room(), counted));
            }
        }
        history.sort(Comparator.comparingLong(Play::at).reversed().thenComparing(Play::playback));
        int from = Math.min(offset, history.size());
        int end = from + Math.min(limit, history.size() - from);
        Comparator<Rank> ranking = ("count".equals(order) ? Comparator.comparingInt(Rank::count) : Comparator.comparingLong(Rank::milliseconds))
                .reversed().thenComparing(Rank::label);
        return new Summary(total, count, songs.size(), trend, songs.values().stream().sorted(ranking).limit(10).toList(),
                artists.values().stream().sorted(ranking).limit(10).toList(), history.subList(from, end),
                end < history.size(), history.size());
    }

    private static void add(Map<String, Rank> ranks, String key, String title, String detail, long time, boolean count) {
        ranks.merge(key, new Rank(title, detail, time, count ? 1 : 0),
                (old, next) -> new Rank(title, detail, old.milliseconds() + time, old.count() + next.count()));
    }

    private static long since(int days, LocalDate date, ZoneId zone) {
        if (date != null) return date.atStartOfDay(zone).toInstant().toEpochMilli();
        if (days == 0) return 0;
        return LocalDate.now(zone).minusDays(Math.clamp(days, 1, 90) - 1L).atStartOfDay(zone).toInstant().toEpochMilli();
    }

    private static ZoneId zone(String zone) {
        try { return ZoneId.of(zone); }
        catch (java.time.DateTimeException invalid) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "时区无效"); }
    }
}
