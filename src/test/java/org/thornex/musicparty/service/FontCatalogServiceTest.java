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
import org.thornex.musicparty.dto.FontMatchResult;
import reactor.core.publisher.Mono;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

class FontCatalogServiceTest {

    private static final String FONTSOURCE_JSON = """
            [
              {"id":"jetbrains-mono","family":"JetBrains Mono","weights":[400,700],"type":"google"},
              {"id":"noto-serif-sc","family":"Noto Serif SC","weights":[200,400,700,900],"type":"google"},
              {"id":"zcool-xiaowei","family":"ZCOOL XiaoWei","weights":[400],"type":"google"},
              {"id":"custom-non-google","family":"Not On Loli","weights":[400],"type":"other"},
              {"id":"semi-only","family":"Semi Only Font","weights":[300,500,600],"type":"google"}
            ]
            """;

    private static final String GOOGLE_METADATA_JSON = """
            )]}'
            {
              "familyMetadataList": [
                {"family": "Noto Sans SC", "fonts": {"400": {}, "700": {}, "400i": {}}},
                {"family": "Ma Shan Zheng", "fonts": {"400": {}}}
              ]
            }
            """;

    private static final String ZEOSEVEN_JSON = """
            [
              {"id":"hk","name":"JetBrains Mono","nick":[],"p":["JetBrains"],"woff2":true},
              {"id":"292","name":"霞鹜文楷","nick":["霞鶩文楷","LXGW WenKai"],"p":["LXGW"],"woff2":false},
              {"id":"442","name":"Maple Mono NF-CN","nick":[],"p":["Song"],"woff2":false},
              {"id":"1001","name":"秋浮繁星体","nick":["QeoFuFanHinhPixel"],"p":["ZSFT"],"woff2":true}
            ]
            """;

    private static class MutableClock extends Clock {
        private final AtomicLong millis;

        MutableClock(long initialMillis) {
            this.millis = new AtomicLong(initialMillis);
        }

        void advanceHours(long hours) {
            millis.addAndGet(hours * 3_600_000L);
        }

        @Override public ZoneId getZone() { return ZoneId.of("UTC"); }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(millis.get()); }
    }

    private static WebClient stubClient(Map<String, String> responses, AtomicInteger calls) {
        ExchangeFunction exchange = request -> {
            calls.incrementAndGet();
            String url = request.url().toString();
            String body = responses.get(url);
            if (body == null) {
                return Mono.just(ClientResponse.create(HttpStatus.NOT_FOUND).build());
            }
            return Mono.just(ClientResponse.create(HttpStatus.OK)
                    .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                    .body(body)
                    .build());
        };
        return WebClient.builder().exchangeFunction(exchange).build();
    }

    private static AppProperties.FontsConfig testConfig(Path tempDir) {
        AppProperties.FontsConfig cfg = new AppProperties.FontsConfig();
        cfg.setCacheDir(tempDir.toString());
        cfg.setAutoRefresh(false);
        cfg.setLoliCatalogUrl("https://mock.local/fontsource");
        cfg.setLoliFallbackCatalogUrl("https://mock.local/google-metadata");
        cfg.setZeosevenCatalogUrl("https://mock.local/zeoseven");
        return cfg;
    }

    @Test
    void matchesWithPriorityLoliBeforeZeoSevenAndBuildsValidUrls(@TempDir Path tempDir) {
        AtomicInteger calls = new AtomicInteger();
        WebClient client = stubClient(Map.of(
                "https://mock.local/fontsource", FONTSOURCE_JSON,
                "https://mock.local/zeoseven", ZEOSEVEN_JSON
        ), calls);
        MutableClock clock = new MutableClock(1_700_000_000_000L);
        FontCatalogService service = new FontCatalogService(client, new ObjectMapper(), testConfig(tempDir), clock);
        service.init();
        service.refreshIfStale();

        // 1. 两个站都有 JetBrains Mono -> 优先命中 fonts.loli.net
        FontMatchResult jb = service.match("JetBrains Mono");
        assertThat(jb.matched()).isTrue();
        assertThat(jb.provider()).isEqualTo("loli");
        assertThat(jb.format()).isEqualTo("css");
        assertThat(jb.url()).isEqualTo("https://fonts.loli.net/css2?family=JetBrains+Mono:wght@400;700&display=swap");

        // 2. Fontsource 中 type=other 不纳入 fonts.loli.net
        assertThat(service.match("Not On Loli").matched()).isFalse();

        // 3. 单字重 [400] 不拼多余的 700；多字重选最接近 400 + 600
        FontMatchResult zcool = service.match("ZCOOL XiaoWei");
        assertThat(zcool.matched()).isTrue();
        assertThat(zcool.url()).isEqualTo("https://fonts.loli.net/css2?family=ZCOOL+XiaoWei&display=swap");

        FontMatchResult semi = service.match("Semi Only Font");
        assertThat(semi.matched()).isTrue();
        assertThat(semi.url()).isEqualTo("https://fonts.loli.net/css2?family=Semi+Only+Font:wght@300;600&display=swap");

        // 4. ZeoSeven 命中中文名、nick 别名、去横杠紧凑匹配，以及 woff2 直链
        FontMatchResult lxgwByName = service.match("霞鹜文楷");
        assertThat(lxgwByName.matched()).isTrue();
        assertThat(lxgwByName.provider()).isEqualTo("zeoseven");
        assertThat(lxgwByName.id()).isEqualTo("292");
        assertThat(lxgwByName.format()).isEqualTo("css");
        assertThat(lxgwByName.url()).isEqualTo("https://fontsapi.zeoseven.com/292/main/result.css");

        FontMatchResult lxgwByNick = service.match("lxgw wenkai");
        assertThat(lxgwByNick.matched()).isTrue();
        assertThat(lxgwByNick.id()).isEqualTo("292");

        FontMatchResult mapleCompact = service.match("Maple Mono NF CN");
        assertThat(mapleCompact.matched()).isTrue();
        assertThat(mapleCompact.id()).isEqualTo("442");

        FontMatchResult woff2Font = service.match("秋浮繁星体");
        assertThat(woff2Font.matched()).isTrue();
        assertThat(woff2Font.provider()).isEqualTo("zeoseven");
        assertThat(woff2Font.format()).isEqualTo("woff2");
        assertThat(woff2Font.url()).isEqualTo("https://fontsapi.zeoseven.com/1001/main.woff2");
    }

    @Test
    void fallsBackToGoogleMetadataFormatWhenPrimaryFails(@TempDir Path tempDir) {
        AtomicInteger calls = new AtomicInteger();
        WebClient client = stubClient(Map.of(
                "https://mock.local/google-metadata", GOOGLE_METADATA_JSON,
                "https://mock.local/zeoseven", ZEOSEVEN_JSON
        ), calls);
        MutableClock clock = new MutableClock(1_700_000_000_000L);
        FontCatalogService service = new FontCatalogService(client, new ObjectMapper(), testConfig(tempDir), clock);
        service.init();
        service.refreshIfStale();

        FontMatchResult noto = service.match("Noto Sans SC");
        assertThat(noto.matched()).isTrue();
        assertThat(noto.provider()).isEqualTo("loli");
        assertThat(noto.url()).isEqualTo("https://fonts.loli.net/css2?family=Noto+Sans+SC:wght@400;700&display=swap");

        FontMatchResult mashan = service.match("Ma Shan Zheng");
        assertThat(mashan.matched()).isTrue();
        assertThat(mashan.url()).isEqualTo("https://fonts.loli.net/css2?family=Ma+Shan+Zheng&display=swap");
    }

    @Test
    void persistsDailyCacheToDiskSkipsFreshRefetchAndPreservesCacheOnFailure(@TempDir Path tempDir) {
        AtomicInteger calls = new AtomicInteger();
        WebClient client = stubClient(Map.of(
                "https://mock.local/fontsource", FONTSOURCE_JSON,
                "https://mock.local/zeoseven", ZEOSEVEN_JSON
        ), calls);
        MutableClock clock = new MutableClock(1_700_000_000_000L);
        AppProperties.FontsConfig cfg = testConfig(tempDir);

        FontCatalogService first = new FontCatalogService(client, new ObjectMapper(), cfg, clock);
        first.init();
        first.refreshIfStale();
        assertThat(calls.get()).isEqualTo(2);
        assertThat(Files.isRegularFile(tempDir.resolve(FontCatalogService.LOLI_CACHE_FILE))).isTrue();
        assertThat(Files.isRegularFile(tempDir.resolve(FontCatalogService.ZEOSEVEN_CACHE_FILE))).isTrue();

        // 12 小时内重启服务：从磁盘加载，不重新请求上游
        clock.advanceHours(12);
        FontCatalogService restarted = new FontCatalogService(client, new ObjectMapper(), cfg, clock);
        restarted.init();
        restarted.refreshIfStale();
        assertThat(calls.get()).isEqualTo(2);
        assertThat(restarted.match("霞鹜文楷").matched()).isTrue();

        // 超过 24 小时但上游全部失败：仍保留已有缓存
        clock.advanceHours(13);
        AtomicInteger brokenCalls = new AtomicInteger();
        FontCatalogService offline = new FontCatalogService(stubClient(Map.of(), brokenCalls), new ObjectMapper(), cfg, clock);
        offline.init();
        offline.refreshIfStale();
        assertThat(brokenCalls.get()).isGreaterThan(0);
        assertThat(offline.match("Noto Serif SC").matched()).isTrue();
        assertThat(offline.match("霞鹜文楷").matched()).isTrue();
    }
}
