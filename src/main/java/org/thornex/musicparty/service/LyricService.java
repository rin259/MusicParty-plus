package org.thornex.musicparty.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.dto.LyricResponse;
import org.thornex.musicparty.service.api.IMusicApiService;
import reactor.core.publisher.Mono;

import java.time.Clock;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 统一歌词聚合、缓存与预抓服务。
 *
 * <p>在曲目进入准备窗口时即可异步触发 {@link #prefetchLyric(String, String)}，并发拉取
 * 原平台歌词（如网易云 lrc/tlyric/yrc/ytlrc）与 AMLL-TTML-DB 精修 TTML；当房内客户端
 * 请求 {@code /api/music/lyric/{platform}/{musicId}} 时通过 SingleFlight 与内存缓存复用结果，
 * 避免切歌瞬间的阻塞与多人并发重复请求上游。
 */
@Service
@Slf4j
public class LyricService {

    private final Map<String, IMusicApiService> apiServiceMap;
    private final AmllTtmlDbService amllTtmlDbService;
    private final AppProperties appProperties;
    private final AppProperties.LyricsConfig config;
    private final Clock clock;

    private final ConcurrentHashMap<String, CachedEntry> cache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Mono<LyricResponse>> inFlight = new ConcurrentHashMap<>();
    private final AtomicInteger activePrefetches = new AtomicInteger(0);

    @Autowired
    public LyricService(List<IMusicApiService> apiServices,
                        AmllTtmlDbService amllTtmlDbService,
                        AppProperties appProperties) {
        this(apiServices, amllTtmlDbService, appProperties, Clock.systemUTC());
    }

    LyricService(List<IMusicApiService> apiServices,
                 AmllTtmlDbService amllTtmlDbService,
                 AppProperties appProperties,
                 Clock clock) {
        this.apiServiceMap = apiServices.stream()
                .filter(s -> s != null && StringUtils.hasText(s.getPlatformName()))
                .collect(Collectors.toMap(
                        s -> s.getPlatformName().toLowerCase(Locale.ROOT),
                        Function.identity(),
                        (a, b) -> a
                ));
        this.amllTtmlDbService = amllTtmlDbService;
        this.appProperties = appProperties != null ? appProperties : new AppProperties();
        this.config = this.appProperties.getLyrics() != null
                ? this.appProperties.getLyrics()
                : new AppProperties.LyricsConfig();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public Mono<LyricResponse> getLyric(String platform, String musicId) {
        if (!StringUtils.hasText(platform) || !StringUtils.hasText(musicId)) {
            return Mono.just(LyricResponse.EMPTY);
        }
        String normalizedPlatform = platform.trim().toLowerCase(Locale.ROOT);
        String trimmedId = musicId.trim();
        String key = cacheKey(normalizedPlatform, trimmedId);

        CachedEntry cached = getUnexpiredCached(key);
        if (cached != null) {
            return Mono.just(cached.response());
        }

        IMusicApiService service = apiServiceMap.get(normalizedPlatform);
        if (service == null || !isPlatformEnabled(normalizedPlatform)) {
            return Mono.just(LyricResponse.EMPTY);
        }

        @SuppressWarnings("unchecked")
        final Mono<LyricResponse>[] holder = new Mono[1];
        Mono<LyricResponse> shared = inFlight.computeIfAbsent(key, k -> {
            Mono<LyricResponse> built = createMergedMono(service, normalizedPlatform, trimmedId, k)
                    .doFinally(sig -> {
                        if (holder[0] != null) {
                            inFlight.remove(k, holder[0]);
                        }
                    })
                    .cache();
            holder[0] = built;
            return built;
        });
        if (holder[0] == null) {
            holder[0] = shared;
        }
        return shared;
    }

    public void prefetchLyric(String platform, String musicId) {
        if (!StringUtils.hasText(platform) || !StringUtils.hasText(musicId)) {
            return;
        }
        String normalizedPlatform = platform.trim().toLowerCase(Locale.ROOT);
        if (!"netease".equals(normalizedPlatform) || !isPlatformEnabled(normalizedPlatform)) {
            return;
        }
        String trimmedId = musicId.trim();
        String key = cacheKey(normalizedPlatform, trimmedId);
        if (getUnexpiredCached(key) != null || inFlight.containsKey(key)) {
            return;
        }
        if (!tryAcquirePrefetchSlot()) {
            return;
        }

        try {
            getLyric(normalizedPlatform, trimmedId)
                    .doFinally(sig -> activePrefetches.decrementAndGet())
                    .subscribe(
                            ignored -> {},
                            err -> log.debug("Lyric prefetch failed for {}: {}", key, err.getMessage())
                    );
        } catch (RuntimeException e) {
            activePrefetches.decrementAndGet();
            log.debug("Lyric prefetch submission failed for {}: {}", key, e.getMessage());
        }
    }

    private Mono<LyricResponse> createMergedMono(IMusicApiService service,
                                                 String normalizedPlatform,
                                                 String musicId,
                                                 String key) {
        Mono<LyricResponse> platformMono = Mono.defer(() -> service.getLyricWithTranslation(musicId))
                .onErrorReturn(LyricResponse.EMPTY)
                .defaultIfEmpty(LyricResponse.EMPTY);

        Mono<String> ttmlMono = amllTtmlDbService != null
                ? Mono.defer(() -> amllTtmlDbService.fetchTtml(normalizedPlatform, musicId))
                        .onErrorReturn("")
                        .defaultIfEmpty("")
                : Mono.just("");

        return Mono.zip(platformMono, ttmlMono, (base, ttml) ->
                        new LyricResponse(base.lrc(), base.tlyric(), base.yrc(), base.ytlrc(), ttml))
                .doOnNext(merged -> storeCache(key, merged));
    }

    private CachedEntry getUnexpiredCached(String key) {
        CachedEntry entry = cache.get(key);
        if (entry == null) {
            return null;
        }
        if (clock.millis() >= entry.expiresAt()) {
            cache.remove(key, entry);
            return null;
        }
        return entry;
    }

    private void storeCache(String key, LyricResponse response) {
        long now = clock.millis();
        long ttlMinutes = response.isEmpty()
                ? Math.max(1L, config.getNegativeCacheTtlMinutes())
                : Math.max(1L, config.getCacheTtlMinutes());
        long expiresAt = now + ttlMinutes * 60_000L;
        cache.put(key, new CachedEntry(response, expiresAt, now));
        evictIfNeeded(now);
    }

    private void evictIfNeeded(long now) {
        int max = Math.max(16, config.getMaxCachedTracks());
        if (cache.size() <= max) {
            return;
        }
        cache.entrySet().removeIf(e -> now >= e.getValue().expiresAt());
        int overflow = cache.size() - max;
        if (overflow <= 0) {
            return;
        }
        cache.entrySet().stream()
                .sorted(Comparator.comparingLong(e -> e.getValue().lastWrittenAt()))
                .limit(overflow)
                .map(Map.Entry::getKey)
                .toList()
                .forEach(cache::remove);
    }

    private boolean tryAcquirePrefetchSlot() {
        int maxConcurrency = Math.max(1, config.getPrefetchConcurrency());
        while (true) {
            int current = activePrefetches.get();
            if (current >= maxConcurrency) {
                return false;
            }
            if (activePrefetches.compareAndSet(current, current + 1)) {
                return true;
            }
        }
    }

    private boolean isPlatformEnabled(String platform) {
        return switch (platform) {
            case "netease" -> appProperties.getNetease() == null || appProperties.getNetease().isEnabled();
            case "bilibili" -> appProperties.getBilibili() == null || appProperties.getBilibili().isEnabled();
            case "soundcloud" -> appProperties.getSoundcloud() == null || appProperties.getSoundcloud().isEnabled();
            case "ytmusic" -> appProperties.getYtmusic() == null || appProperties.getYtmusic().isEnabled();
            default -> true;
        };
    }

    private static String cacheKey(String platform, String musicId) {
        return platform + ":" + musicId;
    }

    private record CachedEntry(LyricResponse response, long expiresAt, long lastWrittenAt) {}
}
