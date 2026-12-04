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

/** 刷新只从锚点续取，不整份重拉。 */
class RevalidatePlaylistTest {

    private HttpServer server;
    private final List<Integer> requestedOffsets = new ArrayList<>();
    private final AtomicInteger pagesServed = new AtomicInteger();
    private ExecutorService executor;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        // /page?offset=N 每页固定 3 条，id 为 N..N+2，总共 12 条
        server.createContext("/page", exchange -> {
            String query = exchange.getRequestURI().getQuery();
            int offset = Integer.parseInt(query.replaceAll(".*offset=(\\d+).*", "$1"));
            requestedOffsets.add(offset);
            int from = Math.min(offset, 12);
            int to = Math.min(12, offset + 3);
            StringBuilder sb = new StringBuilder();
            for (int i = from; i < to; i++) {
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
    void stop() {
        server.stop(0);
        executor.shutdownNow();
    }

    /** 桩：每页就是一段固定条数的数据，hasMore 按是否取满。 */
    private static final class FakeApi implements IMusicApiService {
        final String base;
        FakeApi(String base) { this.base = base; }

        @Override public String getPlatformName() { return "fake"; }
        @Override public Mono<List<org.thornex.musicparty.dto.Music>> searchMusic(String keyword) { return Mono.just(List.of()); }
        @Override public Mono<org.thornex.musicparty.dto.PlayableMusic> getPlayableMusic(String musicId) { return Mono.empty(); }
        @Override public Mono<List<org.thornex.musicparty.dto.Playlist>> getUserPlaylists(String userId) { return Mono.just(List.of()); }
        @Override public Mono<List<org.thornex.musicparty.dto.UserSearchResult>> searchUsers(String keyword) { return Mono.just(List.of()); }
        @Override public Mono<String> getLyric(String musicId) { return Mono.just(""); }

        @Override
        public Mono<List<org.thornex.musicparty.dto.Music>> getPlaylistMusics(String playlistId, int offset, int limit) {
            return org.springframework.web.reactive.function.client.WebClient.create()
                    .get().uri(base + "/page?offset=" + offset)
                    .retrieve().bodyToMono(new org.springframework.core.ParameterizedTypeReference<List<org.thornex.musicparty.dto.Music>>() {});
        }
    }

    private List<IMusicApiService.PlaylistFingerprint> fingerprints(int count) {
        List<IMusicApiService.PlaylistFingerprint> out = new ArrayList<>();
        for (int i = 0; i < count; i++) out.add(new IMusicApiService.PlaylistFingerprint(String.valueOf(i), "n" + i, List.of()));
        return out;
    }

    @Test
    void firstRoundWalksForwardUntilTheAnchorThenStopsThere() {
        FakeApi api = new FakeApi("http://127.0.0.1:" + server.getAddress().getPort());
        var anchor = new IMusicApiService.RevalidateAnchor(fingerprints(7)); // 最后一条是 id 6

        api.revalidatePlaylistPage("p", fingerprints(7), 3, anchor).block();

        assertThat(anchor.found()).isTrue();
        assertThat(anchor.position()).isEqualTo(6);
        // 从「已加载长度减一页」(4) 起步就撞上锚点，再取一页差异(7)。
        // 不再从 0 线性扫——已加载越多越省。
        assertThat(requestedOffsets).containsExactly(4, 7);
        assertThat(anchor.found()).isTrue();
    }

    @Test
    void secondRoundResumesRightAfterTheAnchor() {
        FakeApi api = new FakeApi("http://127.0.0.1:" + server.getAddress().getPort());
        var anchor = new IMusicApiService.RevalidateAnchor(fingerprints(7));
        api.revalidatePlaylistPage("p", fingerprints(7), 3, anchor).block();
        requestedOffsets.clear();

        var page = api.revalidatePlaylistPage("p", fingerprints(7), 3, anchor).block();

        assertThat(requestedOffsets).containsExactly(7);
        assertThat(page.items()).extracting(m -> m.id()).containsExactly("7", "8", "9");
    }
}
