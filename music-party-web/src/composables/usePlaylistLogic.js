import { ref, computed, watch, onScopeDispose } from 'vue';
import { useUserStore } from '../stores/user.js';
import { usePlayerStore } from '../stores/player.js';
import { musicApi as defaultApi } from '../api/music.js';
import { useDebounceFn } from '@vueuse/core';
import { useToast } from './useToast.js';
import { appendUniqueSongs, playlistPageInfo } from '../logic/listPaging.js';
import { reconcileAfterAnchor, buildRevalidateCursor, reconcileHead, toFingerprint, trimUnconfirmedTail } from '../logic/revalidateDiff.js';
import {
    readPlaylistCache,
    writePlaylistCache,
    updatePlaylistScrollTop,
    getUserPlaylistsCache,
    setUserPlaylistsCache
} from '../logic/playlistCache.js';

export function usePlaylistLogic(platformRef, songsRef, listModeRef, loadingRef,
    { api = defaultApi, user = null, player = null, notify = null } = {}) {
    const musicApi = api;
    const userStore = user || useUserStore();
    const playerStore = player || usePlayerStore();
    const { error, success } = notify || useToast();

    // State
    const playlists = ref([]);
    const currentPlaylistId = ref(null);
    const searchUserKeyword = ref('');
    const userSearchResults = ref([]);
    const isSearchingUser = ref(false);
    const userSearchAttempted = ref(false);   // 用于区分「还没搜」和「搜了但没有」
    // 歌单刷新：重新核对已加载的曲目，但不先清空——加载一个长歌单要几分钟，
    // 刷掉再重来等于把用户已经等到的数据扔掉
    const refreshState = ref({ active: false, done: 0, target: 0 });
    const isPlaylistsLoading = ref(false);

    // 歌单缓存：切走时保存，切回时同步还原（含滚动位置）
    let viewportScrollTop = 0;
    let pendingRestoreScrollTop = 0;
    let updateScrollTimer = null;
    const setPlaylistScrollTop = (value) => {
        const top = Math.max(0, Number(value) || 0);
        viewportScrollTop = top;
        // 关键：滚动时防抖持久化，保证刷新标签页（F5）或异常关闭时滚动位置不丢
        if (currentPlaylistId.value && listModeRef.value === 'playlist') {
            const plat = platformRef.value;
            const pid = currentPlaylistId.value;
            if (updateScrollTimer) clearTimeout(updateScrollTimer);
            updateScrollTimer = setTimeout(() => {
                updateScrollTimer = null;
                if (currentPlaylistId.value === pid && platformRef.value === plat && listModeRef.value === 'playlist') {
                    updatePlaylistScrollTop(plat, pid, top);
                }
            }, 250);
        }
    };
    const takeRestoreScrollTop = () => {
        const value = pendingRestoreScrollTop;
        pendingRestoreScrollTop = 0;
        return value;
    };

    // Pagination
    const offset = ref(0);
    const hasMore = ref(true);
    const isLoadingMore = ref(false);
    const limit = computed(() => platformRef.value === 'bilibili' ? 20 : 50);
    let generation = 0;
    let pageRequest = null;
    let bulkLoading = false;
    const context = () => ({ generation, platform: platformRef.value, pid: currentPlaylistId.value, mode: listModeRef.value });
    const isCurrent = c => c.generation === generation && c.platform === platformRef.value
        && c.pid === currentPlaylistId.value && c.mode === listModeRef.value && c.mode === 'playlist';
    const cancelPlaylistRequests = () => {
        generation++;
        pageRequest = null;
        bulkLoading = false;
        clearTimeout(updateScrollTimer);
        isLoadingMore.value = false;
        loadingRef.value = false;
        refreshState.value = { active: false, done: 0, target: 0 };
    };
    watch([platformRef, currentPlaylistId, listModeRef], cancelPlaylistRequests, { flush: 'sync' });
    onScopeDispose(cancelPlaylistRequests);

    const bindings = computed(() => userStore.bindings);

    // 获取用户歌单。
    // 服务端生成一份 SoundCloud 歌单列表要 1~4 秒，而列表内容几乎不变：
    //  - 会话内缓存：切回同一平台时先显示上次结果，后台再刷新（不白屏、不重复等）
    //  - 请求序号：切平台后迟到的响应直接丢弃，不能覆盖当前平台的列表
    const playlistsCache = new Map();
    const playlistsCacheAt = new Map();    // key -> 上次取到的时间
    const PLAYLISTS_FRESH_MS = 60_000;     // 与服务端缓存同寿命：一分钟内切回无需再问
    const playlistsInFlight = new Map();   // key -> 同一个请求，避免预热和正式加载各打一次
    let playlistsRequestSeq = 0;

    const requestPlaylists = (platform, uid) => {
        const key = `${platform}:${uid}`;
        const running = playlistsInFlight.get(key);
        if (running) return running;
        const request = musicApi.getUserPlaylists(platform, uid);
        playlistsInFlight.set(key, request);
        request.catch(() => {}).finally(() => playlistsInFlight.delete(key));
        return request;
    };

    const fetchPlaylists = async () => {
        const platform = platformRef.value;
        const uid = bindings.value[platform];
        // 先占号：即使这个平台没绑定（下面直接 return），也要让上一平台的在途请求作废
        const seq = ++playlistsRequestSeq;
        if (!uid) {
            playlists.value = [];
            isPlaylistsLoading.value = false;
            return;
        }

        const key = `${platform}:${uid}`;
        let cached = playlistsCache.get(key);
        if (!cached) {
            // 进程内存没有，从 localStorage 恢复，使刷新标签页也能瞬间显示
            const persistent = getUserPlaylistsCache(platform, uid);
            if (persistent) {
                cached = persistent;
                playlistsCache.set(key, cached);
                playlistsCacheAt.set(key, Date.now() - (PLAYLISTS_FRESH_MS / 2));
            }
        }
        playlists.value = cached || [];
        if (cached && Date.now() - (playlistsCacheAt.get(key) || 0) < PLAYLISTS_FRESH_MS) {
            // 一分钟内刚取过：直接用缓存，不再发请求
            isPlaylistsLoading.value = false;
            return;
        }

        isPlaylistsLoading.value = !cached;   // 有缓存就静默刷新，不再用 spinner 盖住列表
        try {
            const data = await requestPlaylists(platform, uid);
            if (seq !== playlistsRequestSeq) return;   // 已切到别的平台，丢弃过期响应
            playlists.value = data || [];
            playlistsCache.set(key, playlists.value);
            playlistsCacheAt.set(key, Date.now());
            setUserPlaylistsCache(platform, uid, playlists.value);
        } catch (e) {
            if (seq !== playlistsRequestSeq) return;
            console.error(e);
            // 失败不清空：有旧列表就继续用，别让用户对着空面板
            if (e.response?.data?.message) {
                error(e.response.data.message);
            }
        } finally {
            if (seq === playlistsRequestSeq) isPlaylistsLoading.value = false;
        }
    };

    /**
     * 预热已绑定平台的歌单列表（打开「添加歌曲」时调用）。
     * SoundCloud 冷启动要 1.5 秒左右，提前在后台取好，用户真正切过去时列表已经在缓存里。
     * 只写缓存，不碰当前 UI 状态，避免和正常流程抢 playlists/isPlaylistsLoading。
     */
    const prefetchPlaylists = () => {
        Object.entries(bindings.value || {}).forEach(([platform, uid]) => {
            if (!platform || !uid) return;
            const key = `${platform}:${uid}`;
            if (playlistsCache.has(key)) return;
            const persistent = getUserPlaylistsCache(platform, uid);
            if (persistent) {
                playlistsCache.set(key, persistent);
                playlistsCacheAt.set(key, Date.now());
                return;
            }
            requestPlaylists(platform, uid)
                .then((data) => {
                    if (!Array.isArray(data)) return;
                    playlistsCache.set(key, data);
                    playlistsCacheAt.set(key, Date.now());
                    setUserPlaylistsCache(platform, uid, data);
                })
                .catch(() => { /* 预热失败无所谓，切过去时会正常重试 */ });
        });
    };

    // 搜索用户 (用于绑定)
    const searchUser = async () => {
        if (!searchUserKeyword.value) return;
        const source = platformRef.value;
        const query = searchUserKeyword.value;
        isSearchingUser.value = true;
        userSearchAttempted.value = false;
        userSearchResults.value = [];
        try {
            const data = await musicApi.searchUser(source, query);
            if (source !== platformRef.value || query !== searchUserKeyword.value) return;
            userSearchResults.value = data || [];
            userSearchAttempted.value = true;
        } catch (e) {
            if (source !== platformRef.value || query !== searchUserKeyword.value) return;
            console.error(e);
            if (e.response?.data?.message) {
                error(e.response.data.message);
            } else {
                error('User Search Failed');
            }
        } finally {
            if (source === platformRef.value) isSearchingUser.value = false;
        }
    };

    // 绑定用户并刷新
    const bindUser = (user) => {
        playerStore.bindAccount(platformRef.value, user.id);
        userStore.saveBindingProfile(platformRef.value, { name: user.name, avatarUrl: user.avatarUrl });
        userSearchResults.value = [];
        userSearchAttempted.value = false;
        searchUserKeyword.value = '';
        // 不再手动 fetchPlaylists()：bindings 的 deep watch 会触发一次，
        // 手动调用只会让同一份列表请求两次（各 1~4 秒）
    };

    // 分页获取歌单歌曲 (核心复杂逻辑)
    const fetchSongsPage = async () => {
        if (!currentPlaylistId.value || listModeRef.value !== 'playlist' || refreshState.value.active) return;
        if (pageRequest) return pageRequest;
        const c = context();
        const startOffset = offset.value;
        const pageLimit = limit.value;
        const request = (async () => {
        try {
            const response = await musicApi.getPlaylistSongsPage(
                c.platform,
                c.pid,
                startOffset,
                pageLimit
            );
            if (!isCurrent(c)) return;
            const page = playlistPageInfo(response, startOffset, pageLimit);
            const { items, fresh, valid } = appendUniqueSongs(songsRef.value, page.raw, c.platform);
            offset.value = page.nextOffset;
            hasMore.value = page.hasMore && !(valid > 0 && fresh.length === 0);
            songsRef.value = items;
            // 增量拉取后同步缓存；但空结果绝不覆盖——失败的加载不能把已有数据刷掉
            if (songsRef.value.length > 0) saveCurrentPlaylist();

        } catch (e) {
            if (!isCurrent(c)) return;
            console.error("Fetch songs failed", e);
            // 失败时不再静默：给出可见反馈，并且不要一路滚到底还显示「还有更多」
            const detail = e?.response?.data?.message || e?.message || '未知错误';
            error('加载歌单失败（' + detail + '）');
            // A transport failure is not end-of-list; retain cursor for explicit retry.
            return false;
        }
        })();
        pageRequest = request;
        try { return await request; }
        finally { if (pageRequest === request) pageRequest = null; }
    };

    /** 把当前歌单的曲目、分页状态与滚动位置写进缓存（切走/关闭时调用） */
    const saveCurrentPlaylist = (platformOverride) => {
        if (!currentPlaylistId.value || listModeRef.value !== 'playlist') return;
        if (!songsRef.value.length) return;   // 空列表不落盘：防止失败加载污染缓存
        writePlaylistCache(platformOverride || platformRef.value, currentPlaylistId.value, {
            songs: songsRef.value,
            offset: offset.value,
            hasMore: hasMore.value,
            scrollTop: viewportScrollTop
        });
    };

    /**
     * 刷新当前歌单：拿「已加载曲目的指纹」让服务端从锚点续取，只比对锚点之后的差异。
     *
     * 刷新不等于重下：已经到手的曲目直接按指纹留在原位，只有源那边真的新增/删除/换位
     * 的条目才会出现在请求里。所以长歌单也不用再把整份拉一遍，耗时只跟「变动量」有关。
     * 期间旧列表始终可见，全部核对完才一次性替换。
     */
    const refreshPlaylist = async () => {
        const pid = currentPlaylistId.value;
        const plat = platformRef.value;
        if (!pid) {
            error('先选一个歌单再刷新');
            return;
        }
        if (refreshState.value.active) {
            error('正在刷新中，请稍候');
            return;
        }
        if (listModeRef.value !== 'playlist') return;
        cancelPlaylistRequests(); // invalidate an older pagination response before refreshing
        const c = context();
        const pageLimit = limit.value;
        // 历史遗留的 loading 标志可能卡住（滚动加载被打断等），刷新时复位，避免「点了没反应」
        isLoadingMore.value = false;
        loadingRef.value = false;

        const baseline = songsRef.value.slice();
        // 请求里只带锚点与少量探针：与歌单规模无关，万级也不会变大
        const cursorInfo = buildRevalidateCursor(baseline, plat);
        // seen 只在本地维护，用于定位锚点；不进请求体
        const seen = baseline.map(toFingerprint);
        const target = baseline.length;
        refreshState.value = { active: true, done: 0, target };
        isLoadingMore.value = true;   // 刷新期间挡住滚动分页，避免两路请求混流

        // 声明在 try 之外：出错时也要能如实报告「已经改了多少」
        let added = 0;
        try {
            // 第一轮不带锚点，拿到候选页与锚点位置；之后按服务端游标一页页往下，
            // 每页都与基准按 id 求差，结果立即应用（旧列表不清空）。
            let cursor = null;
            let resynced = false;
            let serverHasMore = true;
            let rounds = 0;
            let confirmed = 0;
            let quiet = 0;

            // 先补头部：新收藏是插在列表最前面的，锚点续取只往后看，看不到它们。
            try {
                // 头部这一页必须穿透缓存，否则新收藏要等 TTL 过期才看得见。
                // 其余页继续吃缓存——那才是「复用已有歌单缓存」的意义。
                const headRes = await musicApi.getPlaylistSongsPage(plat, pid, 0, pageLimit, true);
                if (!isCurrent(c)) return;
                const headRaw = Array.isArray(headRes?.data) ? headRes.data : [];
                const headOutcome = reconcileHead(songsRef.value, headRaw, plat);
                if (headOutcome.added > 0) {
                    songsRef.value = headOutcome.songs;
                    added += headOutcome.added;
                    // 头部一抖，锚点也要跟着换：新的最后一条仍然是原来的最后一条
                    saveCurrentPlaylist();
                }
            } catch (e) {
                console.warn('[refresh] head check failed', pid, e);
            }

            while (rounds++ < MAX_REVALIDATE_ROUNDS) {
                // 首轮（或还没定位到锚点）用重取端点；定位之后普通分页就够了，
                // 不必每页再找一遍锚点——那等于每页扫两趟。
                const res = resynced && cursor != null
                    ? await musicApi.getPlaylistSongsPage(plat, pid, cursor, pageLimit)
                    : await musicApi.revalidatePlaylistPage(plat, pid, cursorInfo, pageLimit);
                if (!isCurrent(c)) return;
                const raw = Array.isArray(res?.data) ? res.data : [];
                const headers = res?.headers || {};
                if (headers['x-playlist-resynced'] === 'true') resynced = true;
                serverHasMore = headers['x-playlist-has-more'] === 'true';
                const nextHeader = Number(headers['x-playlist-next-offset']);
                cursor = Number.isFinite(nextHeader) ? nextHeader : null;

                if (resynced) {
                    const outcome = reconcileAfterAnchor(songsRef.value, seen, raw, plat);
                    songsRef.value = outcome.songs;
                    confirmed += outcome.confirmed;
                    added += outcome.added;
                    refreshState.value = { active: true, done: confirmed, target };
                    // 有变动就先落盘，中途切走也不至于丢结果
                    if (outcome.added > 0) saveCurrentPlaylist();
                    // 连续几页都没动静，就没必要陪跑到歌单尽头
                    quiet = outcome.added > 0 || outcome.removed > 0 ? 0 : quiet + 1;
                    if (quiet >= QUIET_PAGES) break;
                    // 游标越过「已加载长度」说明手里这段核完了；但要再看一页，
                    // 确认后面有没有被追加的新歌（很多歌单是往后加的）。
                    if (cursor != null && cursor >= target && outcome.added === 0) break;
                }
                if (!serverHasMore) break;
                if (!resynced && raw.length === 0) break;
                if (!resynced && cursor == null) break;
            }
            // 锚点没定位到不等于刷新失败：头部合并可能已经带进了新收藏。
            // 之前这里直接 throw，结果列表明明更新了，还弹「失败、已保留原数据」。
            const anchorMissing = !resynced;
            if (!anchorMissing) {
                // 收尾：去掉本轮没被确认、也不在源里的残留（尾部被删的情况）
                const tail = trimUnconfirmedTail(songsRef.value, seen, confirmed);
                if (tail.length !== songsRef.value.length) songsRef.value = tail;
            }
            offset.value = songsRef.value.length;
            hasMore.value = serverHasMore;
            saveCurrentPlaylist();

            const removed = Math.max(0, baseline.length - songsRef.value.length);
            if (anchorMissing && added === 0 && removed === 0) {
                error('刷新未完成：源未返回锚点，列表保持不变');
            } else if (anchorMissing) {
                success(`刷新完成（部分）：新增 ${added} 首，移除 ${removed} 首`);
            } else {
                success(`刷新完成：新增 ${added} 首，移除 ${removed} 首`);
            }
        } catch (e) {
            console.warn('[refresh] failed', pid, offset.value, e);
            if (isCurrent(c)) {
                const detail = e?.response?.data?.message || e?.message || '未知错误';
                // 头部已经合并过就不能再说「保留原数据」——列表确实变了
                const removed = Math.max(0, baseline.length - songsRef.value.length);
                if (added > 0 || removed > 0) {
                    saveCurrentPlaylist();
                    success(`刷新完成（部分）：新增 ${added} 首，移除 ${removed} 首`);
                } else {
                    error('刷新歌单失败（' + detail + '），已保留原数据');
                }
            }
        } finally {
            if (isCurrent(c)) {
                isLoadingMore.value = false;
                refreshState.value = { active: false, done: refreshState.value.done, target: refreshState.value.target };
            }
        }
    };

    const MAX_REVALIDATE_ROUNDS = 40;
    /** 连续这么多页没有任何增减就认为后面也没事，提前收工。 */
    const QUIET_PAGES = 3;

    // 点击歌单：命中缓存则同步还原，不再重新拉取
    const loadPlaylist = async (pid) => {
        const platform = platformRef.value;
        saveCurrentPlaylist();

        listModeRef.value = 'playlist';
        currentPlaylistId.value = pid;
        cancelPlaylistRequests(); // same-playlist reselect also starts a new generation
        const c = context();

        const cached = readPlaylistCache(platform, pid);
        // 0 首的条目是失败加载的残留，绝不能当命中——否则点击歌单会毫无反应
        if (cached && (cached.songs || []).length > 0) {
            songsRef.value = appendUniqueSongs([], cached.songs, platform).items;
            // offset 是「下一页的 id 偏移」，可能大于已显示条数（有曲目不可用），
            // 所以优先用缓存里保存的值
            offset.value = Number.isFinite(cached.offset) ? cached.offset : songsRef.value.length;
            // Respect completed pages: reopening a cached list must not probe its tail again.
            hasMore.value = cached.hasMore !== false;
            if (isCurrent(c)) loadingRef.value = false;
            viewportScrollTop = cached.scrollTop || 0;
            pendingRestoreScrollTop = cached.scrollTop || 0;
            return true;
        }

        songsRef.value = [];
        offset.value = 0;
        hasMore.value = true;
        // 全新加载：视口回到顶部（否则会把上一个歌单的滚动位置写进这个歌单的缓存）
        viewportScrollTop = 0;
        pendingRestoreScrollTop = 0;
        loadingRef.value = true;

        try {
            await fetchSongsPage();
            return isCurrent(c);
        } finally {
            if (isCurrent(c)) loadingRef.value = false;
        }
    };

    // 滚动加载
    const loadMoreSongs = async () => {
        if (listModeRef.value !== 'playlist' || bulkLoading || refreshState.value.active
            || !hasMore.value || isLoadingMore.value || loadingRef.value) return;
        isLoadingMore.value = true;
        const c = context();
        try { return await fetchSongsPage(); }
        finally { if (isCurrent(c)) isLoadingMore.value = false; }
    };
    const debouncedScroll = useDebounceFn((c, el) => {
        if (isCurrent(c) && el.scrollHeight - el.scrollTop - el.clientHeight < 100) return loadMoreSongs();
    }, 200);
    const handleScroll = (event) => debouncedScroll(context(), event.target);

    const loadRemainingSongs = async () => {
        if (!currentPlaylistId.value || isLoadingMore.value || loadingRef.value) return;
        const c = context();
        bulkLoading = true;
        isLoadingMore.value = true;
        try {
            // 保险丝：极端情况下（服务端一直说还有）也不会无限循环
            for (let guard = 0; guard < 100 && isCurrent(c) && hasMore.value; guard++) {
                if (await fetchSongsPage() === false) break;
            }
        } finally {
            if (isCurrent(c)) { isLoadingMore.value = false; bulkLoading = false; }
        }
    };

    // 监听平台切换 -> 刷新歌单列表
    watch(platformRef, (next, prev) => {
        // 换平台 = 离开当前歌单：必须按「旧平台」保存，否则会把旧歌单写进新平台的键；
        // 也不能把 viewportScrollTop 清零——那是刚存下的滚动位置，清零后再回来就跳到顶部。
        if (prev) saveCurrentPlaylist(prev);
        // 关键：旧平台的歌单 ID 不能继续挂着。否则切到新平台后 REFRESH LIST
        // 会拿「网易云的 ID」去请求 SoundCloud，返回 0 首，看起来像按钮坏了。
        currentPlaylistId.value = null;
        offset.value = 0;
        hasMore.value = true;
        isLoadingMore.value = false;
        refreshState.value = { active: false, done: 0, target: 0 };
        isSearchingUser.value = false;
        userSearchResults.value = [];
        userSearchAttempted.value = false;
    });

    // 绑定是原地改对象属性（bindings.value[platform] = id），ref 本身不变，
    // 不加 deep 的话 watch 永远不触发——绑定成功后列表不会刷新。
    watch([platformRef, bindings], () => {
        fetchPlaylists();
    }, { immediate: true, deep: true });

    return {
        playlists,
        currentPlaylistId,
        searchUserKeyword,
        userSearchResults,
        isSearchingUser,
        userSearchAttempted,
        isPlaylistsLoading,
        hasMore,
        isLoadingMore,
        bindings,
        searchUser,
        bindUser,
        prefetchPlaylists,
        saveCurrentPlaylist,
        refreshPlaylist,
        refreshState,
        setPlaylistScrollTop,
        takeRestoreScrollTop,
        loadPlaylist,
        handleScroll,
        loadRemainingSongs,
        cancelPlaylistRequests,
        loadMoreSongs
    };
}
