package org.thornex.musicparty.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.ExchangeFunction;
import org.springframework.web.reactive.function.client.WebClient;
import org.thornex.musicparty.config.AppProperties;
import reactor.core.publisher.Mono;

import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

class AmllTtmlDbServiceTest {

    private static final String SAMPLE_INDEX_JSONL = """
            {"metadata":[["ncmMusicId",["1859245776"]],["musicName",["STAY"]]],"rawLyricFile":"a.ttml"}
            {"metadata":[["ncmMusicId",["536622304","999999"]],["musicName",["Lemon"]]],"rawLyricFile":"b.ttml"}
            not-json-should-be-skipped
            {"metadata":[["qqMusicId",["001"]]],"rawLyricFile":"c.ttml"}
            """;

    private static final String SAMPLE_TTML = """
            <?xml version="1.0" encoding="UTF-8"?>
            <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
              <body><div>
                <p begin="11.506" end="14.202"><span begin="11.506" end="11.680">I</span> <span begin="11.680" end="11.859">do</span><span ttm:role="x-translation" xml:lang="zh-CN">我重蹈覆辙</span></p>
              </div></body>
            </tt>
            """;

    private static class MutableClock extends Clock {
        private final AtomicLong millis;

        MutableClock(long initialMillis) {
            this.millis = new AtomicLong(initialMillis);
        }

        @Override public ZoneId getZone() { return ZoneId.of("UTC"); }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(millis.get()); }
    }

    private static AppProperties.LyricsConfig testConfig(Path tempDir) {
        var cfg = new AppProperties.LyricsConfig();
        cfg.setCacheDir(tempDir.toString());
        cfg.setAutoRefresh(false);
        cfg.setAmllIndexUrl("https://index.primary/raw-lyrics-index.jsonl");
        cfg.setAmllFallbackIndexUrl("https://index.fallback/raw-lyrics-index.jsonl");
        cfg.setAmllNcmTtmlUrlTemplate("https://ttml.primary/ncm/{id}.ttml");
        cfg.setAmllNcmFallbackTtmlUrlTemplate("https://ttml.fallback/ncm/{id}.ttml");
        return cfg;
    }

    @Test
    void refreshesIndexPersistsToDiskAndSkipsMissedIdsWithoutHttp(@TempDir Path tempDir) {
        var calls = new AtomicInteger();
        ExchangeFunction exchange = req -> {
            calls.incrementAndGet();
            String url = req.url().toString();
            if (url.equals("https://index.primary/raw-lyrics-index.jsonl")) {
                return Mono.just(ClientResponse.create(HttpStatus.OK)
                        .header(HttpHeaders.CONTENT_TYPE, MediaType.TEXT_PLAIN_VALUE)
                        .body(SAMPLE_INDEX_JSONL)
                        .build());
            }
            if (url.equals("https://ttml.primary/ncm/1859245776.ttml")) {
                return Mono.just(ClientResponse.create(HttpStatus.OK)
                        .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_XML_VALUE)
                        .body(SAMPLE_TTML)
                        .build());
            }
            return Mono.just(ClientResponse.create(HttpStatus.NOT_FOUND).build());
        };

        var cfg = testConfig(tempDir);
        var mapper = new ObjectMapper();
        var clock = new MutableClock(1_700_000_000_000L);
        var service = new AmllTtmlDbService(WebClient.builder().exchangeFunction(exchange).build(), mapper, cfg, clock);

        assertThat(service.refreshIndex()).isTrue();
        assertThat(service.currentSnapshot().ready()).isTrue();
        assertThat(service.currentSnapshot().ncmIds()).containsExactlyInAnyOrder("1859245776", "536622304", "999999");

        int callsAfterRefresh = calls.get();
        // Miss in ready index makes 0 HTTP requests
        assertThat(service.fetchTtml("netease", "12345678").blockOptional()).isEmpty();
        assertThat(calls.get()).isEqualTo(callsAfterRefresh);

        // Non-netease platform makes 0 HTTP requests
        assertThat(service.fetchTtml("ytmusic", "1859245776").blockOptional()).isEmpty();
        assertThat(calls.get()).isEqualTo(callsAfterRefresh);

        // Reloading from disk restores index without network
        var reloaded = new AmllTtmlDbService(WebClient.builder().exchangeFunction(exchange).build(), mapper, cfg, clock);
        reloaded.init();
        assertThat(reloaded.currentSnapshot().ready()).isTrue();
        assertThat(reloaded.fetchTtml("netease", "12345678").blockOptional()).isEmpty();
        assertThat(calls.get()).isEqualTo(callsAfterRefresh);

        // Hit fetches primary TTML
        String ttml = reloaded.fetchTtml("netease", "1859245776").block();
        assertThat(ttml).contains("x-translation").contains("我重蹈覆辙");
        assertThat(calls.get()).isEqualTo(callsAfterRefresh + 1);
    }

    @Test
    void primary404SkipsFallbackWhilePrimary5xxFallsBackToCdn(@TempDir Path tempDir) {
        var callsByUrl = new java.util.concurrent.ConcurrentHashMap<String, Integer>();
        ExchangeFunction exchange = req -> {
            String url = req.url().toString();
            callsByUrl.merge(url, 1, Integer::sum);
            return switch (url) {
                case "https://index.primary/raw-lyrics-index.jsonl" -> Mono.just(ClientResponse.create(HttpStatus.OK)
                        .body(SAMPLE_INDEX_JSONL).build());
                case "https://ttml.primary/ncm/1859245776.ttml" -> Mono.just(ClientResponse.create(HttpStatus.NOT_FOUND).build());
                case "https://ttml.primary/ncm/536622304.ttml" -> Mono.just(ClientResponse.create(HttpStatus.BAD_GATEWAY).build());
                case "https://ttml.fallback/ncm/536622304.ttml" -> Mono.just(ClientResponse.create(HttpStatus.OK)
                        .body(SAMPLE_TTML).build());
                default -> Mono.just(ClientResponse.create(HttpStatus.NOT_FOUND).build());
            };
        };

        var cfg = testConfig(tempDir);
        var service = new AmllTtmlDbService(WebClient.builder().exchangeFunction(exchange).build(),
                new ObjectMapper(), cfg, new MutableClock(1_700_000_000_000L));
        assertThat(service.refreshIndex()).isTrue();

        // 404 from primary does NOT invoke fallback CDN
        assertThat(service.fetchTtml("netease", "1859245776").blockOptional()).isEmpty();
        assertThat(callsByUrl.get("https://ttml.primary/ncm/1859245776.ttml")).isEqualTo(1);
        assertThat(callsByUrl.get("https://ttml.fallback/ncm/1859245776.ttml")).isNull();

        // 502 from primary falls back to CDN
        String fallbackTtml = service.fetchTtml("netease", "536622304").block();
        assertThat(fallbackTtml).contains("<tt").contains("我重蹈覆辙");
        assertThat(callsByUrl.get("https://ttml.primary/ncm/536622304.ttml")).isEqualTo(1);
        assertThat(callsByUrl.get("https://ttml.fallback/ncm/536622304.ttml")).isEqualTo(1);
    }

    @Test
    void disabledAmllSkipsAllRequests(@TempDir Path tempDir) {
        var calls = new AtomicInteger();
        ExchangeFunction exchange = req -> {
            calls.incrementAndGet();
            return Mono.just(ClientResponse.create(HttpStatus.OK).body(SAMPLE_TTML).build());
        };
        var cfg = testConfig(tempDir);
        cfg.setAmllEnabled(false);

        var service = new AmllTtmlDbService(WebClient.builder().exchangeFunction(exchange).build(),
                new ObjectMapper(), cfg, new MutableClock(1_700_000_000_000L));
        assertThat(service.refreshIndex()).isFalse();
        assertThat(service.fetchTtml("netease", "1859245776").blockOptional()).isEmpty();
        assertThat(calls.get()).isZero();
    }
}
