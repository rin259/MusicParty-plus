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
import { dragMotion } from '../../logic/lensMotion.js';

const props = defineProps({ active: Boolean, volume: Boolean, position: String });
const optic = ref(null);
const motion = dragMotion();
function sample(event) {
  motion.sample(event, optic.value, optic.value, props.volume);
}
watch(() => props.active, active => { if (!active) motion.reset(); });
onBeforeUnmount(motion.reset);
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
  transform:var(--drag-shape, none);
  transition:transform 210ms cubic-bezier(.2,1.4,.32,1);
}
.optic[style*="--drag-shape"] { transition:transform 55ms var(--mp-touch); }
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
