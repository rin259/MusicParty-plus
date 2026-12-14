<template>
  <Transition name="lens">
    <span v-if="active" aria-hidden="true" class="drag-lens" :class="volume ? 'volume-lens' : 'mp-seek-lens'"
          :style="{ left: position }">
      <i ref="optic" class="optic"><GlassLayer seek :volume="volume" /></i>
    </span>
  </Transition>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import GlassLayer from './GlassLayer.vue';

const props = defineProps({ active: Boolean, volume: Boolean, position: String });
const optic = ref(null);
let lastX, lastTime, settle;

// Stretch the rendered texture around the exact input position. The WebGL
// surface keeps its original size even when the pointer changes direction.
function sample({ clientX, timeStamp }) {
  if (optic.value && lastTime != null) {
    const velocity = (clientX - lastX) / Math.max(8, timeStamp - lastTime);
    const stretch = Math.min(.14, Math.abs(velocity) * .09);
    optic.value.style.transform = `scale(${1 + stretch}, ${1 - stretch * .5})`;
    clearTimeout(settle);
    settle = setTimeout(reset, 70);
  }
  lastX = clientX;
  lastTime = timeStamp;
}
function reset() {
  clearTimeout(settle);
  lastTime = null;
  optic.value?.style.removeProperty('transform');
}
watch(() => props.active, reset);
onBeforeUnmount(reset);
defineExpose({ sample });
</script>

<style scoped>
.drag-lens {
  position:absolute;
  top:50%;
  translate:-50% -50%;
  pointer-events:none;
  z-index:21;
}
.volume-lens { width:20px; height:18px; }
.mp-seek-lens { width:26px; height:22px; border-radius:50%; }
.optic {
  position:absolute;
  inset:0;
  isolation:isolate;
  border-radius:inherit;
  transition:transform 165ms var(--mp-settle);
}
.optic[style*="transform"] { transition:transform 55ms var(--mp-touch); }
.mp-seek-lens .optic:not([data-lens-ready]) { background:rgb(var(--surface-1)); }
.mp-seek-lens::after {
  content:'';
  position:absolute;
  inset:3px calc(50% - 1px);
  background:rgb(var(--accent-text));
}
.lens-enter-active { transition:transform 160ms var(--mp-settle); }
.lens-leave-active { transition:transform 135ms var(--mp-exit), opacity 125ms var(--mp-blend); }
.lens-enter-from { transform:scale(.32,.65); }
.lens-leave-to { transform:scale(.48,.58); opacity:0; }
</style>
