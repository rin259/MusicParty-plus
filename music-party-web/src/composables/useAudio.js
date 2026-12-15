// src/composables/useAudio.js

import { ref, onMounted, onUnmounted, watch } from 'vue';
import { shouldRestartRepeat } from '../logic/audioSync.js';

export function useAudio(audioRef, playerStore, { beforePlay = () => {}, isOutputBlocked = () => false, canControlRoom = () => true } = {}) {
    const localProgress = ref(0);
    const isBuffering = ref(false);
    const retryCount = ref(0);
    const isErrorState = ref(false);
    let syncTimer = null;
    let wakeLock = null;
    let bufferingUntil = 0;
    let lastForcedSyncAt = 0;
    let lastRepeatRestartAt = 0;
    let lastShellNotifyAt = 0;
    let retryTimer = null;
    let playRequest = 0;
    let disposed = false;
    let lastShellState;

    // 通知栏进度上报间隔（WebView 没有原生 MediaSession，只能靠轮询补偿）
    const SHELL_NOTIFY_INTERVAL = 15000;

    // 请求唤醒锁 (防止 WebSocket 断连)
    const requestWakeLock = async () => {
        if ('wakeLock' in navigator) {
            try {
                wakeLock = await navigator.wakeLock.request('screen');
                console.log('Wake Lock active');
            } catch (err) {
                console.warn('Wake Lock request failed:', err);
            }
        }
    };

    // 释放唤醒锁
    const releaseWakeLock = async () => {
        if (wakeLock !== null) {
            await wakeLock.release();
            wakeLock = null;
        }
    };

    // Safari（尤其 iOS 16 以下）没有 MediaMetadata 构造器，或 mediaSession 只读属性会抛
    const hasMediaSession = () => typeof navigator !== 'undefined' && 'mediaSession' in navigator;

    const controlRoom = (action) => {
        if (!canControlRoom() || !playerStore.connected || !playerStore.nowPlaying) return;
        if (action === 'play' && playerStore.isPaused) playerStore.togglePause();
        if (action === 'pause' && !playerStore.isPaused && !playerStore.isPauseLocked) playerStore.togglePause();
        if (action === 'next' && !playerStore.isSkipLocked && !playerStore.isVoteSkipEnabled) playerStore.playNext();
    };

    const setPlaybackState = (state) => {
        if (!hasMediaSession()) return;
        try {
            navigator.mediaSession.playbackState = state;
        } catch {
            /* Safari 会在没有元数据时抛 InvalidStateError */
        }
    };

    /**
     * Safari 在 metadata 还没加载时给 currentTime 赋值会抛
     * InvalidStateError（"The operation is not supported"），
     * 并且会把 250ms 的同步定时器整个打断。只在这两个条件都满足时seek。
     */
    const canSeek = (audio) => !!audio
        && audio.readyState >= 1 /* HAVE_METADATA */
        && Number.isFinite(audio.duration);

    // 更新系统媒体中心 (锁屏控制)
    const updateMediaSession = () => {
        notifyAndroidShell(true);
        if (window.AndroidBridge?.updateMedia) return;
        if (!hasMediaSession()) return;
        if (!playerStore.nowPlaying) {
            try { navigator.mediaSession.metadata = null; } catch { /* Older Safari can reject the update. */ }
            return;
        }
        if (typeof MediaMetadata === 'undefined') return;

        const music = playerStore.nowPlaying.music;

        // 1. 设置元数据（Safari 对空 src 的 artwork 会抛，过滤掉）
        const artwork = music.coverUrl
            ? [{ src: music.coverUrl, sizes: '512x512', type: 'image/png' }]
            : [];
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: music.name,
                artist: music.artists.join(' / '),
                artwork
            });
        } catch (err) {
            console.warn('Media Session metadata warning:', err);
        }

        // 2. 注册控制事件 (关键：告诉系统我们支持后台控制)
        // 这样点击锁屏的下一首/暂停，会通过 WebSocket 发送给服务器
        try {
            navigator.mediaSession.setActionHandler('play', () => {
                if (playerStore.isPaused) playerStore.togglePause();
            });
            navigator.mediaSession.setActionHandler('pause', () => {
                if (!playerStore.isPaused) playerStore.togglePause();
            });
            navigator.mediaSession.setActionHandler('previoustrack', null); // 暂不支持上一首
            navigator.mediaSession.setActionHandler('nexttrack', () => playerStore.playNext());
        } catch (e) {
            console.warn('Media Session actions warning:', e);
        }

    };

    // 安卓原生壳：把播放状态推给通知栏。原生侧再转进 MediaSession，
    // 这样 WebView 里的 <audio> 也能出锁屏控制与耳机按键。
    // 每 15 秒一次即可，进度条本来就只需要粗粒度。
    const notifyAndroidShell = (force = false) => {
        const bridge = typeof window !== 'undefined' ? window.AndroidBridge : null;
        if (!bridge?.updateMedia) return;
        const now = Date.now();
        if (!force && now - lastShellNotifyAt < SHELL_NOTIFY_INTERVAL) return;
        const music = playerStore.nowPlaying?.music;
        const audio = audioRef.value;
        const canControl = Boolean(music && playerStore.connected && canControlRoom());
        const paused = playerStore.isPaused;
        const buffering = !paused && !playerStore.audioBlocked && !isErrorState.value &&
            (isBuffering.value || !audio || audio.paused || audio.ended);
        const duration = music?.duration || 0;
        const position = audio?.readyState && audio.currentSrc === audio.src
            ? clampToMedia(audio, audio.currentTime * 1000) : playerStore.getCurrentProgress();
        const payload = music ? {
            title: music.name || '',
            artist: (music.artists || []).join(' / '),
            position: Math.max(0, Math.round(position / 1000)),
            duration: Math.round(duration / 1000),
            paused,
            buffering,
            stalled: Boolean(playerStore.audioBlocked || isErrorState.value),
            canPlay: canControl && paused,
            canPause: canControl && !paused && !playerStore.isPauseLocked,
            canNext: canControl && !playerStore.isSkipLocked && !playerStore.isVoteSkipEnabled,
            coverUrl: music.coverUrl || ''
        } : { idle: true };
        const serialized = JSON.stringify(payload);
        lastShellNotifyAt = now;
        if (serialized === lastShellState) return;
        try {
            bridge.updateMedia(serialized);
            lastShellState = serialized;
        } catch (err) {
            console.warn('Android bridge update failed:', err);
        }
    };

    watch(() => [playerStore.isPaused, playerStore.connected, playerStore.isPauseLocked,
        playerStore.isSkipLocked, playerStore.isVoteSkipEnabled, playerStore.audioBlocked,
        isBuffering.value, isErrorState.value, canControlRoom()], () => notifyAndroidShell(true), { flush: 'post' });

    // 尝试播放并处理浏览器拦截
    const safePlay = async () => {
        if (disposed || !audioRef.value || !playerStore.nowPlaying || playerStore.isPaused) return;
        const audio = audioRef.value;
        const request = ++playRequest;
        const url = playerStore.nowPlaying.music.url;

        try {
            beforePlay(); // Does not await a gesture-gated AudioContext.resume().
            await audio.play();
            if (disposed || request !== playRequest || url !== playerStore.nowPlaying?.music.url) return;
            isErrorState.value = false;
            playerStore.audioBlocked = isOutputBlocked();
            updateMediaSession();
            requestWakeLock();
        } catch (e) {
            if (disposed || request !== playRequest || url !== playerStore.nowPlaying?.music.url) return;
            // NotAllowedError 是浏览器由于缺乏用户交互而拦截
            if (e.name === 'NotAllowedError') {
                console.warn("Autoplay blocked. User interaction required.");
                playerStore.audioBlocked = true;
            } else if (e.name !== 'AbortError') {
                console.warn("Play failed:", e);
            }
        }
    };

    // 用户点击「开启声音」时必须在点击手势里重新调用 play()
    const resumeAudio = () => safePlay();

    // === 1. 监听资源加载 (canplay) ===
    // 这是修复你问题的关键：音频加载就绪后，主动判断是否需要播放
    const checkAutoPlay = () => {
        if (!playerStore.nowPlaying) return;
        handleBufferingEnd();

        if (playerStore.isPaused) {
            audioRef.value.pause();
        } else {
            safePlay();
        }
    };

    const handleBufferingStart = () => {
        isBuffering.value = true;
        // Give the browser time to refill its own buffer before considering a catch-up seek.
        bufferingUntil = Date.now() + 3000;
    };

    const handleBufferingEnd = () => {
        isBuffering.value = false;
    };

    const hasBufferedHeadroom = (audio) => {
        if (!audio.buffered.length) return false;
        for (let index = 0; index < audio.buffered.length; index++) {
            const start = audio.buffered.start(index);
            const end = audio.buffered.end(index);
            if (audio.currentTime >= start && audio.currentTime <= end) {
                return end - audio.currentTime >= 3;
            }
        }
        return false;
    };

    // === 2. 监听后端状态变化 ===
    watch(() => playerStore.isPaused, (newPaused) => {
        if (!audioRef.value) return;
        if (newPaused) {
            playRequest++;
            audioRef.value.pause();
            setPlaybackState('paused');
            releaseWakeLock();
        } else {
            safePlay();
            setPlaybackState('playing');
        }
    }, { flush: 'post' }); // src/element must be updated before a pause-state play().

    // === 3. 监听切歌 ===
    watch(() => playerStore.nowPlaying?.music?.url, () => {
        playRequest++;
        clearTimeout(retryTimer);
        if (!playerStore.nowPlaying && audioRef.value) {
            audioRef.value.pause();
            setPlaybackState('none');
            releaseWakeLock();
        }
        retryCount.value = 0;
        isErrorState.value = false;
        // 切歌会导致 src 变化，自动触发 load -> canplay -> checkAutoPlay
        // 所以这里不需要手动 call play
        updateMediaSession();
    }, { flush: 'post' });

    /**
     * Server progress can legitimately point past the end of the cached file when its
     * metadata disagrees with the media (a multi-part Bilibili video whose audio is
     * only part 1). Seeking there makes the element restart from zero, so clamp to
     * what the media actually contains.
     */
    const clampToMedia = (audio, targetMs) => {
        const limitMs = Number.isFinite(audio.duration) ? audio.duration * 1000 : null;
        if (limitMs === null || limitMs <= 0) return targetMs;
        return Math.max(0, Math.min(targetMs, limitMs));
    };

    // === 4. 错误重试机制 ===
    const handleError = () => {
        if (!playerStore.nowPlaying?.music?.url) return;

        // 忽略由切换 src 导致的中断错误
        if (audioRef.value && audioRef.value.error && audioRef.value.error.code === 20) return;

        isBuffering.value = false;
        if (retryCount.value >= 3) {
            isErrorState.value = true;
            return;
        }

        retryCount.value++;
        console.log(`Retry audio (${retryCount.value})...`);
        clearTimeout(retryTimer);
        const url = playerStore.nowPlaying.music.url;
        retryTimer = setTimeout(() => {
            if (!disposed && audioRef.value && playerStore.nowPlaying?.music.url === url) {
                audioRef.value.load();
                // load 完会触发 canplay，进而触发 checkAutoPlay
            }
        }, 1500);
    };

    // 页面可见性变化监听
    // 当重新回到前台时，如果发现 WebSocket 断了，应该自动重连
    // 这里主要处理 Wake Lock 的重新获取以及 Socket 的快速恢复
    const handleVisibilityChange = async () => {
        if (document.visibilityState === 'visible') {
            // 1. 尝试恢复 Wake Lock
            if (!playerStore.isPaused) {
                await requestWakeLock();
            }
            // 2. 检查连接状态，必要时重连
            playerStore.tryReconnect();
            // 3. 后台没更新过 UI/通知，回前台立刻补齐一次
            if (playerStore.nowPlaying) {
                localProgress.value = clampToMedia(
                    audioRef.value,
                    (audioRef.value?.currentTime || 0) * 1000
                );
                lastShellNotifyAt = 0;
                notifyAndroidShell(true);
            }
        }
    };
    
    // 网络状态监听
    const handleNetworkChange = () => {
        if (navigator.onLine) {
            console.log('[Network] Back online, checking socket...');
            playerStore.tryReconnect();
        }
    };

    const handlePageResume = () => {
        if (!playerStore.isPaused) requestWakeLock();
        playerStore.tryReconnect();
        notifyAndroidShell(true);
    };

    const handleRemoteSeek = (event) => {
        if (!audioRef.value || !playerStore.nowPlaying) return;
        const durationMs = playerStore.nowPlaying.music.duration || 0;
        const positionMs = Math.max(0, Math.min(Number(event.detail) || 0, durationMs));
        // Safari：元数据没就绪时赋值 currentTime 会抛 InvalidStateError
        if (canSeek(audioRef.value)) {
            audioRef.value.currentTime = positionMs / 1000;
        }
        localProgress.value = positionMs;
        lastForcedSyncAt = Date.now();
        notifyAndroidShell(true);
        if (!playerStore.isPaused) safePlay();
    };

    // === 5. 进度条同步 ===
    onMounted(() => {
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('online', handleNetworkChange);
        window.addEventListener('pageshow', handlePageResume);
        window.addEventListener('music-party:seek', handleRemoteSeek);
        window.addEventListener('music-party:android-resume', handlePageResume);

        // 通知栏按钮经 evaluateJavascript 调进来
        if (typeof window !== 'undefined') {
            window.MusicPartyControl = {
                ...(window.MusicPartyControl || {}),
                togglePause: () => playerStore.togglePause(),
                next: () => playerStore.playNext(),
                mediaAction: controlRoom
            };
        }
        notifyAndroidShell(true);

        syncTimer = setInterval(() => {
            if (!playerStore.nowPlaying) {
                localProgress.value = 0;
                return;
            }

            // 1. 获取理论上的正确进度
            const targetTime = playerStore.getCurrentProgress();

            // 后台时 WebView 被节流，留着整段逻辑只会跟音频抢主线程。
            // 只保留「进度维护 + 纠偏」最必要的部分：不写 UI、不发通知、不查重复。
            const hidden = document.visibilityState === 'hidden';

            // 2. 更新 UI 绑定值 (localProgress)
            // 如果音频正在播放，直接用 audio.currentTime 作为 UI 显示源，这样最平滑
            // 如果没在播（缓冲中/暂停），用 targetTime
            if (audioRef.value && !audioRef.value.paused) {
                // 元素自身的 currentTime 也可能短暂超过时长（续播、重定向），
                // 显示前同样夹一次，避免进度文字跑出 "03:30" 之外。
                // 后台没人看，不必每 250ms 改一次 ref。
                if (!hidden) localProgress.value = clampToMedia(audioRef.value, audioRef.value.currentTime * 1000);
            } else if (!hidden) {
                localProgress.value = targetTime;
            }

            // 通知栏进度（节流到 15 秒，见 SHELL_NOTIFY_INTERVAL）。后台才需要它，
            // 前台界面自己看得见，反而可以更少推。
            if (hidden || Date.now() - lastShellNotifyAt >= SHELL_NOTIFY_INTERVAL) notifyAndroidShell();

            // 3. 强行同步逻辑 (纠偏)
            if (audioRef.value && !isBuffering.value && !isErrorState.value) {
                const audio = audioRef.value;
                const repeatRestart = shouldRestartRepeat({
                    playMode: playerStore.playMode,
                    targetTime,
                    ended: audio.ended,
                    duration: audio.duration,
                    currentTime: audio.currentTime
                });

                // An ended media element has no buffered headroom at its current position.
                // Repeat rewinds are authoritative server jumps, not ordinary drift correction.
                if (repeatRestart && Date.now() - lastRepeatRestartAt >= 1000) {
                    lastRepeatRestartAt = Date.now();
                    if (canSeek(audio)) audio.currentTime = clampToMedia(audio, targetTime) / 1000;
                    safePlay();
                    return;
                }

                // 如果是暂停状态，强制对齐
                if (playerStore.isPaused) {
                    // 避免重复赋值导致杂音
                    if (canSeek(audio) && Math.abs(audioRef.value.currentTime * 1000 - targetTime) > 200) {
                        // 服务端时长若大于实际媒体时长（例如只缓存了多 P 视频的第一 P），
                        // 直接按 targetTime 对齐会越过结尾，元素随即回到 0 重播。
                        audioRef.value.currentTime = clampToMedia(audio, targetTime) / 1000;
                    }
                }
                // 如果是播放状态，只有偏差过大才对齐
                else {
                    const domTime = audioRef.value.currentTime * 1000;
                    // Do not seek around a buffer recovery. A source stall can otherwise become an audible jump.
                    const threshold = document.hidden ? 15000 : 5000;
                    
                    if (Math.abs(domTime - targetTime) > threshold
                        && Date.now() >= bufferingUntil
                        && Date.now() - lastForcedSyncAt >= 5000
                        && !audioRef.value.seeking
                        && audioRef.value.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
                        && hasBufferedHeadroom(audioRef.value)) {
                            console.log(`[Sync] Correcting time (${document.hidden ? 'bg' : 'fg'}): ${domTime} -> ${targetTime}`);
                            audioRef.value.currentTime = clampToMedia(audioRef.value, targetTime) / 1000;
                            lastForcedSyncAt = Date.now();
                    }
                }
            }
        }, 250);
    });

    onUnmounted(() => {
        disposed = true;
        playRequest++;
        clearTimeout(retryTimer);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('online', handleNetworkChange);
        window.removeEventListener('pageshow', handlePageResume);
        window.removeEventListener('music-party:seek', handleRemoteSeek);
        window.removeEventListener('music-party:android-resume', handlePageResume);
        clearInterval(syncTimer);
        releaseWakeLock();
    });

    return {
        localProgress,
        isBuffering,
        isErrorState,
        retryCount,
        handleError,
        handleBufferingStart,
        handleBufferingEnd,
        checkAutoPlay,
        resumeAudio
    };
}
