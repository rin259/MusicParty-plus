<template>
  <div
      ref="viewportRef"
      class="bedside-lyrics-viewport pointer-events-none relative h-full w-full select-none overflow-hidden font-lyric"
      :style="viewportStyle"
  >
    <div
        v-for="item in renderedItems"
        :key="item.id"
        :ref="el => setRowEl(item.id, el)"
        class="bedside-lyric-row absolute right-0 top-0"
        :class="item.isActive ? 'is-active text-medical-900' : 'text-medical-600'"
        :style="{ left: `${maxArcShift + 8}px` }"
        :data-active="item.isActive ? 'true' : 'false'"
        :data-distance="item.distance"
    >
      <div class="bedside-lyric-primary text-[clamp(1rem,min(3.6dvh,3.1vw),1.55rem)] font-bold leading-snug tracking-tight break-words">
        {{ item.primary }}
      </div>
      <div
          v-if="item.secondary"
          class="bedside-lyric-secondary mt-1 whitespace-pre-line text-[clamp(0.78rem,min(2.5dvh,2.2vw),1.1rem)] font-normal leading-snug text-medical-500 break-words"
      >
        {{ item.secondary }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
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
    findActiveGroupIndex,
    groupBilingualLyrics
} from '../logic/bedsideMode.js';

const props = defineProps({
    lines: { type: Array, default: () => [] },
    activeIndex: { type: Number, default: -1 },
    trackKey: { type: [String, Number], default: '' },
    arcRadius: { type: Number, default: 540 },
    maxArcShift: { type: Number, default: 48 }
});

const ROW_GAP_PX = 18;
const WINDOW_RADIUS = 7;
const BLOOM_FREQUENCY = 1.95;
const OMEGA = 2 * Math.PI * BLOOM_FREQUENCY;
const EXIT_DURATION_MS = 460;

const viewportRef = ref(null);
const rowEls = new Map();
const springs = new Map();
const exitingIds = ref(new Map());

const setRowEl = (id, el) => {
    if (el) rowEls.set(id, el);
    else rowEls.delete(id);
};

const groups = computed(() => groupBilingualLyrics(props.lines));
const activeGroupIndex = computed(() => findActiveGroupIndex(groups.value, props.activeIndex));
const focusGroupIndex = computed(() => {
    if (!groups.value.length) return -1;
    return activeGroupIndex.value >= 0 ? activeGroupIndex.value : 0;
});

const visibleSlice = computed(() => {
    const list = groups.value;
    const center = focusGroupIndex.value;
    if (!list.length || center < 0) return [];
    const start = Math.max(0, center - WINDOW_RADIUS);
    const end = Math.min(list.length, center + WINDOW_RADIUS + 1);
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

const viewportStyle = computed(() => ({
    maskImage: 'linear-gradient(to bottom, transparent 0%, #000 13%, #000 87%, transparent 100%)',
    WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 13%, #000 87%, transparent 100%)'
}));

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
    return h > 0 ? h * 0.5 : 220;
}

function writeRowStyle(id, state, stageCenterY) {
    const el = rowEls.get(id);
    if (!el) return;
    const shiftX = computeBedsideLyricArcShift(state.p, props.arcRadius, props.maxArcShift);
    const topPx = stageCenterY + state.p - state.height * 0.5;
    el.style.transform = `translate3d(${shiftX.toFixed(2)}px, ${topPx.toFixed(2)}px, 0) scale(${state.scale.toFixed(4)})`;
    el.style.opacity = state.opacity.toFixed(3);
    el.style.filter = state.blur > 0.08 ? `blur(${state.blur.toFixed(2)}px)` : 'none';
}

function measureHeights(slice) {
    return slice.map((item) => {
        const el = rowEls.get(item.id);
        if (!el) return 40;
        return Math.ceil(el.offsetHeight || el.getBoundingClientRect?.().height || 40);
    });
}

function computeCenteredTargets(slice, heights) {
    const n = slice.length;
    if (n === 0) return [];
    const targets = new Array(n).fill(0);
    const centerPos = slice.findIndex(item => item.distance === 0);
    const pivot = centerPos >= 0 ? centerPos : 0;

    targets[pivot] = 0;

    // Stack above lines upward (negative dy)
    let upCursor = -(heights[pivot] * 0.5);
    for (let i = pivot - 1; i >= 0; i--) {
        upCursor -= ROW_GAP_PX + heights[i] * 0.5;
        targets[i] = upCursor;
        upCursor -= heights[i] * 0.5;
    }

    // Stack below lines downward (positive dy)
    let downCursor = heights[pivot] * 0.5;
    for (let i = pivot + 1; i < n; i++) {
        downCursor += ROW_GAP_PX + heights[i] * 0.5;
        targets[i] = downCursor;
        downCursor += heights[i] * 0.5;
    }

    return targets;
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
    const targets = computeCenteredTargets(slice, heights);
    const now = performance.now();
    const activeIds = new Set(slice.map(item => item.id));

    if (instant) {
        stopLoop();
        exitingIds.value = new Map();
        springs.clear();
        slice.forEach((item, i) => {
            const y = targets[i];
            const vis = computeBedsideLyricVisuals(item.distance);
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

    // Track rows leaving the visible window
    const nextExiting = new Map(exitingIds.value);
    const topEdge = (targets[0] ?? -160) - 64;
    const bottomEdge = (targets[targets.length - 1] ?? 160) + 64;
    for (const oldItem of oldSlice) {
        if (!activeIds.has(oldItem.id)) {
            const prevState = springs.get(oldItem.id);
            if (prevState) {
                const exitGoal = oldItem.distance <= 0 ? topEdge : bottomEdge;
                prevState.nextGoal = exitGoal;
                prevState.nextOpacity = 0;
                prevState.nextBlur = 6.2;
                prevState.nextScale = 0.88;
                prevState.at = now + computeCascadeDelay(WINDOW_RADIUS);
                nextExiting.set(oldItem.id, { item: oldItem, expiresAt: now + EXIT_DURATION_MS });
            }
        }
    }
    if (nextExiting.size !== exitingIds.value.size) {
        exitingIds.value = nextExiting;
    }

    slice.forEach((item, i) => {
        const y = targets[i];
        const vis = computeBedsideLyricVisuals(item.distance);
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
            const startY = enterFromBelow ? y + 42 : y - 42;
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
                blur: Math.max(vis.blur, 5),
                targetBlur: Math.max(vis.blur, 5),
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
        const mode = resolveLyricTransition(lastFocusIdx, nextIdx, { trackChanged });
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

.bedside-lyric-row.is-active .bedside-lyric-primary {
  text-shadow:
    0 0 22px rgb(var(--medical-900) / 0.18),
    0 0 10px rgb(var(--accent) / 0.14);
}
</style>
