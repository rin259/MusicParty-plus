package org.thornex.musicparty.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.enums.CacheStatus;
import reactor.core.publisher.Mono;
import org.springframework.web.reactive.function.client.WebClient;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.Executors;
import static org.assertj.core.api.Assertions.assertThat;

/** 失败过的曲目重新点歌时必须真的重试，而不是被永久跳过。 */
class ClearFailureTest {

    @TempDir Path directory;

    private static void await(java.util.function.BooleanSupplier condition) throws Exception {
        long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(6);
        while (!condition.getAsBoolean() && System.nanoTime() < deadline) Thread.sleep(10);
        assertThat(condition.getAsBoolean()).isTrue();
    }

    @Test
    void clearingAFailureLetsTheSameSongBeSubmittedAgain() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        // 先失败一次，再成功
        var calls = new java.util.concurrent.atomic.AtomicInteger();
        server.createContext("/audio", exchange -> {
            int n = calls.incrementAndGet();
            byte[] bytes = new byte[256];
            if (n == 1) {
                // 404 是永久失败，不会重试，测试能直接到达 FAILED
                exchange.sendResponseHeaders(404, 0);
                exchange.close();
                return;
            }
            exchange.sendResponseHeaders(200, bytes.length);
            try (var out = exchange.getResponseBody()) { out.write(bytes); }
        });
        var executor = Executors.newFixedThreadPool(4);
        server.setExecutor(executor);
        server.start();
        AppProperties props = new AppProperties();
        props.getYtDlp().setDownloadCooldownMs(0);
        props.getPreparation().setDirectSourceCooldownMs(0);
        var cache = new LocalCacheService(WebClient.create(), event -> {}, props, null, directory);
        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/audio";
        try {
            cache.init();
            cache.submitDownload("netease_retry", Mono.just(new LocalCacheService.DownloadSource(url, java.util.Map.of(), ".mp3")),
                    LocalCacheService.DownloadPriority.URGENT);
            await(() -> cache.getStatus("netease_retry") == CacheStatus.FAILED);

            // 没有清理时：准备窗口会一直跳过它
            assertThat(cache.getStatus("netease_retry")).isEqualTo(CacheStatus.FAILED);

            cache.clearFailure("netease_retry");
            assertThat(cache.getStatus("netease_retry")).isNull();

            cache.submitDownload("netease_retry", Mono.just(new LocalCacheService.DownloadSource(url, java.util.Map.of(), ".mp3")),
                    LocalCacheService.DownloadPriority.URGENT);
            await(() -> cache.getStatus("netease_retry") == CacheStatus.COMPLETED);
            assertThat(calls.get()).isEqualTo(2);
        } finally { cache.cleanup(); server.stop(0); executor.shutdownNow(); }
    }

    @Test
    void clearingAnUnknownOrCompletedEntryIsHarmless() {
        var cache = new LocalCacheService(WebClient.create(), event -> {}, new AppProperties(), null, directory);
        try {
            cache.clearFailure("never_seen");
            assertThat(cache.getStatus("never_seen")).isNull();
        } finally { cache.cleanup(); }
    }
}
