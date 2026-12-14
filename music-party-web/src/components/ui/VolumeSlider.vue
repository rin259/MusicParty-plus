<template>
  <div class="relative h-11">
    <input v-model.number="volume" type="range" min="0" max="1" step="0.01"
        class="mp-range block w-full" aria-label="音量"
        @pointerdown="start" @pointermove="stretch" @lostpointercapture="stop" @pointerup="stop" @pointercancel="stop" @blur="stop"
        @keydown="onKey" @keyup="stop" />
    <i v-if="dragging" ref="lens" aria-hidden="true" class="volume-lens" :style="{ left: `calc(${volume * 100}% + ${3 - 6 * volume}px)` }">
      <GlassLayer seek volume />
    </i>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import GlassLayer from './GlassLayer.vue';

const volume = defineModel({ type: Number, required: true });
const dragging = ref(false);
const lens = ref(null);
let lastMove;
let motion;
function start(event) {
  if (!event.isPrimary || event.button !== 0) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  lastMove = event;
  dragging.value = true;
}
function stretch(event) {
  if (!lens.value || event.pointerId !== lastMove?.pointerId) return;
  const speed = Math.abs(event.clientX - lastMove.clientX) / Math.max(8, event.timeStamp - lastMove.timeStamp);
  lastMove = event;
  if (speed < .15 || motion?.playState === 'running') return;
  motion = lens.value.animate?.([{ transform: 'scaleX(1)' }, { transform: `scaleX(${1 + Math.min(.12, speed * .08)})` }, { transform: 'scaleX(1)' }], 170);
}
function onKey(event) {
  if (/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)) dragging.value = true;
}
function stop() {
  lastMove = null;
  motion?.cancel();
  dragging.value = false;
}
</script>

<style scoped>
.volume-lens {
  position:absolute;
  top:50%;
  translate:-50% -50%;
  width:20px;
  height:18px;
  pointer-events:none;
  isolation:isolate;
  animation:open-lens 160ms var(--mp-settle);
}
@keyframes open-lens { from { scale:.3 .8; } }
</style>
