package org.thornex.musicparty.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.dto.FontMatchResult;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 在线字体目录缓存与匹配服务。
 *
 * <p>每日至多从上游刷新一次 {@code fonts.loli.net}（Google Fonts 目录）与 {@code ZeoSeven Fonts}
 * 索引文件并落盘至 {@code data/font-catalogs/}；运行期匹配完全在内存中 O(1) 完成，
 * 不在用户请求链路中访问上游，也不代理字体文件，最大程度节省服务器带宽。
 */
@Service
@Slf4j
public class FontCatalogService {

    static final String LOLI_CACHE_FILE = "loli-fonts.json";
    static final String ZEOSEVEN_CACHE_FILE = "zeoseven-fonts.json";
    private static final Duration UPSTREAM_TIMEOUT = Duration.ofSeconds(20);
    private static final Pattern SAFE_ZEOSEVEN_ID = Pattern.compile("^[a-zA-Z0-9_-]{1,32}$");
    private static final Pattern LEADING_WEIGHT = Pattern.compile("^(\\d{3})");
    private static final int[] PREFERRED_BOLD_WEIGHTS = {700, 600, 800, 500, 900};

    private final WebClient webClient;
    private final ObjectMapper objectMapper;
    private final AppProperties.FontsConfig config;
    private final Clock clock;

    private final AtomicBoolean refreshingLoli = new AtomicBoolean(false);
    private final AtomicBoolean refreshingZsft = new AtomicBoolean(false);
    private volatile long lastLoliFailureAt = 0L;
    private volatile long lastZsftFailureAt = 0L;

    private volatile LoliCatalog loliCatalog = LoliCatalog.empty();
    private volatile ZeoSevenCatalog zsftCatalog = ZeoSevenCatalog.empty();
    private volatile CatalogSnapshot snapshot = CatalogSnapshot.empty();

    @Autowired
    public FontCatalogService(WebClient webClient, ObjectMapper objectMapper, AppProperties appProperties) {
        this(webClient, objectMapper, appProperties.getFonts(), Clock.systemUTC());
    }

    FontCatalogService(WebClient webClient, ObjectMapper objectMapper, AppProperties.FontsConfig config, Clock clock) {
        this.webClient = webClient;
        this.objectMapper = objectMapper;
        this.config = config != null ? config : new AppProperties.FontsConfig();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @PostConstruct
    public void init() {
        loadFromDisk();
    }

    @Scheduled(
            fixedDelayString = "${app.music-api.fonts.refresh-check-ms:3600000}",
            initialDelayString = "${app.music-api.fonts.initial-delay-ms:5000}"
    )
    public void scheduledRefresh() {
        if (!config.isAutoRefresh()) {
            return;
        }
        refreshIfStale();
    }

    /** 检查本地缓存是否过期（超过 24h 或为空），过期则拉取更新。 */
    public void refreshIfStale() {
        long now = clock.millis();
        long intervalMs = Math.max(1L, config.getRefreshIntervalHours()) * 3_600_000L;
        long backoffMs = Math.max(1L, config.getFailureBackoffMinutes()) * 60_000L;

        if (isStale(loliCatalog.updatedAt(), loliCatalog.entries().isEmpty(), now, intervalMs, lastLoliFailureAt, backoffMs)) {
            refreshLoli();
        }
        if (isStale(zsftCatalog.updatedAt(), zsftCatalog.entries().isEmpty(), now, intervalMs, lastZsftFailureAt, backoffMs)) {
            refreshZeoSeven();
        }
    }

    private static boolean isStale(long updatedAt, boolean empty, long now, long intervalMs, long lastFailureAt, long backoffMs) {
        if (lastFailureAt > 0 && now - lastFailureAt < backoffMs) {
            return false;
        }
        return empty || updatedAt <= 0 || now - updatedAt >= intervalMs;
    }

    /**
     * 按服务端优先级 {@code fonts.loli.net > zeoseven} 在内存索引中匹配字体名。
     * 绝不在请求线程中同步访问上游。
     */
    public FontMatchResult match(String rawName) {
        CatalogSnapshot snap = this.snapshot;
        if (!snap.ready() && config.isAutoRefresh()) {
            CompletableFuture.runAsync(this::refreshIfStale);
        }
        if (rawName == null) {
            return FontMatchResult.notFound(snap.ready(), snap.version());
        }
        String trimmed = rawName.trim().replaceAll("\\s+", " ");
        if (trimmed.isEmpty() || trimmed.length() > 80) {
            return FontMatchResult.notFound(snap.ready(), snap.version());
        }

        String exact = exactKey(trimmed);
        String compact = compactKey(trimmed);

        // 1. fonts.loli.net (Google Fonts) 优先
        LoliFontEntry loli = snap.loliExact().get(exact);
        if (loli == null && !compact.isEmpty()) {
            loli = snap.loliCompact().get(compact);
        }
        if (loli != null) {
            return new FontMatchResult(
                    true,
                    "loli",
                    null,
                    loli.family(),
                    loli.family(),
                    "css",
                    buildLoliCssUrl(loli),
                    snap.ready(),
                    snap.version()
            );
        }

        // 2. ZeoSeven Fonts 次之
        ZeoSevenFontEntry zsft = snap.zsftExactName().get(exact);
        if (zsft == null) {
            zsft = snap.zsftExactNick().get(exact);
        }
        if (zsft == null && !compact.isEmpty()) {
            zsft = snap.zsftCompact().get(compact);
        }
        if (zsft != null) {
            String format = zsft.woff2() ? "woff2" : "css";
            String url = buildZeoSevenUrl(zsft);
            return new FontMatchResult(
                    true,
                    "zeoseven",
                    zsft.id(),
                    zsft.name(),
                    zsft.name(),
                    format,
                    url,
                    snap.ready(),
                    snap.version()
            );
        }

        return FontMatchResult.notFound(snap.ready(), snap.version());
    }

    public boolean refreshLoli() {
        if (!refreshingLoli.compareAndSet(false, true)) {
            return false;
        }
        try {
            List<LoliFontEntry> entries = fetchAndParseLoli(config.getLoliCatalogUrl());
            if (entries.isEmpty() && config.getLoliFallbackCatalogUrl() != null && !config.getLoliFallbackCatalogUrl().isBlank()) {
                entries = fetchAndParseLoli(config.getLoliFallbackCatalogUrl());
            }
            if (entries.isEmpty()) {
                lastLoliFailureAt = clock.millis();
                log.warn("fonts.loli.net catalog refresh returned empty list; keeping previous cache ({} entries)",
                        loliCatalog.entries().size());
                return false;
            }
            LoliCatalog next = new LoliCatalog("loli", clock.millis(), entries);
            this.loliCatalog = next;
            this.lastLoliFailureAt = 0L;
            rebuildSnapshot();
            writeCacheFile(LOLI_CACHE_FILE, next);
            log.info("Refreshed fonts.loli.net font catalog: {} entries", entries.size());
            return true;
        } catch (Exception e) {
            lastLoliFailureAt = clock.millis();
            log.warn("Failed to refresh fonts.loli.net font catalog: {}", e.getMessage());
            return false;
        } finally {
            refreshingLoli.set(false);
        }
    }

    public boolean refreshZeoSeven() {
        if (!refreshingZsft.compareAndSet(false, true)) {
            return false;
        }
        try {
            String body = fetchString(config.getZeosevenCatalogUrl());
            List<ZeoSevenFontEntry> entries = parseZeoSevenCatalog(body);
            if (entries.isEmpty()) {
                lastZsftFailureAt = clock.millis();
                log.warn("ZeoSeven font catalog refresh returned empty list; keeping previous cache ({} entries)",
                        zsftCatalog.entries().size());
                return false;
            }
            ZeoSevenCatalog next = new ZeoSevenCatalog("zeoseven", clock.millis(), entries);
            this.zsftCatalog = next;
            this.lastZsftFailureAt = 0L;
            rebuildSnapshot();
            writeCacheFile(ZEOSEVEN_CACHE_FILE, next);
            log.info("Refreshed ZeoSeven font catalog: {} entries", entries.size());
            return true;
        } catch (Exception e) {
            lastZsftFailureAt = clock.millis();
            log.warn("Failed to refresh ZeoSeven font catalog: {}", e.getMessage());
            return false;
        } finally {
            refreshingZsft.set(false);
        }
    }

    private List<LoliFontEntry> fetchAndParseLoli(String url) {
        if (url == null || url.isBlank()) {
            return List.of();
        }
        try {
            String body = fetchString(url);
            return parseLoliCatalog(body);
        } catch (Exception e) {
            log.debug("Failed to fetch loli catalog from {}: {}", url, e.getMessage());
            return List.of();
        }
    }

    private String fetchString(String url) {
        return webClient.get()
                .uri(url)
                .retrieve()
                .bodyToMono(String.class)
                .timeout(UPSTREAM_TIMEOUT)
                .block();
    }

    /** 兼容 Fontsource `/v1/fonts` 数组格式与 Google Fonts `/metadata/fonts` 对象格式。 */
    List<LoliFontEntry> parseLoliCatalog(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        String trimmed = raw.trim();
        if (trimmed.startsWith(")]}'")) {
            int nl = trimmed.indexOf('\n');
            trimmed = nl >= 0 ? trimmed.substring(nl + 1).trim() : "";
        }
        if (trimmed.isEmpty()) {
            return List.of();
        }
        try {
            JsonNode root = objectMapper.readTree(trimmed);
            Map<String, LoliFontEntry> byKey = new HashMap<>();
            if (root.isArray()) {
                for (JsonNode item : root) {
                    String type = item.path("type").asText("");
                    if (!type.isEmpty() && !"google".equalsIgnoreCase(type)) {
                        continue;
                    }
                    String family = cleanName(item.path("family").asText(""));
                    if (family.isEmpty()) continue;
                    Set<Integer> weights = new TreeSet<>();
                    JsonNode wNode = item.path("weights");
                    if (wNode.isArray()) {
                        for (JsonNode w : wNode) {
                            int val = w.asInt(0);
                            if (val >= 100 && val <= 1000) weights.add(val);
                        }
                    }
                    if (weights.isEmpty()) weights.add(400);
                    byKey.putIfAbsent(exactKey(family), new LoliFontEntry(family, List.copyOf(weights)));
                }
            } else if (root.isObject() && root.path("familyMetadataList").isArray()) {
                for (JsonNode item : root.path("familyMetadataList")) {
                    String family = cleanName(item.path("family").asText(""));
                    if (family.isEmpty()) continue;
                    Set<Integer> weights = new TreeSet<>();
                    JsonNode fontsNode = item.path("fonts");
                    if (fontsNode.isObject()) {
                        fontsNode.fieldNames().forEachRemaining(k -> {
                            Matcher m = LEADING_WEIGHT.matcher(k);
                            if (m.find()) {
                                int val = Integer.parseInt(m.group(1));
                                if (val >= 100 && val <= 1000) weights.add(val);
                            }
                        });
                    }
                    if (weights.isEmpty()) weights.add(400);
                    byKey.putIfAbsent(exactKey(family), new LoliFontEntry(family, List.copyOf(weights)));
                }
            }
            return List.copyOf(byKey.values());
        } catch (Exception e) {
            log.warn("Failed to parse Google/loli font catalog JSON: {}", e.getMessage());
            return List.of();
        }
    }

    List<ZeoSevenFontEntry> parseZeoSevenCatalog(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = objectMapper.readTree(raw.trim());
            if (!root.isArray()) {
                return List.of();
            }
            List<ZeoSevenFontEntry> list = new ArrayList<>();
            for (JsonNode item : root) {
                String id = item.path("id").asText("").trim();
                String name = cleanName(item.path("name").asText(""));
                if (id.isEmpty() || !SAFE_ZEOSEVEN_ID.matcher(id).matches() || name.isEmpty()) {
                    continue;
                }
                Set<String> nicks = new LinkedHashSet<>();
                JsonNode nickNode = item.path("nick");
                if (nickNode.isArray()) {
                    for (JsonNode n : nickNode) {
                        String cleaned = cleanName(n.asText(""));
                        if (!cleaned.isEmpty()) nicks.add(cleaned);
                    }
                }
                boolean woff2 = item.path("woff2").asBoolean(false);
                list.add(new ZeoSevenFontEntry(id, name, List.copyOf(nicks), woff2));
            }
            return List.copyOf(list);
        } catch (Exception e) {
            log.warn("Failed to parse ZeoSeven font catalog JSON: {}", e.getMessage());
            return List.of();
        }
    }

    String buildLoliCssUrl(LoliFontEntry entry) {
        String base = stripTrailingSlash(config.getLoliCssBaseUrl());
        String encoded = URLEncoder.encode(entry.family(), StandardCharsets.UTF_8);
        List<Integer> weights = selectLoliWeights(entry.weights());
        String weightPart = "";
        if (!weights.isEmpty() && !(weights.size() == 1 && weights.get(0) == 400)) {
            StringBuilder sb = new StringBuilder(":wght@");
            for (int i = 0; i < weights.size(); i++) {
                if (i > 0) sb.append(';');
                sb.append(weights.get(i));
            }
            weightPart = sb.toString();
        }
        return base + "?family=" + encoded + weightPart + "&display=swap";
    }

    private static List<Integer> selectLoliWeights(List<Integer> available) {
        if (available == null || available.isEmpty()) {
            return List.of(400);
        }
        TreeSet<Integer> set = new TreeSet<>(available);
        if (set.size() == 1) {
            return List.of(set.first());
        }
        TreeSet<Integer> chosen = new TreeSet<>();
        if (set.contains(400)) {
            chosen.add(400);
        } else {
            // 选取最接近 400 的常规字重
            Integer bestRegular = null;
            int bestDiff = Integer.MAX_VALUE;
            for (int w : set) {
                int diff = Math.abs(w - 400);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestRegular = w;
                }
            }
            if (bestRegular != null) chosen.add(bestRegular);
        }
        for (int candidate : PREFERRED_BOLD_WEIGHTS) {
            if (set.contains(candidate) && !chosen.contains(candidate)) {
                chosen.add(candidate);
                break;
            }
        }
        return List.copyOf(chosen);
    }

    private String buildZeoSevenUrl(ZeoSevenFontEntry entry) {
        String base = stripTrailingSlash(config.getZeosevenCdnBaseUrl());
        return entry.woff2()
                ? base + "/" + entry.id() + "/main.woff2"
                : base + "/" + entry.id() + "/main/result.css";
    }

    private void loadFromDisk() {
        Path dir = Path.of(config.getCacheDir());
        Path loliFile = dir.resolve(LOLI_CACHE_FILE);
        Path zsftFile = dir.resolve(ZEOSEVEN_CACHE_FILE);
        if (Files.isRegularFile(loliFile)) {
            try {
                LoliCatalog loaded = objectMapper.readValue(loliFile.toFile(), LoliCatalog.class);
                if (loaded != null && loaded.entries() != null && !loaded.entries().isEmpty()) {
                    this.loliCatalog = loaded;
                    log.info("Loaded cached fonts.loli.net catalog from disk: {} entries", loaded.entries().size());
                }
            } catch (Exception e) {
                log.warn("Failed to read cached {}: {}", loliFile, e.getMessage());
            }
        }
        if (Files.isRegularFile(zsftFile)) {
            try {
                ZeoSevenCatalog loaded = objectMapper.readValue(zsftFile.toFile(), ZeoSevenCatalog.class);
                if (loaded != null && loaded.entries() != null && !loaded.entries().isEmpty()) {
                    this.zsftCatalog = loaded;
                    log.info("Loaded cached ZeoSeven catalog from disk: {} entries", loaded.entries().size());
                }
            } catch (Exception e) {
                log.warn("Failed to read cached {}: {}", zsftFile, e.getMessage());
            }
        }
        rebuildSnapshot();
    }

    private void writeCacheFile(String fileName, Object payload) {
        try {
            Path dir = Path.of(config.getCacheDir());
            Files.createDirectories(dir);
            Path target = dir.resolve(fileName);
            Path tmp = dir.resolve(fileName + ".tmp");
            objectMapper.writeValue(tmp.toFile(), payload);
            try {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            log.warn("Failed to persist font catalog cache {}: {}", fileName, e.getMessage());
        }
    }

    private void rebuildSnapshot() {
        LoliCatalog loli = this.loliCatalog;
        ZeoSevenCatalog zsft = this.zsftCatalog;

        Map<String, LoliFontEntry> loliExact = new HashMap<>();
        Map<String, LoliFontEntry> loliCompact = new HashMap<>();
        for (LoliFontEntry entry : loli.entries()) {
            String ek = exactKey(entry.family());
            String ck = compactKey(entry.family());
            loliExact.putIfAbsent(ek, entry);
            if (!ck.isEmpty()) loliCompact.putIfAbsent(ck, entry);
        }

        Map<String, ZeoSevenFontEntry> zsftExactName = new HashMap<>();
        Map<String, ZeoSevenFontEntry> zsftExactNick = new HashMap<>();
        Map<String, ZeoSevenFontEntry> zsftCompact = new HashMap<>();
        for (ZeoSevenFontEntry entry : zsft.entries()) {
            String ek = exactKey(entry.name());
            String ck = compactKey(entry.name());
            zsftExactName.putIfAbsent(ek, entry);
            if (!ck.isEmpty()) zsftCompact.putIfAbsent(ck, entry);
            if (entry.nick() != null) {
                for (String nick : entry.nick()) {
                    String nek = exactKey(nick);
                    String nck = compactKey(nick);
                    zsftExactNick.putIfAbsent(nek, entry);
                    if (!nck.isEmpty()) zsftCompact.putIfAbsent(nck, entry);
                }
            }
        }

        boolean ready = !loli.entries().isEmpty() || !zsft.entries().isEmpty();
        String version = loli.updatedAt() + "-" + zsft.updatedAt();
        this.snapshot = new CatalogSnapshot(
                Collections.unmodifiableMap(loliExact),
                Collections.unmodifiableMap(loliCompact),
                Collections.unmodifiableMap(zsftExactName),
                Collections.unmodifiableMap(zsftExactNick),
                Collections.unmodifiableMap(zsftCompact),
                ready,
                version
        );
    }

    static String exactKey(String value) {
        return value.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    static String compactKey(String value) {
        return exactKey(value).replaceAll("[\\s_-]+", "");
    }

    private static String cleanName(String value) {
        if (value == null) return "";
        return value.trim().replaceAll("\\s+", " ");
    }

    private static String stripTrailingSlash(String url) {
        if (url == null) return "";
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    public record LoliFontEntry(String family, List<Integer> weights) {}

    public record ZeoSevenFontEntry(String id, String name, List<String> nick, boolean woff2) {}

    public record LoliCatalog(String provider, long updatedAt, List<LoliFontEntry> entries) {
        static LoliCatalog empty() {
            return new LoliCatalog("loli", 0L, List.of());
        }
    }

    public record ZeoSevenCatalog(String provider, long updatedAt, List<ZeoSevenFontEntry> entries) {
        static ZeoSevenCatalog empty() {
            return new ZeoSevenCatalog("zeoseven", 0L, List.of());
        }
    }

    private record CatalogSnapshot(
            Map<String, LoliFontEntry> loliExact,
            Map<String, LoliFontEntry> loliCompact,
            Map<String, ZeoSevenFontEntry> zsftExactName,
            Map<String, ZeoSevenFontEntry> zsftExactNick,
            Map<String, ZeoSevenFontEntry> zsftCompact,
            boolean ready,
            String version
    ) {
        static CatalogSnapshot empty() {
            return new CatalogSnapshot(Map.of(), Map.of(), Map.of(), Map.of(), Map.of(), false, "0-0");
        }
    }
}
