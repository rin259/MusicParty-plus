<template>
  <!-- 移动端横屏沉浸模式（Bedside）精简播控栏：无框播放/暂停 + 复用切歌 + 复用音量条 -->
  <div
      v-if="variant === 'bedside'"
      data-bedside-interactive
      class="bedside-controls flex w-full items-center gap-2"
  >
    <button
        type="button"
        @click="player.togglePause"
        :disabled="player.isPauseLocked && !player.isPaused"
        class="bedside-pause-btn flex h-11 w-10 shrink-0 items-center justify-center bg-transparent text-medical-900 transition-colors hover:text-accent-text disabled:cursor-not-allowed disabled:opacity-40"
        :aria-label="player.isPaused ? '播放' : '暂停'"
    >
      <Lock v-if="player.isPauseLocked && !player.isPaused" class="h-5 w-5" />
      <template v-else>
        <Play v-if="player.isPaused" class="h-6 w-6 fill-current" />
        <Pause v-else class="h-6 w-6 fill-current" />
      </template>
    </button>

    <button
        type="button"
        @click="player.playNext"
        :disabled="isSkipDisabled"
        class="relative flex h-11 w-10 shrink-0 items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        :class="voteActive ? 'text-accent-text' : 'text-medical-800 hover:text-accent-text'"
        :title="skipBtnTitle"
        :aria-label="skipBtnTitle"
        :aria-pressed="player.isVoteSkipEnabled && canVote ? player.hasVoted : undefined"
    >
      <SkipForward class="h-6 w-6 fill-current" />
      <div v-if="voteCountdownText" class="absolute -right-1 -top-1 bg-scrim px-1 font-mono text-[10px] leading-4 text-white">
        {{ voteCountdownText }}
      </div>
      <div v-else-if="voteBadgeText" class="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-sm bg-accent px-1 text-[11px] font-bold text-accent-fg shadow-sm">
        {{ voteBadgeText }}
      </div>
    </button>

    <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        v-model.number="ui.volume"
        class="mp-range min-w-[68px] flex-1"
        aria-label="音量"
    />

    <span class="shrink-0 font-mono text-xs tabular-nums text-medical-500">
      {{ Math.round(ui.volume * 100) }}%
    </span>
  </div>

  <div v-else class="bg-surface-1 border-t border-medical-200 flex items-center px-3 md:px-8 pt-1.5 pb-1 md:py-0 md:min-h-24 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:py-0 md:pb-0 pb-0 relative z-50 shadow-lg">
    <!-- 封面 -->
    <button
        id="tutorial-source"
        type="button"
        @click="openSourcePage"
        class="w-10 h-10 md:w-20 md:h-20 mt-0 shadow-lg border-2 border-surface-1 chamfer-br flex-shrink-0 relative z-10 bg-surface-strong cursor-pointer group overflow-hidden"
        title="打开歌曲源页面"
        aria-label="打开歌曲源页面"
    >
      <CoverImage :src="nowPlaying?.music.coverUrl" class="w-full h-full transition-transform duration-300 group-hover:scale-110 group-hover:opacity-50" />

      <!-- 悬浮时的遮罩和图标 -->
      <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-scrim/40">
        <ExternalLink class="w-6 h-6 text-white" aria-hidden="true" />
      </div>
    </button>

    <!-- 中间：信息与进度 -->
    <div class="flex-1 ml-2.5 mr-0 md:mr-8 flex flex-col justify-center min-w-0">
      <div class="flex justify-between items-end mb-1">
        <div class="overflow-hidden w-full">
          <!-- 标题显示逻辑与样式 -->
          <h2 ref="titleRef" class="text-sm md:text-lg font-bold truncate leading-tight transition-colors duration-300"
              :class="!player.connected ? 'text-danger animate-pulse' : 'text-medical-900'"
          >
            {{
              !player.connected
                  ? '!CONNECTION LOST!'
                  : (nowPlaying ? nowPlaying.music.name : 'WAITING FOR SIGNAL...')
            }}
          </h2>

          <!-- 副标题显示逻辑与样式 -->
          <p class="hidden md:block text-xs font-sans truncate transition-colors duration-300"
             :class="!player.connected ? 'text-danger animate-pulse' : 'text-medical-500'"
          >
            {{
              !player.connected
                  ? 'RECONNECT SERVER...'
                  : (nowPlaying ? nowPlaying.music.artists.join(' / ') : 'SYSTEM IDLE')
            }}
          </p>
        </div>

        <!-- 时间显示 -->
        <div class="hidden md:block font-mono text-xs text-medical-500 flex-shrink-0 ml-2">
           <span v-if="player.isLoading" class="inline-flex items-center gap-1.5 text-accent-text"><SignalLight active tick />SYNCING SERVER...</span>
           <span v-else-if="player.isBuffering" class="inline-flex items-center gap-1.5 text-accent-text"><SignalLight active tick />BUFFERING...</span>
           <span v-else>{{ formatDuration(displayProgress) }} / {{ formatDuration(nowPlaying?.music.duration || 0) }}</span>
        </div>
      </div>

      <!-- 进度条 -->
      <div
          ref="progressTrackRef"
          class="group/progress h-4 w-full md:h-8 relative flex items-center cursor-pointer touch-none select-none"
          role="slider"
          aria-label="播放进度"
          :aria-valuemin="0"
          :aria-valuemax="nowPlaying?.music.duration || 0"
          :aria-valuenow="Math.round(displayProgress)"
          :aria-valuetext="`${formatDuration(displayProgress)} / ${formatDuration(nowPlaying?.music.duration || 0)}`"
          tabindex="0"
          @pointerdown="startSeek"
          @pointermove="moveSeek"
          @pointerup="commitSeek"
          @pointercancel="cancelSeek"
          @keydown.left.prevent="seekByKeyboard(-5000)"
          @keydown.right.prevent="seekByKeyboard(5000)"
      >
        <div class="h-1.5 bg-medical-200 w-full relative overflow-visible">

        <div
            v-for="(marker, index) in likeMarkers"
            :key="index"
            class="absolute z-20 transition-all duration-300 transform -translate-x-1/2 -translate-y-1/2 top-1/2"
            :style="{ left: (marker / (nowPlaying?.music.duration || 1)) * 100 + '%' }"
        >
          <Zap
              class="w-3 h-3 drop-shadow-md animate-[pulse_1.5s_ease-in-out_infinite]"
              :class="'text-accent-text fill-accent'"
          />
        </div>

        <div
            class="h-full transition-all duration-300 ease-linear relative"
            :class="player.isErrorState ? 'bg-danger' : 'bg-accent'"
            :style="{ width: progressPercent + '%' }"
        >
          <div
              v-if="!player.isErrorState"
              class="absolute right-0 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 transition-all duration-150 bg-accent group-hover/progress:scale-150"
              :class="isSeeking ? 'scale-150 shadow-[0_0_8px_rgb(var(--accent)/0.65)]' : ''"
          ></div>
        </div>
        <div v-if="isSeeking" class="absolute bottom-full mb-1 -translate-x-1/2 rounded-sm bg-scrim px-2 py-1 font-mono text-[11px] text-white shadow-lg" :style="{ left: progressPercent + '%' }">
          {{ formatDuration(seekPreview) }}
        </div>
        </div>
      </div>
      
      <!-- 移动端简易控制 -->
      <!-- 手机：时间贴右侧，按钮单独一行居中 -->
      <div class="md:hidden mt-0.5 flex items-center justify-between font-mono text-[10px] text-medical-500 tabular-nums">
        <span class="truncate">
          <span v-if="player.isLoading" class="inline-flex items-center gap-1.5 text-accent-text"><SignalLight active tick />SYNCING...</span>
          <span v-else-if="player.isBuffering" class="inline-flex items-center gap-1.5 text-accent-text"><SignalLight active tick />BUFFERING...</span>
          <span v-else>{{ formatDuration(displayProgress) }} / {{ formatDuration(nowPlaying?.music.duration || 0) }}</span>
        </span>
        <span class="shrink-0 text-medical-500">{{ player.isPaused ? 'PAUSED' : 'PLAYING' }}</span>
      </div>
      <div class="md:hidden flex items-center justify-between gap-2 min-w-0 pt-1">
        <div class="flex w-full justify-center gap-2">
        <span class="relative hidden min-[360px]:inline-flex flex-shrink-0">
          <button id="tutorial-download-mobile" @click="downloadCurrentMusic" :disabled="downloading" :aria-busy="downloading" class="flex items-center justify-center h-10 w-10 bg-medical-50 border border-medical-200 rounded-sm text-medical-500 active:bg-medical-200 disabled:cursor-wait disabled:opacity-70" :aria-label="downloading ? downloadLabel : '下载当前歌曲'">
            <Download class="w-4 h-4" />
          </button>
          <SignalRail v-if="downloading" :ratio="downloadRatio" class="absolute inset-x-1 bottom-1" />
        </span>
        <button
            id="tutorial-random-mobile"
            @click="player.cyclePlayMode"
            :disabled="!player.connected || player.isPlayModeLocked"
            class="flex items-center justify-center h-10 w-10 border rounded-sm disabled:opacity-50 transition-colors bg-medical-50 border-medical-200 text-medical-500"
            :aria-label="modeTitle"
            :title="modeTitle"
        >
          <ListOrdered v-if="player.playMode === 'SEQUENTIAL'" class="w-4 h-4" />
          <Shuffle v-else-if="player.playMode === 'SHUFFLE'" class="w-4 h-4" />
          <Repeat1 v-else-if="player.playMode === 'REPEAT_ONE'" class="w-4 h-4" />
          <Repeat v-else class="w-4 h-4" />
        </button>
         <button id="tutorial-pause-mobile" @click="player.togglePause" :disabled="player.isPauseLocked && !player.isPaused" class="flex items-center justify-center h-10 w-10 bg-surface-strong text-white border border-surface-strong rounded-sm disabled:opacity-50" :aria-label="player.isPaused ? '播放' : '暂停'">
             <Lock v-if="player.isPauseLocked && !player.isPaused" class="w-4 h-4 text-medical-500" />
             <template v-else>
                 <Play v-if="player.isPaused" class="w-4 h-4" />
                 <Pause v-else class="w-4 h-4" />
             </template>
         </button>
         <button 
             @click="player.playNext" 
             :disabled="isSkipDisabled" 
             class="flex items-center justify-center h-10 w-10 rounded-sm border relative transition-colors disabled:opacity-50"
             :class="voteActive
               ? 'bg-accent border-accent text-accent-fg'
               : 'bg-medical-50 border-medical-200 text-medical-600'"
             :aria-pressed="player.isVoteSkipEnabled && canVote ? player.hasVoted : undefined"
             :aria-label="skipBtnTitle"
         >
             <SkipForward class="w-4 h-4" />
             <!-- Badge：票数 / 可投人数 -->
             <!-- 触屏没有 hover：等待时间直接占角标位，否则按钮变灰像坏了 -->
             <div v-if="voteCountdownText"
                  class="absolute -top-1 -right-1 bg-scrim px-1 font-mono text-[10px] leading-4 text-white">
                 {{ voteCountdownText }}
             </div>
             <div v-else-if="voteBadgeText" class="absolute -top-1 -right-1 bg-accent text-accent-fg text-[11px] font-bold px-1 min-w-[12px] h-3 flex items-center justify-center rounded-sm shadow-sm">
                {{ voteBadgeText }}
             </div>
         </button>
        </div>
      </div>
    </div>

    <!-- PC端：右侧控制区 -->
    <div class="hidden md:flex items-center gap-6 flex-shrink-0">
      
      <!-- 播放控制 -->
      <div class="flex items-center gap-2 border-r border-medical-200 pr-4">
        <!-- 新增：下载按钮 (放在 Shuffle 旁边或者 Next 后面) -->
        <span class="relative inline-flex flex-shrink-0">
          <button id="tutorial-download" @click="downloadCurrentMusic" :disabled="downloading" :aria-busy="downloading" class="flex items-center justify-center w-11 h-11 text-medical-500 hover:text-accent-text transition-colors disabled:cursor-wait disabled:text-accent-text" :title="downloading ? downloadLabel : '下载当前歌曲'" :aria-label="downloading ? downloadLabel : '下载当前歌曲'">
            <Download class="w-5 h-5" />
          </button>
          <SignalRail v-if="downloading" :ratio="downloadRatio" class="absolute inset-x-2 bottom-2" />
        </span>

        <button id="tutorial-random" @click="player.cyclePlayMode" :disabled="player.isPlayModeLocked" :class="['flex items-center justify-center w-11 h-11 text-medical-500', player.isPlayModeLocked ? 'opacity-50 cursor-not-allowed' : '']" :title="modeTitle" :aria-label="modeTitle">
            <ListOrdered v-if="player.playMode === 'SEQUENTIAL'" class="w-5 h-5" />
            <Shuffle v-else-if="player.playMode === 'SHUFFLE'" class="w-5 h-5" />
            <Repeat1 v-else-if="player.playMode === 'REPEAT_ONE'" class="w-5 h-5" />
            <Repeat v-else class="w-5 h-5" />
        </button>
        
        <button 
            id="tutorial-pause"
            @click="player.togglePause" 
            :disabled="player.isPauseLocked && !player.isPaused"
            class="w-11 h-11 bg-surface-strong text-white flex items-center justify-center hover:bg-accent hover:text-accent-fg transition-colors chamfer-tl disabled:opacity-50 disabled:hover:bg-surface-strong disabled:hover:text-white disabled:cursor-not-allowed"
            :aria-label="player.isPaused ? '播放' : '暂停'"
        >
            <Lock v-if="player.isPauseLocked && !player.isPaused" class="w-4 h-4 text-white" />
            <template v-else>
                <Play v-if="player.isPaused" class="w-4 h-4 fill-current" />
                <Pause v-else class="w-4 h-4 fill-current" />
            </template>
        </button>

        <button 
            @click="player.playNext" 
            :disabled="isSkipDisabled" 
            class="flex items-center justify-center w-11 h-11 transition-colors disabled:opacity-50 disabled:cursor-not-allowed relative group/skip"
            :class="voteActive ? 'text-accent-text' : 'text-medical-800 hover:text-accent-text'"
            :title="skipBtnTitle"
            :aria-label="skipBtnTitle"
            :aria-pressed="player.isVoteSkipEnabled && canVote ? player.hasVoted : undefined"
        >
            <SkipForward class="w-6 h-6 fill-current" />
            <!-- Badge：票数 / 可投人数 -->
            <!-- 角标只有一处：等待时显示倒计时，开放后显示票数。二者互斥，不会互相压住，
                 也不会像悬停提示那样溢出播放条被裁掉。 -->
            <div v-if="voteCountdownText" class="absolute -top-1 -right-1 bg-scrim px-1 font-mono text-[10px] leading-4 text-white">
                {{ voteCountdownText }}
            </div>
            <div v-else-if="voteBadgeText" class="absolute -top-0.5 -right-0.5 bg-accent text-accent-fg text-[11px] font-bold px-1 min-w-[14px] h-3.5 flex items-center justify-center rounded-sm shadow-sm">
                {{ voteBadgeText }}
            </div>
        </button>
      </div>

      <!-- 音量控制 -->
      <div class="flex items-center gap-2 group">
        <button @click="toggleMute" class="flex items-center justify-center w-11 h-11 flex-shrink-0 text-medical-500 hover:text-medical-900 transition-colors" :aria-label="ui.volume === 0 ? '取消静音' : '静音'">
          <VolumeX v-if="ui.volume === 0" class="w-5 h-5" />
          <Volume1 v-else-if="ui.volume < 0.5" class="w-5 h-5" />
          <Volume2 v-else class="w-5 h-5" />
        </button>

        <!-- 滑块：原生 range，支持键盘与触摸 -->
        <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            v-model.number="ui.volume"
            class="mp-range w-24 flex-shrink-0"
            aria-label="音量"
        />

        <div class="w-8 text-[11px] font-mono text-medical-500 text-right">
          {{ Math.round(ui.volume * 100) }}%
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, watch, onUnmounted } from 'vue';
import { usePlayerStore } from '../stores/player';
import { useUiStore } from '../stores/ui';
import { useUserStore } from '../stores/user';
import { formatDuration } from '../utils/format';
import { Download, ListOrdered, Repeat1, Repeat, Shuffle, SkipForward, Play, Pause, Volume2, Volume1, VolumeX, ExternalLink, Zap, Lock } from 'lucide-vue-next';
import CoverImage from './CoverImage.vue';
import SignalLight from './SignalLight.vue';
import SignalRail from './SignalRail.vue';
import { useToast } from '../composables/useToast';
import { positionFromPointer } from '../logic/audioSync';
import { sourceUrlFor } from '../logic/sourceUrl';
import { isVoteActive, skipButtonLabel, voteBadge, voteCountdown } from '../logic/voteUi';
import { TextDecode } from '../logic/Glitch.js';

const props = defineProps({
  variant: { type: String, default: 'bar' }
});

const player = usePlayerStore();
const ui = useUiStore();
const progressTrackRef = ref(null);
const isSeeking = ref(false);
const seekPreview = ref(0);
const { info, error } = useToast();
const downloading = ref(false);
const downloadRatio = ref(null);
const downloadLabel = computed(() => downloadRatio.value === null
  ? '正在下载当前歌曲'
  : `正在下载当前歌曲 ${Math.round(downloadRatio.value * 100)}%`);

const titleRef = ref(null);
const titleDecode = new TextDecode();
const nowPlaying = computed(() => player.nowPlaying);

// --- D：元数据解码 ---
// 换曲时标题由乱码逐字落定（等宽同位替换，外层已 truncate，故无回流）。
// 首次挂载不抖；换曲时由 TextDecode 逐字落定。
const titleText = computed(() => (!player.connected
  ? '!CONNECTION LOST!'
  : (nowPlaying.value ? nowPlaying.value.music.name : 'WAITING FOR SIGNAL...')));

watch(titleText, async (text, prev) => {
  if (!prev || text === prev) return;
  await nextTick();
  titleDecode.attach(titleRef.value);
  titleDecode.run(text);
});

onUnmounted(() => titleDecode.cancel());
const likeMarkers = computed(() => nowPlaying.value?.likeMarkers || []);

const modeTitle = computed(() => {
    switch (player.playMode) {
        case 'SEQUENTIAL': return '顺序播放';
        case 'SHUFFLE': return '随机播放';
        case 'REPEAT_ONE': return '单曲循环';
        case 'LIST_LOOP': return '列表循环';
        default: return '';
    }
});

// 投票切歌相关计算
const waitTimeLeft = computed(() => {
    if (!player.isVoteSkipEnabled || !nowPlaying.value) return 0;
    const elapsedSec = Math.floor(player.localProgress / 1000);
    return Math.max(0, player.voteSkipWaitTime - elapsedSec);
});

const isSkipDisabled = computed(() => {
    if (player.isSkipLocked) return true;
    if (player.isVoteSkipEnabled) {
        // 如果是点歌者（不可投票者），允许直接切歌，不受 15s 限制
        if (!canVote.value) return false;
        // 投票模式下：只有在等待时间结束后才能点击
        return waitTimeLeft.value > 0;
    }
    return false;
});

const userStore = useUserStore();

const canVote = computed(() => {
    // 后端同样拒绝游客与点歌者：游客没有身份可计票，点歌者用强制切歌。
    if (!nowPlaying.value || userStore.isGuest) return false;
    return nowPlaying.value.enqueuedById !== userStore.userToken;
});

// 按投票状态导出的四个可视值，规则集中在 logic/voteUi.js 便于测试。
const voteActive = computed(() => isVoteActive({
    enabled: player.isVoteSkipEnabled,
    canVote: canVote.value,
    hasVoted: player.hasVoted
}));

const skipBtnTitle = computed(() => skipButtonLabel({
    locked: player.isSkipLocked,
    enabled: player.isVoteSkipEnabled,
    canVote: canVote.value,
    waitSeconds: waitTimeLeft.value,
    votes: player.currentVotes,
    eligible: player.eligibleUsers,
    hasVoted: player.hasVoted
}));

const voteBadgeText = computed(() => voteBadge({
    enabled: player.isVoteSkipEnabled,
    canVote: canVote.value,
    votes: player.currentVotes,
    eligible: player.eligibleUsers
}));

const voteCountdownText = computed(() => voteCountdown({
    enabled: player.isVoteSkipEnabled,
    canVote: canVote.value,
    waitSeconds: waitTimeLeft.value
}));

// 计算进度百分比
const progressPercent = computed(() => {
  if (!nowPlaying.value || nowPlaying.value.music.duration === 0) return 0;
  return Math.min(100, (displayProgress.value / nowPlaying.value.music.duration) * 100);
});

const displayProgress = computed(() => isSeeking.value ? seekPreview.value : player.localProgress);

const updateSeekPreview = (event) => {
  if (!progressTrackRef.value || !nowPlaying.value) return;
  const rect = progressTrackRef.value.getBoundingClientRect();
  seekPreview.value = positionFromPointer(event.clientX, rect.left, rect.width, nowPlaying.value.music.duration);
};

const startSeek = (event) => {
  if (!nowPlaying.value || !player.connected) return;
  isSeeking.value = true;
  progressTrackRef.value?.setPointerCapture(event.pointerId);
  updateSeekPreview(event);
};

const moveSeek = (event) => {
  if (isSeeking.value) updateSeekPreview(event);
};

const commitSeek = (event) => {
  if (!isSeeking.value) return;
  updateSeekPreview(event);
  isSeeking.value = false;
  player.seekTo(seekPreview.value);
};

const cancelSeek = () => {
  isSeeking.value = false;
};

const seekByKeyboard = (deltaMs) => {
  if (!nowPlaying.value || !player.connected) return;
  const target = Math.max(0, Math.min(nowPlaying.value.music.duration, player.localProgress + deltaMs));
  player.seekTo(target);
};

// --- 音量逻辑 ---
const lastVolume = ref(0.5);

const toggleMute = () => {
  if (ui.volume > 0) {
    lastVolume.value = ui.volume;
    ui.setVolume(0);
  } else {
    ui.setVolume(lastVolume.value > 0 ? lastVolume.value : 0.5);
  }
};

// --- 下载逻辑 ---
const downloadCurrentMusic = async () => {
  if (!nowPlaying.value || downloading.value) return;
  const music = nowPlaying.value.music;
  downloading.value = true;
  downloadRatio.value = null;
  try {
    const response = await fetch(music.url);
    if (!response.ok) throw new Error('Network error');
    const total = Number(response.headers.get('content-length')) || 0;
    let blob;
    if (!response.body || !total) {
      blob = await response.blob();
    } else {
      // Real byte progress: the only number worth animating on this surface.
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        downloadRatio.value = Math.min(1, received / total);
      }
      blob = new Blob(chunks, { type: response.headers.get('content-type') || 'audio/mpeg' });
    }
    downloadRatio.value = 1;
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `${music.name} - ${music.artists[0]}.mp3`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(blobUrl);
    info(`Downloaded: ${music.name}`);
  } catch (e) {
    window.open(music.url, '_blank');
    error('Blob download failed, opening new tab.');
  } finally {
    downloading.value = false;
    downloadRatio.value = null;
  }
};

// 跳转源页面（回退规则见 logic/sourceUrl.js）
const openSourcePage = () => {
  if (!nowPlaying.value) return;
  const target = sourceUrlFor(nowPlaying.value.music);
  if (target) window.open(target, '_blank', 'noopener');
};
</script>
