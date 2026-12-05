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
import static org.assertj.core.api.Assertions.assertThat;

/** 刷新只从锚点续取，不整份重拉；请求体与探测次数都与规模无关。 */
class RevalidatePlaylistTest {

    private HttpServer server;
    private final List<Integer> requestedOffsets = new ArrayList<>();
    private ExecutorService executor;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/page", exchange -> {
            int offset = Integer.parseInt(exchange.getRequestURI().getQuery().replaceAll(".*offset=(\\d+).*", "$1"));
            requestedOffsets.add(offset);
            StringBuilder sb = new StringBuilder();
            for (int i = Math.min(offset, 12); i < Math.min(12, offset + 3); i++) {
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

    private static final class FakeApi implements IMusicApiService {
        final String base;
        FakeApi(String base) { this.base = base; }
        @Override public String getPlatformName() { return "fake"; }
        @Override public Mono<List<org.thornex.musicparty.dto.Music>> searchMusic(String keyword) { return Mono.just(List.of()); }
        @Override public Mono<org.thornex.musicparty.dto.PlayableMusic> getPlayableMusic(String musicId) { return Mono.empty(); }
        @Override public Mono<List<org.thornex.musicparty.dto.Playlist>> getUserPlaylists(String userId) { return Mono.just(List.of()); }
        @Override public Mono<List<org.thornex.musicparty.dto.UserSearchResult>> searchUsers(String keyword) { return Mono.just(List.of()); }
        @Override public Mono<String> getLyric(String musicId) { return Mono.just(""); }
        @Override public Mono<List<org.thornex.musicparty.dto.Music>> getPlaylistMusics(String playlistId, int offset, int limit) {
            return org.springframework.web.reactive.function.client.WebClient.create()
                    .get().uri(base + "/page?offset=" + offset).retrieve()
                    .bodyToMono(new org.springframework.core.ParameterizedTypeReference<List<org.thornex.musicparty.dto.Music>>() {});
        }
    }

    /** 锚点 6（最后一条），探针取首尾几个，请求体固定几个字符串。 */
    private static IMusicApiService.RevalidateCursor cursorAt(int anchor) {
        List<String> probes = List.of("0", "3", "6");
        return new IMusicApiService.RevalidateCursor(String.valueOf(anchor), anchor + 1, probes);
    }

    @Test
    void locatingTheAnchorCostsOneProbeAndThenOnePage() {
        FakeApi api = new FakeApi("http://127.0.0.1:" + server.getAddress().getPort());

        var result = api.revalidatePlaylistPage("p", cursorAt(6), 3).block();

        assertThat(result.resynced()).isTrue();
        assertThat(result.anchorPosition()).isEqualTo(6);
        // 4 起步即命中，再取一页真正的差异（7）
        assertThat(requestedOffsets).containsExactly(4, 7);
    }

    @Test
    void missingAnchorIsReportedInsteadOfSilentlyReturningGarbage() {
        FakeApi api = new FakeApi("http://127.0.0.1:" + server.getAddress().getPort());

        // 锚点 99 不在 12 条的集合里
        var result = api.revalidatePlaylistPage("p", cursorAt(99), 3).block();

        assertThat(result.resynced()).isFalse();
    }

    @Test
    void probingStaysBoundedForHugeInput() {
        FakeApi api = new FakeApi("http://127.0.0.1:" + server.getAddress().getPort());

        api.revalidatePlaylistPage("p", new IMusicApiService.RevalidateCursor("99999", 100_000, List.of("0")), 3).block();

        assertThat(requestedOffsets).hasSizeLessThanOrEqualTo(13);
    }
}
