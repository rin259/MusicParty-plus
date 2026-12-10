package org.thornex.musicparty.service;

import org.junit.jupiter.api.Test;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.dto.LyricResponse;
import org.thornex.musicparty.service.api.IMusicApiService;
import reactor.core.publisher.Mono;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LyricServiceTest {

    private static class MutableClock extends Clock {
        private final AtomicLong millis;

        MutableClock(long initialMillis) {
            this.millis = new AtomicLong(initialMillis);
        }

        void advanceMinutes(long minutes) {
            millis.addAndGet(minutes * 60_000L);
        }

        @Override public ZoneId getZone() { return ZoneId.of("UTC"); }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(millis.get()); }
    }

    private static AppProperties defaultProps() {
        var props = new AppProperties();
        props.setNetease(new AppProperties.NeteaseApiConfig());
        props.setBilibili(new AppProperties.BilibiliApiConfig());
        return props;
    }

    @Test
    void mergesAmllTtmlWithPlatformLyricsAndCachesResult() {
        var netease = mock(IMusicApiService.class);
        when(netease.getPlatformName()).thenReturn("netease");
        var platformCalls = new AtomicInteger();
        when(netease.getLyricWithTranslation("1859245776")).thenReturn(Mono.defer(() -> {
            platformCalls.incrementAndGet();
            return Mono.just(new LyricResponse("[00:11.50]I do", "[00:11.50]我重蹈覆辙", "[11506,500](11506,200,0)I", ""));
        }));

        var amll = mock(AmllTtmlDbService.class);
        var amllCalls = new AtomicInteger();
        when(amll.fetchTtml("netease", "1859245776")).thenReturn(Mono.defer(() -> {
            amllCalls.incrementAndGet();
            return Mono.just("<tt><body><p begin=\"11.506\">I do</p></body></tt>");
        }));

        var clock = new MutableClock(1_700_000_000_000L);
        var service = new LyricService(List.of(netease), amll, defaultProps(), clock);

        LyricResponse first = service.getLyric("netease", "1859245776").block();
        assertThat(first).isNotNull();
        assertThat(first.lrc()).isEqualTo("[00:11.50]I do");
        assertThat(first.tlyric()).isEqualTo("[00:11.50]我重蹈覆辙");
        assertThat(first.yrc()).isEqualTo("[11506,500](11506,200,0)I");
        assertThat(first.ttml()).contains("<tt>");
        assertThat(platformCalls.get()).isEqualTo(1);
        assertThat(amllCalls.get()).isEqualTo(1);

        // Cache hit avoids upstream calls
        LyricResponse second = service.getLyric("netease", "1859245776").block();
        assertThat(second).isEqualTo(first);
        assertThat(platformCalls.get()).isEqualTo(1);
        assertThat(amllCalls.get()).isEqualTo(1);

        // After TTL expiration, fetches fresh data
        clock.advanceMinutes(721);
        service.getLyric("netease", "1859245776").block();
        assertThat(platformCalls.get()).isEqualTo(2);
        assertThat(amllCalls.get()).isEqualTo(2);
    }

    @Test
    void deduplicatesConcurrentRequestsWithSingleFlight() throws Exception {
        var netease = mock(IMusicApiService.class);
        when(netease.getPlatformName()).thenReturn("netease");
        var platformCalls = new AtomicInteger();
        when(netease.getLyricWithTranslation("186016")).thenReturn(Mono.defer(() -> {
            platformCalls.incrementAndGet();
            return Mono.delay(Duration.ofMillis(40))
                    .thenReturn(new LyricResponse("[00:29.23]故事的小黄花", ""));
        }));

        var amll = mock(AmllTtmlDbService.class);
        when(amll.fetchTtml("netease", "186016")).thenReturn(Mono.just("<tt><p begin=\"29.231\">晴天</p></tt>"));

        var service = new LyricService(List.of(netease), amll, defaultProps(), new MutableClock(1_700_000_000_000L));

        CompletableFuture<LyricResponse> f1 = service.getLyric("netease", "186016").toFuture();
        CompletableFuture<LyricResponse> f2 = service.getLyric("netease", "186016").toFuture();
        CompletableFuture<LyricResponse> f3 = service.getLyric("netease", "186016").toFuture();

        LyricResponse r1 = f1.get(3, TimeUnit.SECONDS);
        LyricResponse r2 = f2.get(3, TimeUnit.SECONDS);
        LyricResponse r3 = f3.get(3, TimeUnit.SECONDS);

        assertThat(r1.ttml()).contains("晴天");
        assertThat(r2).isEqualTo(r1);
        assertThat(r3).isEqualTo(r1);
        assertThat(platformCalls.get()).isEqualTo(1);
        verify(amll, times(1)).fetchTtml("netease", "186016");
    }

    @Test
    void prefetchPopulatesCacheBeforeClientRequestsLyric() {
        var netease = mock(IMusicApiService.class);
        when(netease.getPlatformName()).thenReturn("netease");
        var platformCalls = new AtomicInteger();
        when(netease.getLyricWithTranslation("210049")).thenReturn(Mono.defer(() -> {
            platformCalls.incrementAndGet();
            return Mono.just(new LyricResponse("[00:20.24]琴键上透着", ""));
        }));

        var amll = mock(AmllTtmlDbService.class);
        when(amll.fetchTtml("netease", "210049")).thenReturn(Mono.just(""));

        var service = new LyricService(List.of(netease), amll, defaultProps(), new MutableClock(1_700_000_000_000L));

        service.prefetchLyric("netease", "210049");
        assertThat(platformCalls.get()).isEqualTo(1);

        // Subsequent playback request hits warm cache
        LyricResponse response = service.getLyric("netease", "210049").block();
        assertThat(response).isNotNull();
        assertThat(response.lrc()).contains("琴键上透着");
        assertThat(platformCalls.get()).isEqualTo(1);
    }
}
