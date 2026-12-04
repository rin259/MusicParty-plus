package org.thornex.musicparty.service.api;

import org.thornex.musicparty.dto.Music;
import org.thornex.musicparty.dto.PlayableMusic;
import org.thornex.musicparty.dto.Playlist;
import org.thornex.musicparty.dto.UserSearchResult;
import org.thornex.musicparty.dto.AlbumSearchResult;
import org.thornex.musicparty.service.LocalCacheService.DownloadPriority;
import reactor.core.publisher.Mono;

import java.util.List;

public interface IMusicApiService {
    String getPlatformName();
    Mono<List<Music>> searchMusic(String keyword);
    Mono<PlayableMusic> getPlayableMusic(String musicId);
    /** Admission must not resolve stream URLs, validate/download audio, or start prefetch. */
    default Mono<Music> getMusicMetadata(String musicId) {
        return Mono.error(new UnsupportedOperationException("Metadata lookup is not supported"));
    }
    Mono<List<Playlist>> getUserPlaylists(String userId);
    Mono<List<Music>> getPlaylistMusics(String playlistId, int offset, int limit);
    Mono<List<UserSearchResult>> searchUsers(String keyword);
    Mono<String> getLyric(String musicId);
    default void prefetchMusic(String musicId) { prefetchMusic(musicId, DownloadPriority.NORMAL); }
    default void prefetchMusic(String musicId, DownloadPriority priority) {};
    default Mono<List<AlbumSearchResult>> searchAlbums(String keyword) { return Mono.just(List.of()); }
    default Mono<List<Music>> getAlbumMusics(String albumId) { return Mono.just(List.of()); }
    default Mono<List<Music>> searchMusic(String keyword, int offset, int limit) { return searchMusic(keyword); }

    /**
     * 歌单条目指纹：只含「这条曲目还在、以及它的元数据」，用于刷新时比对差异。
     * 不含封面/时长这类可变的展示字段之外的顺序信息。
     */
    record PlaylistFingerprint(String id, String name, List<String> artists) {}

    /**
     * 刷新用的重取：拿这份指纹对应的那一页原始数据。
     *
     * <p>按「指纹前缀」而不是按条数定位——源在刷新期间插入或删除条目时，
     * 用下标续取会整页错位，用「最后一次见到的曲目」当锚点才不会跳歌。
     * 默认实现按 offset 取；索引稳定的平台可以直接复用。
     */
    default Mono<PagedPlaylist> revalidatePlaylistPage(String playlistId, List<PlaylistFingerprint> seen, int limit) {
        return getPlaylistMusicsPaged(playlistId, seen == null ? 0 : seen.size(), limit, false);
    }

    default Mono<PagedPlaylist> revalidatePlaylistPage(String playlistId, List<PlaylistFingerprint> seen, int limit,
                                                       RevalidateAnchor anchor) {
        // 首轮先从「锚点估计位置」附近探，而不是从头扫：已加载越多、从头扫越久，
        // 那正好是最该省的场景。命中锚点之后才开始比对。
        boolean resuming = anchor != null && anchor.found();
        int offset = resuming ? anchor.position() + 1 : anchor.nextProbe(limit);
        return getPlaylistMusicsPaged(playlistId, Math.max(0, offset), limit, false)
                .doOnNext(page -> {
                    if (anchor == null || anchor.found()) return;
                    anchor.observe(page.items(), Math.max(0, offset));
                    anchor.recordProbe(page.items(), seen, Math.max(0, offset), limit);
                })
                .flatMap(page -> {
                    if (anchor != null && !anchor.found()) {
                        if (anchor.exhausted()) return Mono.just(page);
                        return revalidatePlaylistPage(playlistId, seen, limit, anchor);
                    }
                    if (!resuming) {
                        // 刚刚命中锚点：再从锚点之后取真正要比对的那一页
                        return revalidatePlaylistPage(playlistId, seen, limit, anchor);
                    }
                    return Mono.just(page);
                });
    }

    /** 在原始页里定位「客户端最后见过的那条」，找到就记下它的真实下标。 */
    static boolean sameFingerprint(Music music, PlaylistFingerprint fingerprint) {
        if (music == null || fingerprint == null) return false;
        if (!fingerprint.id().equals(music.id())) return false;
        return java.util.Objects.equals(fingerprint.name(), music.name());
    }

    /**
     * 刷新时跨请求共享的锚点：客户端看到的最后一条曲目在服务端的真实位置。
     *
     * <p>刷新要按「服务端的顺序」比对，才能识别插入/删除/换位。找到锚点之前的
     * 候选页并不比旧数据新，只有跨过锚点之后的页才有意义——这是本类存在的原因。
     */
    final class RevalidateAnchor {
        private final List<PlaylistFingerprint> seen;
        private final java.util.concurrent.atomic.AtomicInteger position;
        private final java.util.concurrent.atomic.AtomicBoolean found;

        public RevalidateAnchor(List<PlaylistFingerprint> seen) {
            this.seen = seen == null ? List.of() : List.copyOf(seen);
            this.position = new java.util.concurrent.atomic.AtomicInteger(-1);
            this.found = new java.util.concurrent.atomic.AtomicBoolean(false);
        }

        /** 下一次试探的位置；从「已加载长度减去一页」开始，逐步向两侧收敛。-1 表示还没初始化。 */
        private final java.util.concurrent.atomic.AtomicInteger probe = new java.util.concurrent.atomic.AtomicInteger(-1);
        private final java.util.concurrent.atomic.AtomicInteger hops = new java.util.concurrent.atomic.AtomicInteger();
        private static final int MAX_PROBES = 12;

        public List<PlaylistFingerprint> seen() { return seen; }

        public int nextProbe(int limit) {
            // 首次从「已加载范围的最后一页」开始猜：锚点通常就在这里附近
            int seed = Math.max(0, seen.size() - Math.max(1, limit));
            return probe.compareAndSet(-1, seed) ? probe.get() : probe.get();
        }

        public boolean exhausted() { return hops.get() >= MAX_PROBES; }

        /**
         * 根据这一页落在锚点的哪一侧，决定下一次往哪边探。
         * 页里有已见曲目（但没命中锚点）说明已经越过锚点，往回退；整页都陌生说明还没到，往前推。
         */
        public void recordProbe(List<Music> page, List<PlaylistFingerprint> seen, int offset, int limit) {
            hops.incrementAndGet();
            java.util.Set<String> known = new java.util.HashSet<>();
            for (PlaylistFingerprint fingerprint : seen) known.add(fingerprint.id());
            boolean anyKnown = page.stream().anyMatch(music -> known.contains(music.id()));
            int next = anyKnown ? offset - limit : offset + limit;
            probe.set(Math.max(0, next));
        }
        public boolean found() { return found.get(); }
        public int position() { return position.get(); }

        /** 服务端自己算出了锚点位置时用这个（例如它本来就有完整的 id 顺序）。 */
        public void observeFromIndex(int index) {
            position.set(index);
            found.set(true);
        }

        /** 逐页查找锚点。 */
        public void observe(List<Music> page, int pageStart) {
            if (found.get() || seen.isEmpty() || page == null) return;
            PlaylistFingerprint last = seen.get(seen.size() - 1);
            for (int i = 0; i < page.size(); i++) {
                if (sameFingerprint(page.get(i), last)) {
                    position.set(pageStart + i);
                    found.set(true);
                    return;
                }
            }
        }
    }

    /** 歌单分页结果：items + 下一页的偏移 + 是否还有（应对「部分曲目不可用」导致的短页）。 */
    record PagedPlaylist(java.util.List<Music> items, int nextOffset, boolean hasMore) {
        /** 统一语义：本页是否满 = 是否还有下一页。手写 hasMore 是这类 bug 的温床。 */
        public static PagedPlaylist of(java.util.List<Music> items, int offset, int limit) {
            int size = items == null ? 0 : items.size();
            return new PagedPlaylist(items == null ? java.util.List.of() : items,
                    offset + size, size >= Math.max(1, limit));
        }
    }

    default Mono<PagedPlaylist> getPlaylistMusicsPaged(String playlistId, int offset, int limit) {
        return getPlaylistMusicsPaged(playlistId, offset, limit, false);
    }

    default Mono<PagedPlaylist> getPlaylistMusicsPaged(String playlistId, int offset, int limit, boolean refresh) {
        return getPlaylistMusics(playlistId, offset, limit)
                // 没有精确元数据的平台：按「本页是否满」推断，绝不能写死 false，
                // 否则网易云/B站这类超过一页的歌单会立刻被判为到底。
                .map(items -> PagedPlaylist.of(items, offset, limit));
    }

    /** 由曲目 ID 反查用户可读的源站页面地址；拼不出页面的平台返回空。 */
    default Mono<String> resolvePageUrl(String musicId) { return Mono.empty(); }
}
