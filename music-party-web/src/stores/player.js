// src/stores/player.js

import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { useUserStore } from './user';
import { useRoomStore } from './room';
import { socketService } from '../services/socket';
import { createSocketSubscriptions, createSocketCallbacks } from '../services/socketHandler'; // 引入新文件
import { musicApi } from '../api/music';
import { WS_DEST } from '../constants/api';
import { STORAGE_KEYS } from '../constants/keys';
import { normalizeLyricPayload } from '../utils/parser';
import { createCommandGate } from '../logic/commandGate';
import { useAccountStore } from './account';

export const usePlayerStore = defineStore('player', () => {
    // === 1. State ===
    const nowPlaying = ref(null);
    const queue = ref([]);
    const isPaused = ref(false);
    const playMode = ref('SEQUENTIAL'); // 'SEQUENTIAL' | 'SHUFFLE' | 'REPEAT_ONE' | 'LIST_LOOP'
    const isShuffle = computed(() => playMode.value === 'SHUFFLE');
    const isRepeatOne = computed(() => playMode.value === 'REPEAT_ONE');
    const isListLoop = computed(() => playMode.value === 'LIST_LOOP');
    const isFairShuffle = ref(true);
    const allowOfflineShuffle = ref(false);
    const isPauseLocked = ref(false);
    const isSkipLocked = ref(false);
    const isPlayModeLocked = ref(false);
    const lyricText = ref('');
    const lyricTranslation = ref('');
    const lyricYrc = ref('');
    const lyricYtlrc = ref('');
    const lyricTtml = ref('');
    const connected = ref(false);
    const isLoading = ref(false);
    const streamListenerCount = ref(0);
    const streamActive = ref(false);
    const lastControlTime = ref(0);
    const remotePosition = ref(0);
    const lastSyncTime = ref(0);
    const localProgress = ref(0);
    const isBuffering = ref(false);
    const isErrorState = ref(false);
    // 浏览器拦截自动播放时置 true：UI 必须显示「点击开启声音」，不能假装在播
    const audioBlocked = ref(false);

    // === 点歌可观测性 ===
    // key = platform:id。提交中 → 服务端回执（QUEUED/FAILED…）→ 队列快照确认。
    const enqueueStates = ref({});
    const pendingEnqueues = ref({});   // requestId -> { key, platform, musicId, at, timer }
    const importJobs = ref({});        // requestId -> ImportProgress
    const ackTimers = new Map();

    const songKey = (platform, musicId) => `${platform}:${musicId}`;

    // 投票切歌相关
    const isVoteSkipEnabled = ref(false);
    const voteSkipThreshold = ref(0.5);
    const voteSkipWaitTime = ref(15);
    const currentVotes = ref(0);
    const eligibleUsers = ref(0);
    // 个人投票状态：房间频道只广播总票数，自己的那颗按钮要能显示「已投票」。
    const hasVoted = ref(false);
    // 已播完的历史：队列播空后这里还能看到刚才放过什么。
    const playHistory = ref([]);

    const config = ref({
        maxQueueSize: 1000,
        maxHistorySize: 50,
        maxUserSongs: 100,
        maxPlaylistImportSize: 100,
        maxChatHistorySize: 1000,
        minChatIntervalMs: 1000,
        maxChatMessageLength: 200,
        neteaseEnabled: true,
        bilibiliEnabled: true,
        soundcloudEnabled: true,
        ytmusicEnabled: true,
        voteSkipEnabled: false,
        voteSkipThreshold: 0.5,
        voteSkipWaitTime: 15
    });

    const userStore = useUserStore();
    const roomStore = useRoomStore();
    const account = useAccountStore();
    const clockOffset = ref(null);
    // 指令节流：冷却期内的点击直接抛弃，不排队、不补送；被抛弃的也不刷新基准。
    // 间隔贴着后端的 CONTROL_COOLDOWN_MS(1000) 走并留 50ms 余裕，每一下送出去
    // 都落在后端的放行窗口内，不会先白送再被「操作太快」拒掉。
    // 三个动作各一条通道，互不挤占。
    const commandGate = createCommandGate({ intervalMs: 1050 });

    // === 2. Logic ===
    const getCurrentProgress = () => {
        if (!nowPlaying.value) return 0;
        const duration = nowPlaying.value.music?.duration || 0;
        // 服务器时间戳锚点若漂移（或本地时钟跳变），推算值会一路涨到荒谬的数字，
        // 界面上就成了 "498774:14:42"。始终夹在时长内。
        const clamp = (ms) => (duration > 0 ? Math.min(Math.max(0, ms), duration) : Math.max(0, ms));
        if (isPaused.value) return clamp(remotePosition.value);
        // 本地简单的推算：服务器给的进度 + (当前时间 -收到包的时间)
        return clamp(remotePosition.value + (Date.now() - lastSyncTime.value));
    };

    const requireAuth = () => {
        if (userStore.isGuest) {
            userStore.showNameModal = true;
            return false;
        }
        return true;
    };

    /** 送一条玩家指令。冷却期内直接丢弃，返回 false。 */
    const sendControl = (key, dest) => {
        if (!requireAuth()) return false;
        if (!commandGate.tryPass(key)) return false;
        lastControlTime.value = Date.now();
        socketService.send(dest);
        return true;
    };

    // === 3. Actions ===

    const syncState = (state) => {
        nowPlaying.value = state.nowPlaying;
        queue.value = state.queue;
        isPaused.value = state.isPaused;
        playMode.value = state.playMode || (state.isShuffle ? 'SHUFFLE' : 'SEQUENTIAL');
        isFairShuffle.value = state.isFairShuffle !== undefined ? state.isFairShuffle : true;
        allowOfflineShuffle.value = state.allowOfflineShuffle || false;
        isPauseLocked.value = state.isPauseLocked || false;
        isSkipLocked.value = state.isSkipLocked || false;
        isPlayModeLocked.value = state.isPlayModeLocked || false;
        isLoading.value = state.isLoading || false;
        streamListenerCount.value = state.streamListenerCount || 0;
        streamActive.value = state.isStreamEnabled || false;

        // 投票状态同步
        isVoteSkipEnabled.value = state.isVoteSkipEnabled || false;
        voteSkipThreshold.value = state.voteSkipThreshold || 0.5;
        voteSkipWaitTime.value = state.voteSkipWaitTime || 15;
        currentVotes.value = state.currentVotes || 0;
        eligibleUsers.value = state.eligibleUsers || 0;
        playHistory.value = state.playHistory || [];

        // 记录服务器发来的进度和收到包的时间
        if (state.nowPlaying) {
            if (Number.isFinite(state.nowPlaying.serverTime)) clockOffset.value = state.nowPlaying.serverTime - performance.now();
            remotePosition.value = state.nowPlaying.currentPosition;
            lastSyncTime.value = Date.now();
        } else {
            remotePosition.value = 0;
        }

        if (state.onlineUsers) {
            userStore.setOnlineUsers(state.onlineUsers);
        }

        if (state.config) {
            config.value = { ...state.config };
        }
    };

    const connect = () => {
        const roomId = roomStore.roomId || 'main';
        const authHeaders = {
            'user-name': localStorage.getItem(STORAGE_KEYS.USERNAME) || '游客',
            'room-id': roomId,
            'room-password': roomStore.passwordFor(roomId) || ''
        };

        // 订阅按房间生成，所有状态都只在本房间频道里
        const subscriptions = createSocketSubscriptions(roomId);

        // 补充 UserMe 的特殊处理 (因为它需要用到 renameUser，如果放在 socketHandler 会导致循环依赖)
        subscriptions[WS_DEST.USER_ME] = (me) => {
            // me: { token, sessionId, name, isGuest }
            userStore.initUser(me.sessionId, me.name, me.isGuest, me.token);
        };

        subscriptions[WS_DEST.USER_ME_UPDATE] = (me) => {
            userStore.initUser(me.sessionId, me.name, me.isGuest, me.token);
        };

        const callbacks = createSocketCallbacks();
        const disconnected = callbacks.onDisconnect;
        callbacks.onDisconnect = (event) => {
            disconnected?.();
            if (event?.code === 4001) account.refresh().catch(() => {});
        };

        socketService.connect(authHeaders, callbacks, subscriptions);
    };

    const refreshIdentity = () => {
        socketService.disconnect();
        connected.value = false;
        userStore.currentUser.sessionId = '';
        connect();
    };

    const tryReconnect = (force = false) => {
        return socketService.forceReconnect(force);
    };

    /** 切房前清空房间内状态，避免上一个房间的队列/聊天残留。 */
    const resetRoomState = () => {
        // 换房/断线时排队的指令已无意义，一起清掉
        commandGate.reset();
        nowPlaying.value = null;
        queue.value = [];
        isPaused.value = false;
        playMode.value = 'SEQUENTIAL';
        isLoading.value = false;
        remotePosition.value = 0;
        lastSyncTime.value = 0;
        localProgress.value = 0;
        audioBlocked.value = false;
        isBuffering.value = false;
        isErrorState.value = false;
        enqueueStates.value = {};
        pendingEnqueues.value = {};
        importJobs.value = {};
        ackTimers.forEach((timer) => clearTimeout(timer));
        ackTimers.clear();
        currentVotes.value = 0;
        eligibleUsers.value = 0;
        hasVoted.value = false;
        playHistory.value = [];
    };

    const disconnect = () => {
        socketService.disconnect();
        connected.value = false;
        resetRoomState();
    };

    // --- 指令发送 ---
    const playNext = () => sendControl('next', WS_DEST.PLAYER_NEXT);
    const togglePause = () => sendControl('pause', WS_DEST.PLAYER_PAUSE);
    const cyclePlayMode = () => sendControl('mode', WS_DEST.PLAYER_SHUFFLE);

    function newRequestId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
        return `r-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }

    const enqueue = (platform, musicId) => {
        if (!requireAuth()) return null;
        const requestId = newRequestId();
        const key = songKey(platform, musicId);
        enqueueStates.value[key] = { state: 'submitting', message: null, at: Date.now() };
        pendingEnqueues.value[requestId] = { key, platform, musicId, at: Date.now() };
        const timer = setTimeout(() => {
            if (!pendingEnqueues.value[requestId]) return;
            delete pendingEnqueues.value[requestId];
            const current = enqueueStates.value[key];
            if (current && current.state === 'submitting') {
                enqueueStates.value[key] = { state: 'failed', message: '服务端无响应（15s），请重试', at: Date.now() };
            }
        }, 15_000);
        ackTimers.set(requestId, timer);
        socketService.send(WS_DEST.ENQUEUE, { platform, musicId, requestId });
        return requestId;
    };

    /** 服务端回执：结束 submitting，落到 queued / failed，并记录真实原因。 */
    const applyEnqueueResult = (result) => {
        if (!result?.requestId) return null;
        const pending = pendingEnqueues.value[result.requestId];
        clearTimeout(ackTimers.get(result.requestId));
        ackTimers.delete(result.requestId);
        if (pending) delete pendingEnqueues.value[result.requestId];

        const key = songKey(result.platform, result.musicId || pending?.musicId);
        const queued = result.status === 'QUEUED';
        enqueueStates.value[key] = {
            state: queued ? 'queued' : 'failed',
            message: result.message || null,
            code: result.status,
            at: Date.now()
        };
        return result;
    };

    const enqueuePlaylist = (platform, playlistId) => {
        if (!requireAuth()) return null;
        const requestId = newRequestId();
        importJobs.value[requestId] = {
            requestId, platform, listId: playlistId, kind: 'playlist',
            done: 0, total: 0, added: 0, skipped: 0, finished: false,
            startedAt: Date.now(), message: null
        };
        socketService.send(WS_DEST.ENQUEUE_PLAYLIST, { platform, playlistId, requestId });
        return requestId;
    };

    const enqueueAlbum = (platform, albumId) => {
        if (!requireAuth()) return null;
        const requestId = newRequestId();
        importJobs.value[requestId] = {
            requestId, platform, listId: albumId, kind: 'album',
            done: 0, total: 0, added: 0, skipped: 0, finished: false,
            startedAt: Date.now(), message: null
        };
        socketService.send(WS_DEST.ENQUEUE_ALBUM, { platform, playlistId: albumId, requestId });
        return requestId;
    };

    const applyImportProgress = (progress) => {
        if (!progress?.requestId) return null;
        const previous = importJobs.value[progress.requestId] || {};
        // 服务端进度不含 startedAt，合并而非覆盖，否则列表排序会丢失起点。
        importJobs.value[progress.requestId] = { ...previous, ...progress };
        return progress;
    };

    /** 当前用户的已点数量与配额（服务端 config 为准）。 */
    const mySongCount = computed(() => queue.value.filter(
        (item) => item.enqueuedBy?.token === userStore.userToken
    ).length);
    const mySongLimit = computed(() => config.value.maxUserSongs || 0);

    const isInQueue = (platform, musicId) => queue.value.some(
        (item) => item.music?.id === musicId
            && (item.music?.platform || platform) === platform
    );
    const topSong = (queueId) => requireAuth() && socketService.send(WS_DEST.QUEUE_TOP, { queueId });
    const removeSong = (queueId) => requireAuth() && socketService.send(WS_DEST.QUEUE_REMOVE, { queueId });

    const bindAccount = (platform, accountId) => {
        socketService.send(WS_DEST.USER_BIND, { platform, accountId });
        userStore.updateBinding(platform, accountId);
    };

    const renameUser = (newName) => {
        if (account.profile) { account.openSettings(); return; }
        socketService.send(WS_DEST.USER_RENAME, { newName });
        // userStore.saveName(newName) removed; relying on backend sync
    };

    const sendLike = () => {
        if (requireAuth()) socketService.send(WS_DEST.PLAYER_LIKE);
    };

    const seekTo = (positionMs) => {
        if (requireAuth()) socketService.send(WS_DEST.PLAYER_SEEK, { positionMs: Math.round(positionMs) });
    };

    const sendChatMessage = (content) => {
        if (requireAuth()) socketService.send(WS_DEST.CHAT_SEND, { content });
    };

    // 歌词监听。
    //
    // 取值必须是纯量（这里是拼起来的 key），不能返回数组：数组每次都是新参考，
    // 而点个赞就会广播一次完整状态、把 nowPlaying 整个换掉，watch 便判定「变了」，
    // 歌词被清空重抓——画面上就是闪一下 NO LYRIC。
    let lyricReqSeq = 0;
    watch(
        () => {
            const music = nowPlaying.value?.music;
            return music ? `${music.platform}\u0000${music.id}` : null;
        },
        async (key) => {
            const reqSeq = ++lyricReqSeq;
            lyricText.value = '';
            lyricTranslation.value = '';
            lyricYrc.value = '';
            lyricYtlrc.value = '';
            lyricTtml.value = '';
            if (!key) return;
            const sep = key.indexOf('\u0000');
            const platform = key.slice(0, sep);
            const newId = key.slice(sep + 1);
            try {
                const data = await musicApi.getLyric(platform, newId);
                if (reqSeq !== lyricReqSeq) return;
                const normalized = normalizeLyricPayload(data);
                lyricText.value = normalized.lrc;
                lyricTranslation.value = normalized.tlyric;
                lyricYrc.value = normalized.yrc;
                lyricYtlrc.value = normalized.ytlrc;
                lyricTtml.value = normalized.ttml;
            } catch (e) {
                console.error("Lyrics Error", e);
            }
        }
    );

    // 队列快照确认：即使回执丢失，只要歌真的进了队列，行状态也应落到 queued。
    watch(() => queue.value, (list) => {
        if (!Array.isArray(list) || list.length === 0) return;
        const present = new Set(list.map((item) => songKey(item.music?.platform, item.music?.id)));
        for (const [key, state] of Object.entries(enqueueStates.value)) {
            if (state.state === 'submitting' && present.has(key)) {
                enqueueStates.value[key] = { state: 'queued', message: '已加入队列', at: Date.now() };
            }
        }
    });

    return {
nowPlaying, queue, isPaused, playMode, isShuffle, isRepeatOne, isListLoop, isFairShuffle, allowOfflineShuffle, config,
        isPauseLocked, isSkipLocked, isPlayModeLocked, connected, isLoading, lyricText, lyricTranslation, lyricYrc, lyricYtlrc, lyricTtml,
        localProgress, isBuffering, isErrorState, audioBlocked, streamListenerCount, streamActive,
        isVoteSkipEnabled, voteSkipThreshold, voteSkipWaitTime, currentVotes, eligibleUsers, hasVoted,
        playHistory,
        connect, disconnect, tryReconnect, refreshIdentity, clockOffset, resetRoomState, getCurrentProgress, syncState,
        playNext, togglePause, cyclePlayMode,
        enqueue, enqueuePlaylist, enqueueAlbum, topSong, removeSong,
        enqueueStates, pendingEnqueues, importJobs, applyEnqueueResult, applyImportProgress,
        mySongCount, mySongLimit, isInQueue, songKey,
        bindAccount, renameUser, sendChatMessage, sendLike, seekTo
    };
});
