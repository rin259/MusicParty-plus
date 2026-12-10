package org.thornex.musicparty.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.reactive.function.client.WebClient;
import org.thornex.musicparty.config.AppProperties;
import reactor.core.publisher.Mono;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Clock;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * AMLL-TTML-DB 索引缓存与 TTML 拉取服务。
 *
 * <p>定期异步缓存 {@code metadata/raw-lyrics-index.jsonl} 中收录的网易云曲目 ID 集合并落盘至
 * {@code data/lyric-catalogs/amll-index.json}；查询未命中索引的曲目在内存中 O(1) 跳过，
 * 不产生无意义的 GitHub Raw / CDN 404 外网请求。
 */
@Service
@Slf4j
public class AmllTtmlDbService {

    static final String INDEX_CACHE_FILE = "amll-index.json";
    private static final Duration INDEX_FETCH_TIMEOUT = Duration.ofSeconds(25);
    private static final Duration TTML_FETCH_TIMEOUT = Duration.ofSeconds(10);
    private static final Pattern NUMERIC_ID = Pattern.compile("^[0-9]{1,20}$");

    private final WebClient webClient;
    private final ObjectMapper objectMapper;
    private final AppProperties.LyricsConfig config;
    private final Clock clock;

    private final AtomicBoolean refreshing = new AtomicBoolean(false);
    private volatile long lastFailureAt = 0L;
    private volatile IndexSnapshot snapshot = IndexSnapshot.empty();

    @Autowired
    public AmllTtmlDbService(WebClient webClient, ObjectMapper objectMapper, AppProperties appProperties) {
        this(webClient, objectMapper, appProperties != null ? appProperties.getLyrics() : null, Clock.systemUTC());
    }

    AmllTtmlDbService(WebClient webClient, ObjectMapper objectMapper, AppProperties.LyricsConfig config, Clock clock) {
        this.webClient = webClient;
        this.objectMapper = objectMapper;
        this.config = config != null ? config : new AppProperties.LyricsConfig();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @PostConstruct
    public void init() {
        loadFromDisk();
    }

    @Scheduled(
            fixedDelayString = "${app.music-api.lyrics.refresh-check-ms:3600000}",
            initialDelayString = "${app.music-api.lyrics.initial-delay-ms:5000}"
    )
    public void scheduledRefresh() {
        if (!config.isAmllEnabled() || !config.isAutoRefresh()) {
            return;
        }
        refreshIfStale();
    }

    public void refreshIfStale() {
        if (!config.isAmllEnabled()) {
            return;
        }
        IndexSnapshot snap = this.snapshot;
        long now = clock.millis();
        long intervalMs = Math.max(1L, config.getRefreshIntervalHours()) * 3_600_000L;
        long backoffMs = Math.max(1L, config.getFailureBackoffMinutes()) * 60_000L;
        if (lastFailureAt > 0 && now - lastFailureAt < backoffMs) {
            return;
        }
        if (snap.ncmIds().isEmpty() || snap.updatedAt() <= 0 || now - snap.updatedAt() >= intervalMs) {
            refreshIndex();
        }
    }

    public boolean refreshIndex() {
        if (!config.isAmllEnabled() || !refreshing.compareAndSet(false, true)) {
            return false;
        }
        try {
            Set<String> ids = fetchAndParseIndex(config.getAmllIndexUrl());
            if (ids.isEmpty() && StringUtils.hasText(config.getAmllFallbackIndexUrl())) {
                ids = fetchAndParseIndex(config.getAmllFallbackIndexUrl());
            }
            if (ids.isEmpty()) {
                lastFailureAt = clock.millis();
                log.warn("AMLL index refresh returned empty list; keeping previous cache ({} IDs)",
                        snapshot.ncmIds().size());
                return false;
            }
            long now = clock.millis();
            PersistedIndex persisted = new PersistedIndex(now, ids.stream().sorted().toList());
            this.snapshot = new IndexSnapshot(now, Set.copyOf(ids), true);
            this.lastFailureAt = 0L;
            writeCacheFile(persisted);
            log.info("Refreshed AMLL-TTML-DB index: {} ncmMusicIds", ids.size());
            return true;
        } catch (Exception e) {
            lastFailureAt = clock.millis();
            log.warn("Failed to refresh AMLL-TTML-DB index: {}", e.getMessage());
            return false;
        } finally {
            refreshing.set(false);
        }
    }

    /**
     * 按平台和曲目 ID 拉取 AMLL TTML 原文。目前支持网易云数字 ID。
     * 内存索引就绪且不包含该 ID 时直接在 O(1) 返回 empty；冷启动尚未就绪时可回退直查。
     */
    public Mono<String> fetchTtml(String platform, String musicId) {
        if (!config.isAmllEnabled() || !StringUtils.hasText(platform) || !StringUtils.hasText(musicId)) {
            return Mono.empty();
        }
        if (!"netease".equalsIgnoreCase(platform.trim())) {
            return Mono.empty();
        }
        String trimmedId = musicId.trim();
        if (!NUMERIC_ID.matcher(trimmedId).matches()) {
            return Mono.empty();
        }

        IndexSnapshot snap = this.snapshot;
        if (snap.ready() && !snap.ncmIds().contains(trimmedId)) {
            return Mono.empty();
        }
        if (!snap.ready() && config.isAutoRefresh()) {
            CompletableFuture.runAsync(this::refreshIfStale);
        }

        String primaryUrl = buildTtmlUrl(config.getAmllNcmTtmlUrlTemplate(), trimmedId);
        String fallbackUrl = buildTtmlUrl(config.getAmllNcmFallbackTtmlUrlTemplate(), trimmedId);

        return fetchSingleTtml(primaryUrl)
                .flatMap(outcome -> {
                    if (outcome.ttml() != null) {
                        return Mono.just(outcome.ttml());
                    }
                    if (outcome.definitiveNotFound() || !StringUtils.hasText(fallbackUrl) || fallbackUrl.equals(primaryUrl)) {
                        return Mono.empty();
                    }
                    return fetchSingleTtml(fallbackUrl)
                            .flatMap(fb -> fb.ttml() != null ? Mono.just(fb.ttml()) : Mono.empty());
                });
    }

    private Mono<FetchOutcome> fetchSingleTtml(String url) {
        if (!StringUtils.hasText(url)) {
            return Mono.just(FetchOutcome.ERROR);
        }
        return webClient.get()
                .uri(url)
                .exchangeToMono(response -> {
                    HttpStatusCode status = response.statusCode();
                    if (status.is2xxSuccessful()) {
                        return response.bodyToMono(String.class)
                                .defaultIfEmpty("")
                                .map(body -> isValidTtml(body) ? FetchOutcome.hit(body) : FetchOutcome.ERROR);
                    }
                    if (status == HttpStatus.NOT_FOUND) {
                        return response.releaseBody().thenReturn(FetchOutcome.NOT_FOUND);
                    }
                    return response.releaseBody().thenReturn(FetchOutcome.ERROR);
                })
                .timeout(TTML_FETCH_TIMEOUT)
                .onErrorReturn(FetchOutcome.ERROR);
    }

    private Set<String> fetchAndParseIndex(String url) {
        if (!StringUtils.hasText(url)) {
            return Set.of();
        }
        try {
            String body = webClient.get()
                    .uri(url)
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(INDEX_FETCH_TIMEOUT)
                    .block();
            return parseIndexJsonl(body);
        } catch (Exception e) {
            log.debug("Failed to fetch AMLL index from {}: {}", url, e.getMessage());
            return Set.of();
        }
    }

    Set<String> parseIndexJsonl(String raw) {
        if (!StringUtils.hasText(raw)) {
            return Set.of();
        }
        Set<String> ids = new HashSet<>();
        for (String line : raw.split("\\R")) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            try {
                JsonNode root = objectMapper.readTree(trimmed);
                JsonNode metadata = root.path("metadata");
                if (!metadata.isArray()) continue;
                for (JsonNode pair : metadata) {
                    if (!pair.isArray() || pair.size() < 2) continue;
                    String key = pair.get(0).asText("");
                    if (!"ncmMusicId".equals(key)) continue;
                    JsonNode values = pair.get(1);
                    if (!values.isArray()) continue;
                    for (JsonNode valueNode : values) {
                        String id = valueNode.asText("").trim();
                        if (NUMERIC_ID.matcher(id).matches()) {
                            ids.add(id);
                        }
                    }
                }
            } catch (Exception ignored) {
                // Skip malformed index line without failing the whole catalog
            }
        }
        return Set.copyOf(ids);
    }

    private void loadFromDisk() {
        try {
            Path file = cacheDir().resolve(INDEX_CACHE_FILE);
            if (!Files.isRegularFile(file)) {
                return;
            }
            PersistedIndex persisted = objectMapper.readValue(file.toFile(), PersistedIndex.class);
            if (persisted != null && persisted.ncmIds() != null && !persisted.ncmIds().isEmpty()) {
                this.snapshot = new IndexSnapshot(persisted.updatedAt(), Set.copyOf(persisted.ncmIds()), true);
                log.info("Loaded AMLL-TTML-DB index cache from disk: {} ncmMusicIds", snapshot.ncmIds().size());
            }
        } catch (Exception e) {
            log.warn("Failed to load AMLL-TTML-DB index cache: {}", e.getMessage());
        }
    }

    private void writeCacheFile(PersistedIndex payload) {
        try {
            Path dir = cacheDir();
            Files.createDirectories(dir);
            Path target = dir.resolve(INDEX_CACHE_FILE);
            Path tmp = dir.resolve(INDEX_CACHE_FILE + ".tmp");
            objectMapper.writeValue(tmp.toFile(), payload);
            try {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            log.warn("Failed to persist AMLL-TTML-DB index cache: {}", e.getMessage());
        }
    }

    private Path cacheDir() {
        String raw = config.getCacheDir();
        return Path.of(StringUtils.hasText(raw) ? raw : "data/lyric-catalogs");
    }

    private static String buildTtmlUrl(String template, String id) {
        if (!StringUtils.hasText(template)) {
            return "";
        }
        return template.replace("{id}", id);
    }

    private static boolean isValidTtml(String body) {
        if (!StringUtils.hasText(body)) {
            return false;
        }
        String lower = body.toLowerCase(Locale.ROOT);
        return lower.contains("<tt") && lower.contains("<p");
    }

    IndexSnapshot currentSnapshot() {
        return snapshot;
    }

    record PersistedIndex(long updatedAt, List<String> ncmIds) {}

    record IndexSnapshot(long updatedAt, Set<String> ncmIds, boolean ready) {
        static IndexSnapshot empty() {
            return new IndexSnapshot(0L, Set.of(), false);
        }
    }

    private record FetchOutcome(String ttml, boolean definitiveNotFound) {
        static final FetchOutcome NOT_FOUND = new FetchOutcome(null, true);
        static final FetchOutcome ERROR = new FetchOutcome(null, false);

        static FetchOutcome hit(String body) {
            return new FetchOutcome(body, false);
        }
    }
}
