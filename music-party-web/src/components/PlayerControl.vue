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
        class="isolate relative bedside-pause-btn flex h-11 w-10 shrink-0 items-center justify-center bg-transparent text-medical-900 transition-colors hover:text-accent-text disabled:cursor-not-allowed disabled:opacity-40"
        :aria-label="player.isPaused ? '播放' : '暂停'"
    >
      <GlassCue press />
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
        class="isolate relative flex h-11 w-10 shrink-0 items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        :class="voteActive ? 'text-accent-text' : 'text-medical-800 hover:text-accent-text'"
        :title="skipBtnTitle"
        :aria-label="skipBtnTitle"
        :aria-pressed="player.isVoteSkipEnabled && canVote ? player.hasVoted : undefined"
    >
      <GlassCue press />
      <SkipForward class="h-6 w-6 fill-current" />
      <div v-if="voteCountdownText" class="absolute -right-1 -top-1 bg-scrim px-1 font-mono text-[10px] leading-4 text-white">
        {{ voteCountdownText }}
      </div>
      <div v-else-if="voteBadgeText" class="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-sm bg-accent px-1 text-[11px] font-bold text-accent-fg shadow-sm">
        {{ voteBadgeText }}
      </div>
    </button>

    <VolumeSlider v-model="ui.volume" class="min-w-[68px] flex-1" />

    <span class="shrink-0 font-mono text-xs tabular-nums text-medical-500">
      {{ Math.round(ui.volume * 100) }}%
    </span>
  </div>

  <!-- 竖屏模式精简音量栏：静音切换 + 复用音量滑块 + 百分比，位于歌词框下方并与其左右对齐 -->
  <div
      v-else-if="variant === 'portrait-volume'"
      data-bedside-interactive
      data-portrait-volume
      class="portrait-volume-controls flex w-full items-center gap-2"
  >
    <button
        type="button"
        @click="toggleMute"
        class="isolate relative flex h-11 w-11 shrink-0 items-center justify-start text-medical-600 transition-colors hover:text-accent-text"
        :aria-label="ui.volume > 0 ? '静音' : '取消静音'"
    >
      <GlassCue press />
      <Volume2 v-if="ui.volume > 0.5" class="h-4 w-4" />
      <Volume1 v-else-if="ui.volume > 0" class="h-4 w-4" />
      <VolumeX v-else class="h-4 w-4" />
    </button>

    <VolumeSlider v-model="ui.volume" class="min-w-[68px] flex-1" />

    <span class="min-w-[2.5rem] shrink-0 text-right font-mono text-xs tabular-nums text-medical-500">
      {{ Math.round(ui.volume * 100) }}%
    </span>
  </div>

  <div v-else class="bg-surface-1 border-t border-medical-200 flex flex-col md:flex-row md:items-center px-3 md:px-8 pt-1.5 pb-1.5 md:py-0 md:min-h-24 relative z-50 shadow-lg">
    <div class="flex w-full items-center md:contents">
    <!-- 封面 -->
    <button
        id="tutorial-source"
        type="button"
        @click="openSourcePage"
        class="h-11 w-11 md:w-20 md:h-20 mt-0 shadow-lg border-2 border-surface-1 chamfer-br flex-shrink-0 relative z-10 bg-surface-strong cursor-pointer group overflow-hidden"
        title="打开歌曲源页面"
        aria-label="打开歌曲源页面"
    >
      <TrackArtwork :src="nowPlaying?.music.coverUrl" class="transition-[transform,opacity] duration-300 group-hover:scale-105 group-hover:opacity-50" />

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
           <span v-if="isSeeking" class="font-bold tabular-nums text-accent-text">{{ formatDuration(seekPreview) }} / {{ formatDuration(nowPlaying.music.duration) }}</span>
           <span v-else-if="player.isLoading" class="inline-flex items-center gap-1.5 text-accent-text"><SignalRail active />SYNCING SERVER...</span>
           <span v-else-if="player.isBuffering" class="inline-flex items-center gap-1.5 text-accent-text"><SignalRail active />BUFFERING...</span>
           <span v-else>{{ formatDuration(displayProgress) }} / {{ formatDuration(nowPlaying?.music.duration || 0) }}</span>
        </div>
      </div>

      <!-- 进度条 -->
      <div
          ref="progressTrackRef"
          class="group/progress -my-1 h-6 w-full md:my-0 md:h-8 relative flex items-center cursor-pointer touch-none select-none before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2"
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
          @lostpointercapture="cancelSeek"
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
            class="absolute inset-0 origin-left"
            :class="[player.isErrorState ? 'bg-danger' : 'bg-accent', { 'transition-transform duration-[250ms] ease-linear': !isSeeking }]"
            :style="{ transform: `scaleX(${progressPercent / 100})` }"
        ></div>
        <div class="absolute inset-0 pointer-events-none overflow-clip [overflow-clip-margin:12px]">
          <div class="absolute inset-0" :class="{ 'transition-transform duration-[250ms] ease-linear': !isSeeking }" :style="{ transform: `translateX(${progressPercent}%)` }">
          <div
              v-if="!player.isErrorState"
              class="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 transition-[transform,box-shadow] duration-150 bg-accent group-hover/progress:scale-150"
              :class="isSeeking ? 'scale-150 shadow-[0_0_8px_rgb(var(--accent)/0.65)]' : ''"
          ></div>
          </div>
        </div>
        <DragLens ref="seekLens" :active="isSeeking" :position="`${progressPercent}%`" />
        </div>
      </div>
      
      <!-- 移动端简易控制 -->
      <!-- 手机：时间贴右侧，按钮单独一行居中 -->
      <div class="md:hidden mt-0.5 flex items-center justify-between font-mono text-[10px] text-medical-500 tabular-nums">
        <span class="truncate">
          <span v-if="isSeeking" class="font-bold text-accent-text">{{ formatDuration(seekPreview) }} / {{ formatDuration(nowPlaying.music.duration) }}</span>
          <span v-else-if="player.isLoading" class="inline-flex items-center gap-1.5 text-accent-text"><SignalRail active />SYNCING...</span>
          <span v-else-if="player.isBuffering" class="inline-flex items-center gap-1.5 text-accent-text"><SignalRail active />BUFFERING...</span>
          <span v-else>{{ formatDuration(displayProgress) }} / {{ formatDuration(nowPlaying?.music.duration || 0) }}</span>
        </span>
        <span class="shrink-0 text-medical-500">{{ player.isPaused ? 'PAUSED' : 'PLAYING' }}</span>
      </div>
    </div>
  </div>

      <!-- 手机：主控居中放大，两侧次要动作压平，不再四个等重 -->
      <div class="md:hidden grid w-full grid-cols-5 items-center">
        <!-- 下载：次要，最左 -->
        <span class="relative flex justify-center">
          <button
              id="tutorial-download-mobile"
              @click="downloadCurrentMusic"
              :disabled="downloading"
              :aria-busy="downloading"
              class="flex h-11 w-11 items-center justify-center justify-self-center text-medical-500 active:bg-medical-100 disabled:cursor-wait disabled:opacity-70"
              :aria-label="downloading ? downloadLabel : '下载当前歌曲'"
          >
            <Download class="h-[18px] w-[18px]" />
          </button>
          <SignalRail v-if="downloading" active variant="sweep" :ratio="downloadRatio" class="absolute inset-x-2 bottom-1.5" />
        </span>

        <!-- 播放模式：次要 -->
        <button
            id="tutorial-random-mobile"
            @click="player.cyclePlayMode"
            :disabled="!player.connected || player.isPlayModeLocked"
            class="flex h-11 w-11 items-center justify-center justify-self-center text-medical-500 transition-colors disabled:opacity-50"
            :class="player.playMode !== 'SEQUENTIAL' ? 'text-accent-text' : ''"
            :aria-label="modeTitle"
            :title="modeTitle"
        >
          <ListOrdered v-if="player.playMode === 'SEQUENTIAL'" class="h-[18px] w-[18px]" />
          <Shuffle v-else-if="player.playMode === 'SHUFFLE'" class="h-[18px] w-[18px]" />
          <Repeat1 v-else-if="player.playMode === 'REPEAT_ONE'" class="h-[18px] w-[18px]" />
          <Repeat v-else class="h-[18px] w-[18px]" />
        </button>

        <!-- 播放/暂停：唯一主控，加大加实心 -->
        <button
            id="tutorial-pause-mobile"
            @click="player.togglePause"
            :disabled="player.isPauseLocked && !player.isPaused"
            class="flex h-[52px] w-[52px] items-center justify-center justify-self-center rounded-full bg-surface-strong text-white shadow-lg disabled:opacity-50"
            :aria-label="player.isPaused ? '播放' : '暂停'"
        >
          <GlassLayer />
          <Lock v-if="player.isPauseLocked && !player.isPaused" class="h-5 w-5 text-medical-300" />
          <template v-else>
            <Play v-if="player.isPaused" class="h-6 w-6 translate-x-px fill-current" />
            <Pause v-else class="h-6 w-6 fill-current" />
          </template>
        </button>

        <!-- 下一首：次要，但投票态要显眼 -->
        <button
            id="tutorial-skip-mobile"
            @click="player.playNext"
            :disabled="isSkipDisabled"
            class="relative flex h-11 w-11 items-center justify-center justify-self-center transition-colors disabled:opacity-50"
            :class="voteActive ? 'text-accent-text' : 'text-medical-700'"
            :aria-pressed="player.isVoteSkipEnabled && canVote ? player.hasVoted : undefined"
            :aria-label="skipBtnTitle"
        >
          <SkipForward class="h-[18px] w-[18px] fill-current" />
          <div v-if="voteCountdownText" class="absolute -right-1 -top-1 rounded-sm bg-scrim px-1 font-mono text-[10px] leading-4 text-white">
            {{ voteCountdownText }}
          </div>
          <div v-else-if="voteBadgeText" class="absolute -right-1.5 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-sm bg-accent px-1 text-[10px] font-bold text-accent-fg shadow-sm">
            {{ voteBadgeText }}
          </div>
        </button>

        <!-- 第五格：队列入口 -->
        <button
            id="tutorial-queue-bar"
            type="button"
            class="flex h-11 w-11 items-center justify-center justify-self-center text-medical-500 active:bg-medical-100"
            aria-label="打开队列"
            @click="toggleQueueMobile"
        >
          <ListMusic class="h-[18px] w-[18px]" />
        </button>
      </div>

      <!-- 桌面动作区：满高，右贴边用 ml-auto；手机隐藏 -->
      <div class="hidden md:flex md:ml-auto md:h-full items-center gap-1.5 md:pr-1">
        <span class="relative hidden lg:block">
          <button
              id="tutorial-download"
              @click="downloadCurrentMusic"
              :disabled="downloading"
              :aria-busy="downloading"
              class="flex items-center justify-center h-11 w-11 border border-medical-200 bg-medical-50 text-medical-600 hover:border-accent hover:text-accent-text disabled:cursor-wait disabled:opacity-70"
              :aria-label="downloading ? downloadLabel : '下载当前歌曲'"
          >
            <Download class="h-4 w-4" />
          </button>
          <SignalRail v-if="downloading" active variant="sweep" :ratio="downloadRatio" class="absolute inset-x-1.5 bottom-1.5" />
        </span>

        <button
            id="tutorial-random"
            @click="player.cyclePlayMode"
            :disabled="!player.connected || player.isPlayModeLocked"
            class="flex items-center justify-center h-11 w-11 border border-medical-200 bg-medical-50 text-medical-600 hover:border-accent hover:text-accent-text disabled:opacity-50"
            :class="player.playMode !== 'SEQUENTIAL' ? 'border-accent text-accent-text' : ''"
            :aria-label="modeTitle"
            :title="modeTitle"
        >
          <ListOrdered v-if="player.playMode === 'SEQUENTIAL'" class="h-4 w-4" />
          <Shuffle v-else-if="player.playMode === 'SHUFFLE'" class="h-4 w-4" />
          <Repeat1 v-else-if="player.playMode === 'REPEAT_ONE'" class="h-4 w-4" />
          <Repeat v-else class="h-4 w-4" />
        </button>

        <button
            id="tutorial-pause"
            @click="player.togglePause"
            :disabled="player.isPauseLocked && !player.isPaused"
            class="flex items-center justify-center h-11 w-11 bg-surface-strong text-white border border-surface-strong disabled:opacity-50"
            :aria-label="player.isPaused ? '播放' : '暂停'"
        >
          <GlassLayer />
          <Lock v-if="player.isPauseLocked && !player.isPaused" class="h-4 w-4 text-medical-500" />
          <template v-else>
            <Play v-if="player.isPaused" class="h-4 w-4 fill-current" />
            <Pause v-else class="h-4 w-4 fill-current" />
          </template>
        </button>

        <button
            id="tutorial-next"
            @click="player.playNext"
            :disabled="isSkipDisabled"
            class="relative flex items-center justify-center h-11 w-11 border disabled:opacity-50"
            :class="voteActive ? 'bg-accent border-accent text-accent-fg' : 'bg-medical-50 border-medical-200 text-medical-600'"
            :aria-pressed="player.isVoteSkipEnabled && canVote ? player.hasVoted : undefined"
            :aria-label="skipBtnTitle"
        >
          <SkipForward class="h-4 w-4" />
          <div v-if="voteCountdownText" class="absolute -top-1 -right-1 bg-scrim px-1 font-mono text-[10px] leading-4 text-white">
            {{ voteCountdownText }}
          </div>
          <div v-else-if="voteBadgeText" class="absolute -top-1 -right-1 bg-accent text-accent-fg text-[11px] font-bold px-1 min-w-[12px] h-3 flex items-center justify-center">
            {{ voteBadgeText }}
          </div>
        </button>

        <button
            id="tutorial-volume"
            type="button"
            @click="toggleMute"
            class="isolate relative flex items-center justify-center h-11 w-11 text-medical-600 hover:text-accent-text"
            :aria-label="ui.volume > 0 ? '静音' : '取消静音'"
        >
          <GlassCue press />
          <Volume2 v-if="ui.volume > 0.5" class="h-4 w-4" />
          <Volume1 v-else-if="ui.volume > 0" class="h-4 w-4" />
          <VolumeX v-else class="h-4 w-4" />
        </button>
        <VolumeSlider v-model="ui.volume" class="hidden w-20 lg:block" />
      </div>
  </div>
</template>

<script setup>
import VolumeSlider from './ui/VolumeSlider.vue';
import { ref, computed, nextTick, watch, onUnmounted } from 'vue';
import { usePlayerStore } from '../stores/player';
import { useUiStore } from '../stores/ui';
import { useUserStore } from '../stores/user';
import { formatDuration } from '../utils/format';
import { Download, ListMusic, ListOrdered, Repeat1, Repeat, Shuffle, SkipForward, Play, Pause, Volume2, Volume1, VolumeX, ExternalLink, Zap, Lock } from 'lucide-vue-next';
import TrackArtwork from './TrackArtwork.vue';
import GlassCue from './ui/GlassCue.vue';
import GlassLayer from './ui/GlassLayer.vue';
import DragLens from './ui/DragLens.vue';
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
const toggleQueueMobile = () => { ui.mobileQueueOpen = !ui.mobileQueueOpen; };
const progressTrackRef = ref(null);
const seekLens = ref(null);
let seekPointer;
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
  if (!nowPlaying.value || !player.connected || !event.isPrimary || event.button !== 0 || isSeeking.value) return;
  seekPointer = event.pointerId;
  isSeeking.value = true;
  seekLens.value.sample(event);
  progressTrackRef.value?.setPointerCapture(event.pointerId);
  updateSeekPreview(event);
};

const moveSeek = (event) => {
  if (!isSeeking.value || event.pointerId !== seekPointer) return;
  seekLens.value.sample(event);
  updateSeekPreview(event);
};

const commitSeek = (event) => {
  if (!isSeeking.value || event.pointerId !== seekPointer) return;
  updateSeekPreview(event);
  isSeeking.value = false;
  player.seekTo(seekPreview.value);
};

const cancelSeek = (event) => {
  if (event.pointerId !== seekPointer) return;
  isSeeking.value = false;
};

// A like can replace nowPlaying without changing the track. Keep that drag alive.
watch([() => nowPlaying.value?.music.platform, () => nowPlaying.value?.music.id, () => player.connected], () => {
  if (!isSeeking.value) return;
  isSeeking.value = false;
  if (progressTrackRef.value?.hasPointerCapture(seekPointer)) progressTrackRef.value.releasePointerCapture(seekPointer);
});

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
