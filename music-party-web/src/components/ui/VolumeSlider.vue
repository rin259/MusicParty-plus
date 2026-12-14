<template>
  <div class="relative h-11">
    <input v-model.number="volume" type="range" min="0" max="1" step="0.01"
        class="mp-range block w-full" aria-label="音量"
        @pointerdown="start" @pointermove="stretch" @lostpointercapture="stop" @pointerup="stop" @pointercancel="stop" @blur="stop"
        @keydown="onKey" @keyup="stop" />
    <DragLens ref="lens" volume :active="dragging" :position="`calc(${volume * 100}% + ${3 - 6 * volume}px)`" />
  </div>
</template>

<script setup>
import { ref } from 'vue';
import DragLens from './DragLens.vue';

const volume = defineModel({ type: Number, required: true });
const dragging = ref(false);
const lens = ref(null);
let pointerId;
function start(event) {
  if (!event.isPrimary || event.button !== 0) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  pointerId = event.pointerId;
  dragging.value = true;
  lens.value.sample(event);
}
function stretch(event) {
  if (event.pointerId === pointerId) lens.value.sample(event);
}
function onKey(event) {
  if (/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)) dragging.value = true;
}
function stop(event) {
  if (event.pointerId != null && event.pointerId !== pointerId) return;
  pointerId = undefined;
  dragging.value = false;
}
</script>
