<template>
  <button
      id="tutorial-like"
      ref="buttonRef"
      type="button"
      :data-bedside-interactive="interactiveAttr ? '' : undefined"
      class="studio-cover relative bg-medical-50 chamfer-br flex items-center justify-center overflow-hidden transition-all duration-500 cursor-pointer border border-surface-1 shadow-2xl"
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
        enter-active-class="transition-all duration-300 ease-out"
        enter-from-class="opacity-0 scale-90"
        enter-to-class="opacity-100 scale-100"
        leave-active-class="transition-all duration-300 ease-in"
        leave-from-class="opacity-100 scale-100"
        leave-to-class="opacity-0 scale-95"
    >
      <div
          v-if="player.nowPlaying && (isBursting || isHovering)"
          class="absolute inset-0 z-40 flex items-center justify-center select-none"
          :class="(isBursting || isHovering) ? 'bg-scrim/65' : ''"
      >
        <!-- 1. 动态网格背景 (仅在交互时显示) -->
        <div class="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.1)_1px,transparent_1px)] bg-[size:20px_20px] opacity-20"></div>

        <!-- 2. 四角瞄准器 (HUD) -->
        <div class="absolute top-2 left-2 w-2 h-2 border-t border-l border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>
        <div class="absolute top-2 right-2 w-2 h-2 border-t border-r border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>
        <div class="absolute bottom-2 left-2 w-2 h-2 border-b border-l border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>
        <div class="absolute bottom-2 right-2 w-2 h-2 border-b border-r border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>

        <!-- 3. 中央核心交互区 -->
        <div class="relative flex flex-col items-center justify-center gap-2 group">
          <!-- 爆发动画：方形扩散 -->
          <div v-if="isBursting" class="absolute -inset-6 border border-accent bg-accent/20 animate-ping duration-700 z-0"></div>

          <!-- 图标逻辑: 闪电 -->
          <div
              class="relative transition-all duration-300 transform z-10"
              :class="[
                  isBursting ? 'scale-125 text-accent-text drop-shadow-[0_0_15px_rgb(var(--accent))]' :
                   'text-white scale-100 group-hover:scale-110 group-hover:text-white'
              ]"
          >
            <Activity
                v-if="isHovering && !isBursting"
                class="w-10 h-10 animate-pulse"
            />
            <Zap v-else class="w-10 h-10" :class="isBursting ? 'fill-current stroke-none' : ''" />
          </div>

          <!-- 状态文字 -->
          <div
              class="flex items-center gap-1 font-mono text-[10px] tracking-[0.2em] transition-colors duration-300"
              :class="isBursting ? 'text-accent-text' : 'text-white'"
          >
            <span v-if="isBursting">INJECTING...</span>
            <span v-else>REACT_TO_BEAT</span>
          </div>
        </div>
      </div>
    </Transition>

    <img
        v-if="currentCover"
        :src="currentCover"
        alt=""
        class="absolute inset-0 w-full h-full object-cover opacity-80"
        :class="player.isPaused ? '' : 'animate-[pulse_4s_ease-in-out_infinite]'"
    />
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
import { Activity, Zap } from 'lucide-vue-next';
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
