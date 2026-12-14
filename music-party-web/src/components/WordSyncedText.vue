<template>
    <span class="word-sync-line">
        <span
            v-for="(word, idx) in words"
            :key="idx"
            :ref="el => setWordEl(idx, el)"
            class="word-sync-token"
            data-word-state="unlit"
        >{{ word.text }}</span>
    </span>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { isWordLit } from '../utils/parser.js';

const props = defineProps({
    words: {
        type: Array,
        default: () => []
    },
    active: {
        type: Boolean,
        default: false
    },
    isPaused: {
        type: Boolean,
        default: false
    },
    getProgress: {
        type: Function,
        default: null
    },
    progressMs: {
        type: Number,
        default: 0
    }
});

const wordEls = [];
let rafId = null;

function setWordEl(idx, el) {
    if (el) {
        wordEls[idx] = el;
    } else {
        wordEls[idx] = undefined;
    }
}

function getCurrentTimeMs() {
    if (typeof props.getProgress === 'function') {
        const value = Number(props.getProgress());
        if (Number.isFinite(value)) return value;
    }
    return Number(props.progressMs) || 0;
}

function syncWordStates() {
    const list = Array.isArray(props.words) ? props.words : [];
    const currentTimeMs = props.active ? getCurrentTimeMs() : -1;

    for (let i = 0; i < list.length; i += 1) {
        const el = wordEls[i];
        if (!el) continue;

        const nextState = props.active && isWordLit(list[i], currentTimeMs) ? 'lit' : 'unlit';
        if (el.dataset.wordState !== nextState) {
            el.dataset.wordState = nextState;
        }
    }
}

function stopLoop() {
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
}

function tick() {
    rafId = null;
    syncWordStates();
    if (props.active && !props.isPaused && typeof props.getProgress === 'function') {
        rafId = requestAnimationFrame(tick);
    }
}

function restartLoop() {
    stopLoop();
    syncWordStates();
    if (props.active && !props.isPaused && typeof props.getProgress === 'function') {
        rafId = requestAnimationFrame(tick);
    }
}

watch(
    () => [props.active, props.isPaused, props.words],
    async () => {
        wordEls.length = Array.isArray(props.words) ? props.words.length : 0;
        await nextTick();
        restartLoop();
    },
    { flush: 'post' }
);

watch(
    () => props.progressMs,
    () => {
        if (!rafId) {
            syncWordStates();
        }
    }
);

onMounted(() => {
    restartLoop();
});

onBeforeUnmount(() => {
    stopLoop();
});
</script>

<style scoped>
.word-sync-line {
    display: inline;
}

.word-sync-token {
    display: inline;
    white-space: pre-wrap;
    color: rgb(var(--medical-400));
    transition: color 220ms var(--mp-settle), text-shadow 220ms var(--mp-settle);
}

.word-sync-token[data-word-state="lit"] {
    color: rgb(var(--medical-900));
}
</style>
