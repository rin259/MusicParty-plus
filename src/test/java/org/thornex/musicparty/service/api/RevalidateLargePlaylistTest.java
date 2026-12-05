package org.thornex.musicparty.service.api;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import com.sun.net.httpserver.HttpServer;
import reactor.core.publisher.Mono;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * 真实规模：898 首、10000 首。断言的是「上游请求次数」，不是墙钟时间——
 * 每次上游都有固定延迟，次数就是成本。
 */
class RevalidateLargePlaylistTest {

    private HttpServer server;
    private final AtomicInteger upstreamCalls = new AtomicInteger();
    private int total;
    private ExecutorService executor;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/page", exchange -> {
            upstreamCalls.incrementAndGet();
            int offset = Integer.parseInt(exchange.getRequestURI().getQuery().replaceAll(".*offset=(\\d+).*", "$1"));
            int limit = Integer.parseInt(exchange.getRequestURI().getQuery().replaceAll(".*limit=(\\d+).*", "$1"));
            StringBuilder sb = new StringBuilder();
            for (int i = offset; i < Math.min(total, offset + limit); i++) {
                if (sb.length() > 0) sb.append(',');
                sb.append("{\"id\":\"").append(i).append("\",\"name\":\"n").append(i).append("\"}");
            }
            byte[] body = ("[" + sb + "]").getBytes();
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (var out = exchange.getResponseBody()) { out.write(body); }
        });
        executor = Executors.newFixedThreadPool(4);
        server.setExecutor(executor);
        server.start();
    }

    @AfterEach
    void stop() { server.stop(0); executor.shutdownNow(); }

    private final class FakeApi implements IMusicApiService {
        @Override public String getPlatformName() { return "fake"; }
        @Override public Mono<List<org.thornex.musicparty.dto.Music>> searchMusic(String k) { return Mono.just(List.of()); }
        @Override public Mono<org.thornex.musicparty.dto.PlayableMusic> getPlayableMusic(String id) { return Mono.empty(); }
        @Override public Mono<List<org.thornex.musicparty.dto.Playlist>> getUserPlaylists(String u) { return Mono.just(List.of()); }
        @Override public Mono<List<org.thornex.musicparty.dto.UserSearchResult>> searchUsers(String k) { return Mono.just(List.of()); }
        @Override public Mono<String> getLyric(String id) { return Mono.just(""); }
        @Override public Mono<List<org.thornex.musicparty.dto.Music>> getPlaylistMusics(String p, int offset, int limit) {
            return org.springframework.web.reactive.function.client.WebClient.create()
                    .get().uri("http://127.0.0.1:" + server.getAddress().getPort()
                            + "/page?offset=" + offset + "&limit=" + limit)
                    .retrieve()
                    .bodyToMono(new org.springframework.core.ParameterizedTypeReference<List<org.thornex.musicparty.dto.Music>>() {});
        }
    }

    private static IMusicApiService.RevalidateCursor cursorFor(int size) {
        List<String> probes = new ArrayList<>();
        for (double ratio : new double[]{0, 0.25, 0.5, 0.75, 1}) {
            probes.add(String.valueOf((int) Math.floor((size - 1) * ratio)));
        }
        return new IMusicApiService.RevalidateCursor(String.valueOf(size - 1), size, probes);
    }

    @Test
    void refreshAt898CostsTwoUpstreamCallsNotEighteenPages() {
        total = 898;
        FakeApi api = new FakeApi();
        upstreamCalls.set(0);

        var result = api.revalidatePlaylistPage("p", cursorFor(898), 50).block();

        assertThat(result.resynced()).isTrue();
        assertThat(result.anchorPosition()).isEqualTo(897);
        // 18 页全量 = 18 次；锚点定位 1 次 + 取差异 1 次
        assertThat(upstreamCalls.get()).isLessThanOrEqualTo(2);
    }

    @Test
    void refreshAt10000StaysConstant() {
        total = 10_000;
        FakeApi api = new FakeApi();
        upstreamCalls.set(0);

        var result = api.revalidatePlaylistPage("p", cursorFor(10_000), 50).block();

        assertThat(result.resynced()).isTrue();
        assertThat(result.anchorPosition()).isEqualTo(9_999);
        assertThat(upstreamCalls.get()).isLessThanOrEqualTo(2);
    }

    @Test
    void anchorDeletedFromHugePlaylistStillTerminatesQuickly() {
        total = 10_000;
        FakeApi api = new FakeApi();
        upstreamCalls.set(0);

        var result = api.revalidatePlaylistPage("p",
                new IMusicApiService.RevalidateCursor("999999", 10_000, List.of("0", "2500", "5000")), 50).block();

        assertThat(result.resynced()).isFalse();
        assertThat(upstreamCalls.get()).isLessThanOrEqualTo(8);
    }
}
