<template>
  <div
      ref="containerRef"
      class="bedside-marquee relative flex min-w-0 items-center overflow-hidden"
      :class="fitContent ? 'w-auto' : 'w-full'"
      :style="maskStyle"
      :data-overflow="overflowPx > 1 ? 'true' : 'false'"
      :data-marquee-edge="edge"
  >
    <component
        :is="tag"
        ref="trackRef"
        class="bedside-marquee-track m-0 block whitespace-nowrap will-change-transform"
        :class="textClass"
    >
      {{ text }}
    </component>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { computeMarqueeState } from '../logic/bedsideMode.js';

const props = defineProps({
    text: { type: String, default: '' },
    tag: { type: String, default: 'div' },
    textClass: { type: String, default: '' },
    fitContent: { type: Boolean, default: false },
    speed: { type: Number, default: 34 },
    dwellMs: { type: Number, default: 1500 }
});

const containerRef = ref(null);
const trackRef = ref(null);
const overflowPx = ref(0);
const edge = ref('none');

const MASK_MAP = {
    none: 'none',
    right: 'linear-gradient(to right, #000 0%, #000 calc(100% - 18px), transparent 100%)',
    left: 'linear-gradient(to right, transparent 0%, #000 18px, #000 100%)',
    both: 'linear-gradient(to right, transparent 0%, #000 14px, #000 calc(100% - 14px), transparent 100%)'
};

const maskStyle = computed(() => {
    const mask = MASK_MAP[edge.value] || 'none';
    return {
        maskImage: mask,
        WebkitMaskImage: mask
    };
});

let rafId = null;
let startTime = 0;
let resizeObserver = null;

function stopLoop() {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
}

function applyOffset(offsetPx) {
    const track = trackRef.value;
    if (!track) return;
    track.style.transform = offsetPx > 0.05 ? `translate3d(${(-offsetPx).toFixed(2)}px, 0, 0)` : 'translate3d(0, 0, 0)';
}

function startLoop() {
    stopLoop();
    if (!(overflowPx.value > 1)) {
        edge.value = 'none';
        applyOffset(0);
        return;
    }
    if (typeof requestAnimationFrame !== 'function') {
        edge.value = 'right';
        applyOffset(0);
        return;
    }
    startTime = performance.now();
    edge.value = 'right';
    applyOffset(0);
    const tick = (now) => {
        if (!(overflowPx.value > 1)) {
            rafId = null;
            edge.value = 'none';
            applyOffset(0);
            return;
        }
        const state = computeMarqueeState(now - startTime, overflowPx.value, {
            speedPxPerSec: props.speed,
            dwellMs: props.dwellMs
        });
        applyOffset(state.offsetPx);
        if (edge.value !== state.edge) edge.value = state.edge;
        rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
}

async function measure() {
    await nextTick();
    const container = containerRef.value;
    const track = trackRef.value;
    if (!container || !track) return;
    const nextOverflow = Math.max(0, Math.ceil(track.scrollWidth - container.clientWidth));
    if (nextOverflow !== overflowPx.value) {
        overflowPx.value = nextOverflow;
        startLoop();
    } else if (nextOverflow <= 1) {
        stopLoop();
        edge.value = 'none';
        applyOffset(0);
    }
}

watch(() => props.text, async () => {
    overflowPx.value = -1;
    await measure();
});

const onThemeChange = () => measure();

onMounted(() => {
    measure();
    if (typeof ResizeObserver === 'function' && containerRef.value) {
        resizeObserver = new ResizeObserver(() => measure());
        resizeObserver.observe(containerRef.value);
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('music-party:theme-change', onThemeChange);
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
        document.fonts.ready.then(() => measure()).catch(() => {});
    }
});

onUnmounted(() => {
    stopLoop();
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (typeof window !== 'undefined') {
        window.removeEventListener('music-party:theme-change', onThemeChange);
    }
});
</script>
