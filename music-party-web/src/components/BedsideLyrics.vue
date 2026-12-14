<template>
  <div
      ref="viewportRef"
      class="bedside-lyrics-viewport pointer-events-none relative h-full w-full select-none overflow-hidden font-lyric"
      :class="{ 'is-portrait': isPortrait }"
      :style="viewportStyle"
  >
    <div
        v-for="item in renderedItems"
        :key="item.id"
        :ref="el => setRowEl(item.id, el)"
        class="bedside-lyric-row absolute top-0"
        :class="[
            isPortrait ? 'inset-x-0 text-center is-portrait-row' : 'right-0 text-left',
            item.isActive ? 'is-active text-medical-900' : 'text-medical-600'
        ]"
        :style="isPortrait ? undefined : { left: `${maxArcShift + 8}px` }"
        :data-active="item.isActive ? 'true' : 'false'"
        :data-distance="item.distance"
    >
      <div
          class="bedside-lyric-primary tracking-tight break-words"
          :class="isPortrait
              ? [
                  item.isActive ? 'font-bold' : 'font-medium',
                  hasSecondary ? 'text-xs leading-[1.25] line-clamp-1' : 'text-[13px] leading-[1.35] line-clamp-2'
                ]
              : 'text-[clamp(1rem,min(3.6dvh,3.1vw),2.15rem)] font-bold leading-snug'"
      >
        <span
            v-if="item.isIntro && !isPortrait"
            class="bedside-intro-dots"
            :class="{ 'is-breathing': item.isActive && !isPaused }"
            role="img"
            aria-label="前奏"
        >
          <span class="bedside-intro-dot" style="--dot-index: 0" aria-hidden="true"></span>
          <span class="bedside-intro-dot" style="--dot-index: 1" aria-hidden="true"></span>
          <span class="bedside-intro-dot" style="--dot-index: 2" aria-hidden="true"></span>
        </span>
        <WordSyncedText
            v-else-if="item.isActive && item.words?.length"
            :words="item.words"
            :active="item.isActive"
            :is-paused="isPaused"
            :get-progress="getProgress"
            :progress-ms="progressMs"
        />
        <template v-else>{{ item.primary }}</template>
      </div>
      <div
          v-if="item.secondary"
          class="bedside-lyric-secondary font-normal text-medical-500 break-words"
          :class="isPortrait
              ? 'mt-0.5 text-center text-[10px] leading-[1.2] line-clamp-1'
              : 'mt-1 whitespace-pre-line text-left tracking-tight text-[clamp(0.75rem,min(2.3dvh,2vw),1.3rem)] leading-snug'"
      >
        {{ item.secondary }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import WordSyncedText from './WordSyncedText.vue';
import {
    BLOOM_CONFIG,
    computeCascadeDelay,
    isSpringSettled,
    resolveLyricTransition,
    stepCriticallyDampedSpring
} from '../logic/lyricBloom.js';
import {
    computeBedsideLyricArcShift,
    computeBedsideLyricVisuals,
    computeCenteredLyricTargets,
    findActiveGroupIndex,
    groupBilingualLyrics
} from '../logic/bedsideMode.js';

const props = defineProps({
    lines: { type: Array, default: () => [] },
    activeIndex: { type: Number, default: -1 },
    trackKey: { type: [String, Number], default: '' },
    arcRadius: { type: Number, default: 540 },
    maxArcShift: { type: Number, default: 48 },
    variant: {
        type: String,
        default: 'bedside',
        validator: value => value === 'bedside' || value === 'portrait'
    },
    getProgress: { type: Function, default: null },
    progressMs: { type: Number, default: 0 },
    isPaused: { type: Boolean, default: false }
});

const BLOOM_FREQUENCY = 1.95;
const OMEGA = 2 * Math.PI * BLOOM_FREQUENCY;
const EXIT_DURATION_MS = 460;

const isPortrait = computed(() => props.variant === 'portrait');
const useBlur = computed(() => !isPortrait.value);
const useArcShift = computed(() => !isPortrait.value);
const windowRadius = computed(() => (isPortrait.value ? 1 : 7));

const viewportRef = ref(null);
const rowEls = new Map();
const springs = new Map();
const exitingIds = ref(new Map());

const setRowEl = (id, el) => {
    if (el) rowEls.set(id, el);
    else rowEls.delete(id);
};

const groups = computed(() => groupBilingualLyrics(props.lines));
const hasSecondary = computed(() => groups.value.some(group => Boolean(group.secondary)));
const enterOffsetPx = computed(() => (isPortrait.value ? 24 : 42));
const exitEdgePadding = computed(() => (isPortrait.value ? 28 : 64));
const activeGroupIndex = computed(() => findActiveGroupIndex(groups.value, props.activeIndex));
const focusGroupIndex = computed(() => {
    if (!groups.value.length) return -1;
    return activeGroupIndex.value;
});

const visibleSlice = computed(() => {
    const list = groups.value;
    if (!list.length) return [];
    const center = focusGroupIndex.value;
    const radius = windowRadius.value;
    if (center < 0) {
        const end = Math.min(list.length, radius);
        return list.slice(0, end).map((group, groupIndex) => ({
            ...group,
            groupIndex,
            distance: groupIndex + 1,
            isActive: false
        }));
    }
    const start = Math.max(0, center - radius);
    const end = Math.min(list.length, center + radius + 1);
    return list.slice(start, end).map((group, offset) => {
        const groupIndex = start + offset;
        const distance = groupIndex - center;
        return {
            ...group,
            groupIndex,
            distance,
            isActive: distance === 0
        };
    });
});

const renderedItems = computed(() => {
    const activeSet = new Set(visibleSlice.value.map(item => item.id));
    const items = [];
    for (const [id, entry] of exitingIds.value.entries()) {
        if (!activeSet.has(id)) {
            items.push({ ...entry.item, isActive: false, isExiting: true });
        }
    }
    for (const item of visibleSlice.value) {
        items.push({ ...item, isExiting: false });
    }
    return items;
});

const viewportStyle = computed(() => {
    const mask = isPortrait.value
        ? 'linear-gradient(to bottom, transparent 0%, #000 5%, #000 95%, transparent 100%)'
        : 'linear-gradient(to bottom, transparent 0%, #000 13%, #000 87%, transparent 100%)';
    return { maskImage: mask, WebkitMaskImage: mask };
});

let rafId = null;
let lastFrameAt = 0;
let resizeObserver = null;
let lastViewportW = 0;
let lastViewportH = 0;
let lastFocusIdx = focusGroupIndex.value;
let lastTrackKey = props.trackKey;
let lastLines = props.lines;
let prevSlice = [];
let layoutToken = 0;

function getStageCenterY() {
    const h = viewportRef.value?.clientHeight || 0;
    return h > 0 ? h * 0.5 : (isPortrait.value ? 52 : 220);
}

function writeRowStyle(id, state, stageCenterY) {
    const el = rowEls.get(id);
    if (!el) return;
    const shiftX = useArcShift.value
        ? computeBedsideLyricArcShift(state.p, props.arcRadius, props.maxArcShift)
        : 0;
    const topPx = stageCenterY + state.p - state.height * 0.5;
    el.style.transform = `translate3d(${shiftX.toFixed(2)}px, ${topPx.toFixed(2)}px, 0) scale(${state.scale.toFixed(4)})`;
    el.style.opacity = state.opacity.toFixed(3);
    el.style.filter = (useBlur.value && state.blur > 0.08) ? `blur(${state.blur.toFixed(2)}px)` : 'none';
}

function measureHeights(slice) {
    const fallback = isPortrait.value ? 18 : 40;
    return slice.map((item) => {
        const el = rowEls.get(item.id);
        if (!el) return fallback;
        return Math.ceil(el.offsetHeight || el.getBoundingClientRect?.().height || fallback);
    });
}

function getRowGapPx() {
    if (isPortrait.value) return hasSecondary.value ? 6 : 10;
    const h = viewportRef.value?.clientHeight || 0;
    return h >= 700 ? 24 : 18;
}
function stopLoop() {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
}

function startLoop() {
    if (rafId !== null || typeof requestAnimationFrame !== 'function') return;
    lastFrameAt = performance.now();
    const tick = (now) => {
        const rawDt = (now - lastFrameAt) / 1000;
        lastFrameAt = now;
        const dt = Math.min(BLOOM_CONFIG.maxStepSec, Math.max(1 / 240, rawDt));
        const stageCenterY = getStageCenterY();

        let anyMoving = false;
        let expiredAny = false;
        const visualRate = 1 - Math.exp(-dt * 8.5);

        for (const [id, state] of springs.entries()) {
            if (state.at > 0 && now < state.at) {
                anyMoving = true;
                writeRowStyle(id, state, stageCenterY);
                continue;
            }
            if (state.at > 0 && now >= state.at) {
                state.goal = state.nextGoal;
                state.targetOpacity = state.nextOpacity;
                state.targetBlur = state.nextBlur;
                state.targetScale = state.nextScale;
                state.at = 0;
            }

            stepCriticallyDampedSpring(state, dt, OMEGA);

            state.opacity += (state.targetOpacity - state.opacity) * visualRate;
            state.blur += (state.targetBlur - state.blur) * visualRate;
            state.scale += (state.targetScale - state.scale) * visualRate;

            if (Math.abs(state.opacity - state.targetOpacity) < 0.004) state.opacity = state.targetOpacity;
            if (Math.abs(state.blur - state.targetBlur) < 0.04) state.blur = state.targetBlur;
            if (Math.abs(state.scale - state.targetScale) < 0.001) state.scale = state.targetScale;

            writeRowStyle(id, state, stageCenterY);

            const settled = isSpringSettled(state)
                && state.opacity === state.targetOpacity
                && state.blur === state.targetBlur
                && state.scale === state.targetScale;
            if (!settled) anyMoving = true;
        }

        if (exitingIds.value.size) {
            for (const [id, entry] of exitingIds.value.entries()) {
                if (now >= entry.expiresAt) {
                    exitingIds.value.delete(id);
                    springs.delete(id);
                    expiredAny = true;
                } else {
                    anyMoving = true;
                }
            }
            if (expiredAny) {
                exitingIds.value = new Map(exitingIds.value);
            }
        }

        if (anyMoving) {
            rafId = requestAnimationFrame(tick);
        } else {
            rafId = null;
        }
    };
    rafId = requestAnimationFrame(tick);
}

async function syncLayout({ instant = false, oldSlice = [], direction = 1 } = {}) {
    const token = ++layoutToken;
    await nextTick();
    if (token !== layoutToken) return;

    const slice = visibleSlice.value;
    const stageCenterY = getStageCenterY();
    if (!slice.length) {
        stopLoop();
        springs.clear();
        exitingIds.value = new Map();
        prevSlice = [];
        return;
    }

    const heights = measureHeights(slice);
    const targets = computeCenteredLyricTargets(slice, heights, getRowGapPx());
    const now = performance.now();
    const activeIds = new Set(slice.map(item => item.id));
    const blurEnabled = useBlur.value;
    const visualsFor = (distance) => {
        const visual = computeBedsideLyricVisuals(distance, { blur: blurEnabled });
        return isPortrait.value ? { ...visual, opacity: 1 } : visual;
    };

    if (instant) {
        stopLoop();
        exitingIds.value = new Map();
        springs.clear();
        slice.forEach((item, i) => {
            const y = targets[i];
            const vis = visualsFor(item.distance);
            const state = {
                height: heights[i],
                p: y, v: 0, goal: y, nextGoal: y, at: 0,
                opacity: vis.opacity, targetOpacity: vis.opacity, nextOpacity: vis.opacity,
                blur: vis.blur, targetBlur: vis.blur, nextBlur: vis.blur,
                scale: vis.scale, targetScale: vis.scale, nextScale: vis.scale
            };
            springs.set(item.id, state);
            writeRowStyle(item.id, state, stageCenterY);
        });
        prevSlice = [...slice];
        return;
    }

    // Track rows leaving the visible window, and cancel stale exits for re-entering rows
    const nextExiting = new Map(exitingIds.value);
    let exitingChanged = false;
    for (const id of activeIds) {
        if (nextExiting.delete(id)) exitingChanged = true;
    }
    const edgePad = exitEdgePadding.value;
    const defaultEdge = isPortrait.value ? 28 : 160;
    const topEdge = (targets[0] ?? -defaultEdge) - edgePad;
    const bottomEdge = (targets[targets.length - 1] ?? defaultEdge) + edgePad;
    const exitDelay = computeCascadeDelay(windowRadius.value);
    for (const oldItem of oldSlice) {
        if (!activeIds.has(oldItem.id)) {
            const prevState = springs.get(oldItem.id);
            if (prevState) {
                const exitGoal = oldItem.distance <= 0 ? topEdge : bottomEdge;
                prevState.nextGoal = exitGoal;
                prevState.nextOpacity = 0;
                prevState.nextBlur = blurEnabled ? 6.2 : 0;
                prevState.nextScale = 0.88;
                prevState.at = now + exitDelay;
                nextExiting.set(oldItem.id, { item: oldItem, expiresAt: now + EXIT_DURATION_MS });
                exitingChanged = true;
            }
        }
    }
    if (exitingChanged) {
        exitingIds.value = nextExiting;
    }

    const enterOffset = enterOffsetPx.value;
    slice.forEach((item, i) => {
        const y = targets[i];
        const vis = visualsFor(item.distance);
        // Radiate Bloom wave from the newly active focus line outward
        const cascadeRank = direction >= 0
            ? Math.max(0, item.distance >= 0 ? item.distance : Math.abs(item.distance) - 1)
            : Math.abs(item.distance);
        const delay = computeCascadeDelay(cascadeRank);
        const existing = springs.get(item.id);

        if (existing) {
            existing.height = heights[i];
            if (delay === 0) {
                existing.goal = y;
                existing.nextGoal = y;
                existing.targetOpacity = vis.opacity;
                existing.nextOpacity = vis.opacity;
                existing.targetBlur = vis.blur;
                existing.nextBlur = vis.blur;
                existing.targetScale = vis.scale;
                existing.nextScale = vis.scale;
                existing.at = 0;
            } else {
                existing.nextGoal = y;
                existing.nextOpacity = vis.opacity;
                existing.nextBlur = vis.blur;
                existing.nextScale = vis.scale;
                existing.at = now + delay;
            }
            writeRowStyle(item.id, existing, stageCenterY);
        } else {
            const enterFromBelow = item.distance >= 0;
            const startY = enterFromBelow ? y + enterOffset : y - enterOffset;
            const enterBlur = blurEnabled ? Math.max(vis.blur, 5) : 0;
            const state = {
                height: heights[i],
                p: startY,
                v: 0,
                goal: startY,
                nextGoal: y,
                at: now + delay,
                opacity: 0,
                targetOpacity: 0,
                nextOpacity: vis.opacity,
                blur: enterBlur,
                targetBlur: enterBlur,
                nextBlur: vis.blur,
                scale: vis.scale * 0.96,
                targetScale: vis.scale * 0.96,
                nextScale: vis.scale
            };
            springs.set(item.id, state);
            writeRowStyle(item.id, state, stageCenterY);
        }
    });

    prevSlice = [...slice];
    startLoop();
}

watch(
    () => [focusGroupIndex.value, props.lines, props.trackKey],
    ([nextIdx, nextLines, nextTrack], _prev, onCleanup) => {
        let cancelled = false;
        onCleanup(() => { cancelled = true; });
        const oldSlice = prevSlice;
        const trackChanged = nextTrack !== lastTrackKey || nextLines !== lastLines;
        const isIntroStep = !trackChanged && ((lastFocusIdx === -1 && nextIdx === 0) || (lastFocusIdx === 0 && nextIdx === -1));
        const mode = isIntroStep ? 'bloom' : resolveLyricTransition(lastFocusIdx, nextIdx, { trackChanged });
        const direction = nextIdx >= lastFocusIdx ? 1 : -1;
        lastFocusIdx = nextIdx;
        lastTrackKey = nextTrack;
        lastLines = nextLines;
        if (!cancelled) {
            syncLayout({ instant: mode === 'instant', oldSlice, direction });
        }
    }
);

watch(
    () => props.variant,
    () => syncLayout({ instant: true })
);

watch(
    () => [props.arcRadius, props.maxArcShift],
    () => {
        const stageCenterY = getStageCenterY();
        for (const [id, state] of springs.entries()) {
            writeRowStyle(id, state, stageCenterY);
        }
    }
);

watch(viewportRef, (el) => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (el && typeof ResizeObserver === 'function') {
        lastViewportW = Math.round(el.clientWidth);
        lastViewportH = Math.round(el.clientHeight);
        resizeObserver = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            const nextW = Math.round(rect?.width ?? el.clientWidth);
            const nextH = Math.round(rect?.height ?? el.clientHeight);
            if (nextW === lastViewportW && nextH === lastViewportH) return;
            lastViewportW = nextW;
            lastViewportH = nextH;
            syncLayout({ instant: true });
        });
        resizeObserver.observe(el);
    }
    if (el) syncLayout({ instant: true });
}, { flush: 'post' });

const onThemeChange = () => syncLayout({ instant: true });

onMounted(() => {
    syncLayout({ instant: true });
    if (typeof window !== 'undefined') {
        window.addEventListener('music-party:theme-change', onThemeChange);
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
        document.fonts.ready.then(() => syncLayout({ instant: true })).catch(() => {});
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

<style scoped>
.bedside-lyric-row {
  transform-origin: left center;
  will-change: transform, opacity, filter;
  transition: color 360ms cubic-bezier(0.4, 0.1, 0, 1);
}

.bedside-lyrics-viewport.is-portrait .bedside-lyric-row {
  transform-origin: center center;
  will-change: transform, opacity;
}
.is-portrait .bedside-lyric-row :deep(.word-sync-token[data-word-state="unlit"]) {
  color: rgb(var(--medical-600));
}

.bedside-lyrics-viewport:not(.is-portrait) .bedside-lyric-row.is-active .bedside-lyric-primary:not(:has(.word-sync-line)),
.bedside-lyrics-viewport:not(.is-portrait) .bedside-lyric-row.is-active .bedside-lyric-primary :deep(.word-sync-token[data-word-state="lit"]) {
  text-shadow:
    0 0 22px rgb(var(--medical-900) / 0.18),
    0 0 10px rgb(var(--accent) / 0.14);
}

.bedside-intro-dots {
  display: inline-flex;
  align-items: center;
  gap: 0.36em;
  height: 1.15em;
  vertical-align: middle;
}

.bedside-intro-dot {
  width: 0.42em;
  height: 0.42em;
  border-radius: 9999px;
  background-color: currentColor;
  transition: box-shadow 360ms cubic-bezier(0.4, 0.1, 0, 1);
}

.bedside-lyric-row.is-active .bedside-intro-dot {
  box-shadow:
    0 0 18px rgb(var(--medical-900) / 0.22),
    0 0 8px rgb(var(--accent) / 0.16);
}

.bedside-intro-dots.is-breathing .bedside-intro-dot {
  animation: bedside-intro-dot-breathe 1.8s ease-in-out infinite;
  animation-delay: calc(var(--dot-index) * 240ms);
}

@keyframes bedside-intro-dot-breathe {
  0%, 100% {
    opacity: 0.45;
    transform: scale(0.88);
  }
  50% {
    opacity: 1;
    transform: scale(1.06);
  }
}
</style>
