<template>
  <button
      id="tutorial-like"
      ref="buttonRef"
      type="button"
      :data-bedside-interactive="interactiveAttr ? '' : undefined"
      class="studio-cover relative bg-medical-50 chamfer-br flex items-center justify-center overflow-hidden transition-[transform,filter] duration-500 cursor-pointer border border-surface-1 shadow-2xl"
      :class="[
          coverClass,
          player.isPaused ? 'scale-95 grayscale' : 'scale-100'
      ]"
      :aria-label="!player.nowPlaying ? '当前没有歌曲' : (hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞')"
      :aria-pressed="!!hasLiked"
      :disabled="!player.nowPlaying"
      @mouseenter="onMouseEnter"
      @mouseleave="onMouseLeave"
      @click="$emit('like')"
  >
    <!-- 取流中：保留封面，只在底边显示状态灯与细刻度，避免整块遮罩 -->
    <div v-if="player.isLoading" class="absolute inset-x-0 bottom-0 z-50 bg-scrim/80 px-2 pb-1.5 pt-1 text-white">
      <div class="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.16em]">
        <SignalLight active tick />
        <span class="truncate">FETCHING_AUDIO...</span>
      </div>
      <SignalRail active variant="sweep" class="mt-1" />
    </div>

    <!-- 交互遮罩层：全息HUD风格 -->
    <Transition
        enter-active-class="transition-[opacity,transform] duration-200 ease-out"
        enter-from-class="opacity-0 scale-90"
        enter-to-class="opacity-100 scale-100"
        leave-active-class="transition-[opacity,transform] duration-150 ease-in"
        leave-from-class="opacity-100 scale-100"
        leave-to-class="opacity-0 scale-95"
    >
      <div
          v-if="player.nowPlaying && isHovering && !isBursting"
          class="absolute inset-0 z-40 flex items-center justify-center select-none bg-scrim/65"
      >
        <!-- 1. 动态网格背景 (仅在交互时显示) -->
        <div class="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.1)_1px,transparent_1px)] bg-[size:20px_20px] opacity-20"></div>

        <!-- 2. 四角瞄准器 (HUD) -->
        <div class="absolute top-2 left-2 w-2 h-2 border-t border-l border-white/50"></div>
        <div class="absolute top-2 right-2 w-2 h-2 border-t border-r border-white/50"></div>
        <div class="absolute bottom-2 left-2 w-2 h-2 border-b border-l border-white/50"></div>
        <div class="absolute bottom-2 right-2 w-2 h-2 border-b border-r border-white/50"></div>

        <!-- 3. 中央核心交互区 -->
        <div class="relative flex flex-col items-center justify-center gap-2 group">
          <Activity class="w-10 h-10 text-white animate-pulse" />
          <span class="font-mono text-[10px] tracking-[0.2em] text-white">REACT_TO_BEAT</span>
        </div>
      </div>
    </Transition>
    <LikeBurst v-if="isBursting" />

    <TrackArtwork v-if="currentCover" :src="currentCover" :pulse="!player.isPaused" />
    <div v-else class="flex flex-col items-center text-medical-500">
      <div class="w-16 h-16 border-2 border-medical-300 mb-2 rotate-45"></div>
      <span class="font-mono text-xs tracking-widest">NO MEDIA</span>
    </div>
    <div class="absolute inset-0 bg-[url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAADCAYAAABS3WWCAAAAE0lEQVQYV2NkYGD4zwABjFAQAwBATgMJy2B8NAAAAABJRU5ErkJggg==')] opacity-20 pointer-events-none z-20"></div>

    <!-- 状态标签 -->
    <div class="absolute top-0 left-0 z-50 px-3 py-1 font-mono text-xs font-bold chamfer-br transition-colors duration-300 bg-scrim/80 backdrop-blur-sm text-white">
      {{ !player.nowPlaying ? 'IDLE' : (player.isPaused ? 'PAUSED' : 'PLAYING') }}
    </div>
  </button>
</template>

<script setup>
import { computed, ref } from 'vue';
import TrackArtwork from './TrackArtwork.vue';
import LikeBurst from './LikeBurst.vue';
import { Activity } from 'lucide-vue-next';
import { usePlayerStore } from '../stores/player';
import SignalLight from './SignalLight.vue';
import SignalRail from './SignalRail.vue';

const props = defineProps({
    coverClass: {
        type: String,
        default: 'w-64 h-64 md:w-[clamp(196px,26vh,288px)] md:h-[clamp(196px,26vh,288px)]'
    },
    isHovering: { type: Boolean, default: false },
    isBursting: { type: Boolean, default: false },
    hasLiked: { type: Boolean, default: false },
    allowHover: { type: Boolean, default: true },
    interactiveAttr: { type: Boolean, default: false }
});

const emit = defineEmits(['like', 'hover-change']);

const player = usePlayerStore();
const buttonRef = ref(null);
const currentCover = computed(() => player.nowPlaying?.music.coverUrl);

const onMouseEnter = () => {
    if (props.allowHover && player.nowPlaying) emit('hover-change', true);
};

const onMouseLeave = () => {
    if (props.allowHover) emit('hover-change', false);
};

defineExpose({ el: buttonRef });
</script>
