<template>
  <!-- 移动端紧凑两行模式：固定高度不顶动外层流式布局，新句微位移从模糊渐显 -->
  <div v-if="compact" class="flex min-h-[3.5rem] flex-col justify-center gap-1 overflow-hidden text-center font-lyric">
    <Transition name="lyric-bloom-compact" mode="out-in">
      <p :key="compactCurrentKey" class="line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-5 text-medical-900">
        {{ compactCurrentLine || '…' }}
      </p>
    </Transition>
    <Transition name="lyric-bloom-compact" mode="out-in">
      <p :key="compactNextKey" class="line-clamp-1 min-h-[1rem] text-[11px] leading-4 text-medical-500">
        {{ compactNextLine }}
      </p>
    </Transition>
  </div>

  <!-- 桌面 / 堆叠模式：底部锚定历史歌词，Bloom 临界阻尼弹簧错峰上滑，底行新句从模糊渐显 -->
  <div
      v-else
      ref="viewportRef"
      class="lyric-stage-viewport relative w-full overflow-hidden font-lyric text-xs font-normal leading-tight"
      :class="viewportClass"
  >
    <div
        v-if="isIntroWaiting"
        data-intro="true"
        class="flex items-start justify-center font-bold text-medical-900 md:justify-start"
    >
      <span class="mr-2 hidden shrink-0 animate-pulse font-mono text-[10px] leading-tight text-accent-text md:inline">&gt;</span>
      <span>· · ·</span>
    </div>
    <div
        v-for="item in renderedItems"
        :key="item.id"
        :ref="el => setRowEl(item.id, el)"
        class="lyric-stage-row absolute inset-x-0 bottom-0 flex items-start justify-center md:justify-start"
        :class="item.isTranslation ? 'text-medical-500 font-normal' : (item.isActive ? 'text-medical-900 font-bold' : 'text-medical-500')"
        :data-active="item.isActive ? 'true' : 'false'"
        :data-translation="item.isTranslation ? 'true' : 'false'"
    >
      <span
          class="mr-2 hidden shrink-0 font-mono text-[10px] leading-tight text-accent-text md:inline"
          :class="item.isTranslation ? 'opacity-40' : { 'animate-pulse': item.isActive }"
      >&gt;</span>
      <span class="min-w-0 break-words">
        <WordSyncedText
            v-if="item.isActive && !item.isTranslation && item.words?.length"
            :words="item.words"
            :active="item.isActive"
            :is-paused="isPaused"
            :get-progress="getProgress"
            :progress-ms="progressMs"
        />
        <template v-else>{{ item.text }}</template>
      </span>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import WordSyncedText from './WordSyncedText.vue';
import {
    BLOOM_CONFIG,
    classifyStackTransitionBounds,
    computeBottomStackTargets,
    computeCascadeDelay,
    computeStageViewportMetrics,
    computeVisibleStackExtent,
    isSpringSettled,
    resolveLyricTransition,
    resolveNewStackRowEdge,
    stepCriticallyDampedSpring
} from '../logic/lyricBloom.js';

const props = defineProps({
    lines: { type: Array, default: () => [] },
    activeIndex: { type: Number, default: -1 },
    trackKey: { type: [String, Number], default: '' },
    compact: { type: Boolean, default: false },
    maxHistory: { type: Number, default: 30 },
    maxHeight: { type: Number, default: null },
    viewportClass: { type: String, default: 'max-h-56' },
    getProgress: { type: Function, default: null },
    progressMs: { type: Number, default: 0 },
    isPaused: { type: Boolean, default: false }
});

const ROW_GAP_PX = 4;
const EXIT_DURATION_MS = 420;
const OMEGA = 2 * Math.PI * BLOOM_CONFIG.frequency;

const viewportRef = ref(null);
const rowEls = new Map();
const springs = new Map();
const exitingIds = ref(new Map()); // id -> { line, expiresAt }

const setRowEl = (id, el) => {
    if (el) rowEls.set(id, el);
    else rowEls.delete(id);
};

// --- Compact (mobile) computeds ---
const isIntroWaiting = computed(() => props.lines.length > 0 && props.activeIndex < 0);

const compactCurrentLine = computed(() => {
    if (!props.lines.length || props.activeIndex < 0) return '';
    return props.lines[props.activeIndex]?.text || '';
});

const compactNextLine = computed(() => {
    if (!props.lines.length) return '';
    if (props.activeIndex < 0) return props.lines[0]?.text || '';
    return props.lines[props.activeIndex + 1]?.text || '';
});

const compactCurrentKey = computed(() => `${props.trackKey}:${props.activeIndex}:${compactCurrentLine.value}`);
const compactNextKey = computed(() => `${props.trackKey}:${props.activeIndex}:${compactNextLine.value}`);

// --- Stack (desktop / bedside) visible window ---
const activeSlice = computed(() => {
    const list = props.lines;
    if (!list.length) return [];
    const idx = props.activeIndex;
    if (idx < 0) {
        return [];
    }
    let start = Math.max(0, idx - props.maxHistory);
    if (start < idx && list[start]?.isTranslation) {
        start++;
    }
    return list.slice(start, idx + 1);
});

const renderedItems = computed(() => {
    const activeSet = new Set(activeSlice.value.map(l => l.id));
    const items = [];
    for (const [id, entry] of exitingIds.value.entries()) {
        if (!activeSet.has(id)) {
            items.push({ ...entry.line, isActive: false, isExiting: true });
        }
    }
    const lastIdx = activeSlice.value.length - 1;
    const activeTime = props.activeIndex >= 0 ? activeSlice.value[lastIdx]?.time : null;
    activeSlice.value.forEach((line, i) => {
        const isActive = activeTime !== null
            ? line.time === activeTime
            : i === lastIdx;
        items.push({ ...line, isActive, isExiting: false });
    });
    return items;
});

let rafId = null;
let lastFrameAt = 0;
let resizeObserver = null;
let lastViewportWidth = 0;
let lastActiveIndex = props.activeIndex;
let lastTrackKey = props.trackKey;
let lastLines = props.lines;
let prevVisibleSlice = [];
let layoutToken = 0;

function writeRowStyle(id, state) {
    const el = rowEls.get(id);
    if (!el) return;
    el.style.transform = `translate3d(0, ${state.p.toFixed(2)}px, 0)`;
    el.style.opacity = state.opacity.toFixed(3);
    el.style.filter = state.blur > 0.08 ? `blur(${state.blur.toFixed(2)}px)` : 'none';
}

function measureHeights(slice) {
    return slice.map((line) => {
        const el = rowEls.get(line.id);
        if (!el) return 16;
        const rectHeight = el.getBoundingClientRect?.().height || 0;
        return Math.ceil(Math.max(rectHeight, el.offsetHeight || 0)) || 16;
    });
}

function resolveCapHeight() {
    if (typeof props.maxHeight === 'number' && props.maxHeight > 0) {
        return { cap: props.maxHeight, dynamicHeight: true };
    }
    const el = viewportRef.value;
    if (el && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const cssMax = parseFloat(window.getComputedStyle(el).maxHeight);
        if (Number.isFinite(cssMax) && cssMax > 0) {
            return { cap: cssMax, dynamicHeight: true };
        }
        return { cap: el.clientHeight || 0, dynamicHeight: false };
    }
    return { cap: 224, dynamicHeight: true };
}

function applyViewportMetrics(slice) {
    const el = viewportRef.value;
    if (!el) return;
    const { cap, dynamicHeight } = resolveCapHeight();
    const rows = [];
    for (const line of slice) {
        const state = springs.get(line.id);
        if (state) rows.push({ height: state.height, p: state.p });
    }
    const rawExtent = computeVisibleStackExtent(rows);
    const metrics = computeStageViewportMetrics(rawExtent, cap);

    if (dynamicHeight) {
        el.style.height = `${metrics.height.toFixed(2)}px`;
    } else {
        el.style.height = '';
    }

    if (metrics.fadePx > 0.5) {
        const mask = `linear-gradient(to bottom, transparent 0px, #000 ${metrics.fadePx.toFixed(1)}px, #000 100%)`;
        el.style.webkitMaskImage = mask;
        el.style.maskImage = mask;
    } else {
        el.style.webkitMaskImage = 'none';
        el.style.maskImage = 'none';
    }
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

        let anyMoving = false;
        let expiredAny = false;

        for (const [id, state] of springs.entries()) {
            if (state.at > 0 && now < state.at) {
                anyMoving = true;
                writeRowStyle(id, state);
                continue;
            }
            if (state.at > 0 && now >= state.at) {
                state.goal = state.nextGoal;
                state.targetOpacity = state.nextOpacity;
                state.targetBlur = state.nextBlur;
                state.at = 0;
            }

            stepCriticallyDampedSpring(state, dt, OMEGA);

            // Smooth exponential ease for opacity and unblur synced to the Bloom rise
            const alphaRate = 1 - Math.exp(-dt * 9.5);
            state.opacity += (state.targetOpacity - state.opacity) * alphaRate;
            state.blur += (state.targetBlur - state.blur) * alphaRate;

            if (Math.abs(state.opacity - state.targetOpacity) < 0.005) state.opacity = state.targetOpacity;
            if (Math.abs(state.blur - state.targetBlur) < 0.05) state.blur = state.targetBlur;

            writeRowStyle(id, state);

            const settled = isSpringSettled(state)
                && state.opacity === state.targetOpacity
                && state.blur === state.targetBlur;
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

        applyViewportMetrics(activeSlice.value);

        if (anyMoving) {
            rafId = requestAnimationFrame(tick);
        } else {
            rafId = null;
        }
    };
    rafId = requestAnimationFrame(tick);
}

async function syncLayout({ instant = false, prevSlice = [] } = {}) {
    if (props.compact) return;
    const token = ++layoutToken;
    await nextTick();
    if (token !== layoutToken) return;
    const slice = activeSlice.value;
    if (!slice.length) {
        stopLoop();
        springs.clear();
        exitingIds.value = new Map();
        prevVisibleSlice = [];
        const el = viewportRef.value;
        if (isIntroWaiting.value && el) {
            el.style.height = '';
            el.style.webkitMaskImage = 'none';
            el.style.maskImage = 'none';
        } else {
            applyViewportMetrics([]);
        }
        return;
    }

    const heights = measureHeights(slice);
    const targets = computeBottomStackTargets(heights, ROW_GAP_PX);
    const now = performance.now();
    const activeIds = new Set(slice.map(l => l.id));

    if (instant) {
        stopLoop();
        exitingIds.value = new Map();
        springs.clear();
        slice.forEach((line, i) => {
            const y = targets[i];
            const state = {
                height: heights[i],
                p: y, v: 0, goal: y, nextGoal: y, at: 0,
                opacity: 1, targetOpacity: 1, nextOpacity: 1,
                blur: 0, targetBlur: 0, nextBlur: 0
            };
            springs.set(line.id, state);
            writeRowStyle(line.id, state);
        });
        prevVisibleSlice = [...slice];
        applyViewportMetrics(slice);
        return;
    }

    const bounds = classifyStackTransitionBounds(slice, prevSlice);

    // Track lines that just scrolled off the history window, cancelling stale exits for re-entering rows
    const nextExiting = new Map(exitingIds.value);
    let exitingChanged = false;
    for (const id of activeIds) {
        if (nextExiting.delete(id)) exitingChanged = true;
    }

    const firstSurvivingOldIdx = prevSlice.findIndex(line => activeIds.has(line.id));
    const topEvicted = [];
    const bottomEvicted = [];
    prevSlice.forEach((oldLine, oldIdx) => {
        if (activeIds.has(oldLine.id)) return;
        if (firstSurvivingOldIdx !== -1 && oldIdx > firstSurvivingOldIdx) {
            bottomEvicted.push(oldLine);
        } else {
            topEvicted.push(oldLine);
        }
    });

    const topTarget = targets[0] ?? 0;
    let topExitStep = 0;
    // Iterate newest-evicted first so older lines exit further upward without crossing over
    for (let k = topEvicted.length - 1; k >= 0; k--) {
        const oldLine = topEvicted[k];
        const prevState = springs.get(oldLine.id);
        if (prevState) {
            topExitStep += 22;
            prevState.nextGoal = topTarget - topExitStep;
            prevState.nextOpacity = 0;
            prevState.nextBlur = 3;
            prevState.at = now + computeCascadeDelay(slice.length);
            nextExiting.set(oldLine.id, { line: oldLine, expiresAt: now + EXIT_DURATION_MS });
            exitingChanged = true;
        }
    }
    let bottomExitStep = 0;
    for (const oldLine of bottomEvicted) {
        const prevState = springs.get(oldLine.id);
        if (prevState) {
            bottomExitStep += 22;
            prevState.nextGoal = bottomExitStep;
            prevState.nextOpacity = 0;
            prevState.nextBlur = 3;
            prevState.at = now + BLOOM_CONFIG.enterLeadMs;
            nextExiting.set(oldLine.id, { line: oldLine, expiresAt: now + EXIT_DURATION_MS });
            exitingChanged = true;
        }
    }
    if (exitingChanged) {
        exitingIds.value = nextExiting;
    }

    const lastIdx = slice.length - 1;
    let enterGroupStep = -1;
    let prevBottomEnterTime = null;
    slice.forEach((line, i) => {
        const y = targets[i];
        const rankFromBottom = lastIdx - i;
        const existing = springs.get(line.id);

        if (existing) {
            // Existing history line: lift upward in staggered Bloom cascade starting from previous bottom row
            existing.height = heights[i];
            const cascadeRank = bounds.lastPrevPos >= 0
                ? Math.max(0, bounds.lastPrevPos - i)
                : Math.max(0, rankFromBottom - 1);
            const delay = computeCascadeDelay(cascadeRank);
            if (delay === 0) {
                existing.goal = y;
                existing.nextGoal = y;
                existing.targetOpacity = 1;
                existing.nextOpacity = 1;
                existing.targetBlur = 0;
                existing.nextBlur = 0;
                existing.at = 0;
            } else {
                existing.nextGoal = y;
                existing.nextOpacity = 1;
                existing.nextBlur = 0;
                existing.at = now + delay;
            }
            writeRowStyle(line.id, existing);
        } else if (resolveNewStackRowEdge(i, bounds) === 'bottom') {
            // Newly appearing bottom line(s) (including same-timestamp bilingual pairs):
            // glide upward together from below while unblurring & fading in
            if (prevBottomEnterTime === null || line.time !== prevBottomEnterTime) {
                enterGroupStep++;
                prevBottomEnterTime = line.time;
            }
            const startY = y + BLOOM_CONFIG.enterOffsetPx;
            const state = {
                height: heights[i],
                p: startY,
                v: 0,
                goal: startY,
                nextGoal: y,
                at: now + BLOOM_CONFIG.enterLeadMs + enterGroupStep * 16,
                opacity: 0,
                targetOpacity: 0,
                nextOpacity: 1,
                blur: BLOOM_CONFIG.enterBlurPx,
                targetBlur: BLOOM_CONFIG.enterBlurPx,
                nextBlur: 0
            };
            springs.set(line.id, state);
            writeRowStyle(line.id, state);
        } else {
            // Newly mounted historical row at top (genuine backward seek)
            const state = {
                height: heights[i],
                p: y - 10,
                v: 0,
                goal: y,
                nextGoal: y,
                at: 0,
                opacity: 0,
                targetOpacity: 1,
                nextOpacity: 1,
                blur: 3,
                targetBlur: 0,
                nextBlur: 0
            };
            springs.set(line.id, state);
            writeRowStyle(line.id, state);
        }
    });

    prevVisibleSlice = [...slice];
    applyViewportMetrics(slice);
    startLoop();
}

watch(
    () => [props.activeIndex, props.lines, props.trackKey, props.compact],
    ([nextIdx, nextLines, nextTrack], _prev, onCleanup) => {
        let cancelled = false;
        onCleanup(() => { cancelled = true; });
        const prevSlice = prevVisibleSlice;
        const trackChanged = nextTrack !== lastTrackKey || nextLines !== lastLines;
        const isIntroEnter = !trackChanged && lastActiveIndex < 0 && nextIdx >= 0 && nextIdx <= 2;
        const mode = isIntroEnter ? 'bloom' : resolveLyricTransition(lastActiveIndex, nextIdx, { trackChanged });
        lastActiveIndex = nextIdx;
        lastTrackKey = nextTrack;
        lastLines = nextLines;
        if (!cancelled) {
            syncLayout({ instant: mode === 'instant', prevSlice });
        }
    }
);

watch(viewportRef, (el) => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (el && typeof ResizeObserver === 'function') {
        lastViewportWidth = Math.round(el.clientWidth);
        resizeObserver = new ResizeObserver((entries) => {
            const nextWidth = Math.round(entries[0]?.contentRect?.width ?? el.clientWidth);
            if (nextWidth === lastViewportWidth) return;
            lastViewportWidth = nextWidth;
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
.lyric-stage-row {
  will-change: transform, opacity, filter;
  transition: color 360ms cubic-bezier(0.4, 0.1, 0, 1);
}

.lyric-bloom-compact-enter-active,
.lyric-bloom-compact-leave-active {
  transition:
    transform 300ms cubic-bezier(0.4, 0.1, 0, 1),
    opacity 280ms cubic-bezier(0.4, 0.1, 0, 1),
    filter 300ms cubic-bezier(0.4, 0.1, 0, 1);
}

.lyric-bloom-compact-enter-from {
  opacity: 0;
  transform: translate3d(0, 10px, 0);
  filter: blur(5px);
}

.lyric-bloom-compact-leave-to {
  opacity: 0;
  transform: translate3d(0, -10px, 0);
  filter: blur(4px);
}
</style>
