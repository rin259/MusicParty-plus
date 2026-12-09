package org.thornex.musicparty.service.api;

import org.thornex.musicparty.dto.Music;
import org.thornex.musicparty.dto.PlayableMusic;
import org.thornex.musicparty.dto.Playlist;
import org.thornex.musicparty.dto.UserSearchResult;
import org.thornex.musicparty.dto.AlbumSearchResult;
import org.thornex.musicparty.dto.LyricResponse;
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
    default Mono<LyricResponse> getLyricWithTranslation(String musicId) {
        return getLyric(musicId).map(lrc -> new LyricResponse(lrc, ""));
    }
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
     * 刷新用的重取：从「客户端最后见过的那一条」之后接着取。
     *
     * <p>参数刻意做成常数级：只给锚点 id、已加载条数和少量探针 id，
     * 不传整份已载入列表。万级歌单也不会因此产生 MB 级请求体或 O(n) 比对。
     */
    default Mono<RevalidateResult> revalidatePlaylistPage(String playlistId, RevalidateCursor cursor, int limit) {
        RevalidateAnchor anchor = new RevalidateAnchor(cursor, limit);
        return revalidateWithAnchor(playlistId, anchor, limit, cursor.anchorId())
                .map(page -> new RevalidateResult(page, anchor.found(), anchor.position()));
    }

    /** 刷新的结果：page 是锚点之后的候选页；resynced=false 表示没找到锚点，调用方应保留旧数据。 */
    record RevalidateResult(PagedPlaylist page, boolean resynced, int anchorPosition) {}

    /** 内部：带锚点状态地探测，找到后再取真正要比对的那一页。 */
    default Mono<PagedPlaylist> revalidateWithAnchor(String playlistId, RevalidateAnchor anchor, int limit,
                                                     String anchorId) {
        boolean resuming = anchor.found();
        int offset = resuming ? anchor.position() + 1 : anchor.nextProbe();
        return getPlaylistMusicsPaged(playlistId, Math.max(0, offset), limit, false)
                .doOnNext(page -> {
                    if (anchor.found()) return;
                    anchor.observe(page.items(), Math.max(0, offset));
                    anchor.recordProbe(page.items(), Math.max(0, offset));
                })
                .flatMap(page -> {
                    if (!anchor.found()) {
                        if (anchor.exhausted()) return Mono.just(page);
                        return revalidateWithAnchor(playlistId, anchor, limit, anchorId);
                    }
                    if (!resuming) {
                        // 刚刚命中锚点：再从锚点之后取真正要比对的那一页
                        return revalidateWithAnchor(playlistId, anchor, limit, anchorId);
                    }
                    return Mono.just(page);
                });
    }

    /** 在原始页里定位「客户端最后见过的那条」，找到就记下它的真实下标。 */
    static boolean sameFingerprint(Music music, PlaylistFingerprint fingerprint) {
        return music != null && fingerprint != null
                && fingerprint.id().equals(music.id())
                && java.util.Objects.equals(fingerprint.name(), music.name());
    }

    /**
     * 客户端带来的刷新线索，大小固定、与已加载条数无关。
     *
     * @param anchorId 最后见到的曲目 id
     * @param size     已加载条数（只在锚点丢失时用于兜底定位）
     * @param probes   少量探针 id（首、四分之一、…、尾），用于判断当前页在锚点的哪一侧
     */
    record RevalidateCursor(String anchorId, int size, java.util.List<String> probes) {}

    /**
     * 刷新时跨请求共享的锚点：客户端看到的最后一条曲目在服务端的真实位置。
     *
     * <p>找到锚点之前的候选页并不比旧数据新，只有跨过锚点之后的页才有意义。
     * 探测用「插值 + 有界回退」：先按已加载长度猜，再用探针判断方向，最多
     * {@link #MAX_PROBES} 次——万级歌单也只是多探几页，而不是把整份翻一遍。
     */
    final class RevalidateAnchor {
        private final String anchorId;
        private final int size;
        private final int pageLimit;
        private final java.util.List<String> probeIds;
        private final java.util.Set<String> probeSet;
        private final java.util.concurrent.atomic.AtomicInteger position = new java.util.concurrent.atomic.AtomicInteger(-1);
        private final java.util.concurrent.atomic.AtomicBoolean found = new java.util.concurrent.atomic.AtomicBoolean(false);
        private final java.util.concurrent.atomic.AtomicInteger probe = new java.util.concurrent.atomic.AtomicInteger(-1);
        /** 二分搜索的上下界（服务端下标）。 */
        private volatile int lo = 0;
        private volatile int hi = Integer.MAX_VALUE / 4;
        private final java.util.concurrent.atomic.AtomicInteger hops = new java.util.concurrent.atomic.AtomicInteger();
        private static final int MAX_PROBES = 8;

        public RevalidateAnchor(RevalidateCursor cursor, int limit) {
            RevalidateCursor safe = cursor == null ? new RevalidateCursor(null, 0, java.util.List.of()) : cursor;
            this.anchorId = safe.anchorId();
            this.size = Math.max(0, safe.size());
            this.pageLimit = Math.max(1, limit);
            this.probeIds = safe.probes() == null ? java.util.List.of() : java.util.List.copyOf(safe.probes());
            this.probeSet = java.util.Set.copyOf(this.probeIds);
        }

        public boolean found() { return found.get(); }
        public int position() { return position.get(); }
        public boolean exhausted() { return hops.get() >= MAX_PROBES; }

        public int nextProbe() {
            // 首探从「已加载长度往前一页」开始：锚点通常就在这一带
            if (probe.compareAndSet(-1, Math.max(0, size - pageLimit))) {
                // 锚点最多落在「已加载长度」之前；真实歌单更短时由空页把上界收下来
                hi = Math.max(pageLimit, size);
                return probe.get();
            }
            return probe.get();
        }

        public void observeFromIndex(int index) {
            position.set(index);
            found.set(true);
        }

        /** 逐页查找锚点。 */
        public void observe(List<Music> page, int pageStart) {
            if (found.get() || anchorId == null || page == null) return;
            for (int i = 0; i < page.size(); i++) {
                if (anchorId.equals(page.get(i).id())) {
                    position.set(pageStart + i);
                    found.set(true);
                    return;
                }
            }
        }

        /**
         * 判断当前页在锚点的哪一侧：页里出现探针（说明已经越过已加载范围的后半段）
         * 就往前回退，整页陌生就往前进。
         */
        /**
         * 用探针做一次插值，而不是一页一页挪。
         *
         * <p>探针在「已加载列表」里的下标是已知的；它在服务端页里的真实下标一旦看到，
         * 两者的差就是整份列表的位移量。把位移加到锚点的已知下标上，就能直接跳到
         * 锚点附近——歌单有多长、客户端谎报多少条，都不影响跳的步数。
         */
        public void recordProbe(List<Music> page, int offset) {
            hops.incrementAndGet();
            if (page.isEmpty()) {
                // 越过末尾：真实长度比声称的短，上界收在这里
                hi = Math.min(hi, offset);
            } else {
                lo = Math.max(lo, offset + page.size());
            }
            // 有界二分：无论歌单多长，步数都是 log(长度/页大小)，且不会来回震荡
            if (hi - lo <= pageLimit) {
                probe.set(Math.max(0, hi - pageLimit));
                return;
            }
            probe.set(Math.max(0, (lo + hi) / 2));
        }

        private int indexOfProbe(List<String> ids, String id) {
            if (ids.isEmpty()) return -1;
            int at = ids.indexOf(id);
            if (at < 0) return -1;
            // 探针均匀取自 0..size-1
            if (ids.size() == 1) return 0;
            return (int) Math.floor((double) (size - 1) * at / (ids.size() - 1));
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
