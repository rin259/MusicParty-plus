<template>
  <i ref="anchor" class="mp-cue" aria-hidden="true" :hidden="!(held || pulse || active)">
    <GlassLayer v-if="held || pulse || active" cue :floating="floating" />
  </i>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import GlassLayer from './GlassLayer.vue';

const props = defineProps({ active: Boolean, press: Boolean, selected: Boolean, both: Boolean, floating: Boolean });
const anchor = ref(null);
const held = ref(false);
const pulse = ref(false);
let timer;
function flash() {
  clearTimeout(timer);
  pulse.value = true;
  timer = setTimeout(() => { pulse.value = false; }, 280);
}
watch(() => props.selected, selected => {
  if (selected || props.both) flash();
  else {
    clearTimeout(timer);
    pulse.value = false;
  }
});

const events = new AbortController();
onMounted(() => {
  if (!props.press) return;
  const button = anchor.value.parentElement;
  const on = (name, fn) => button.addEventListener(name, fn, { signal: events.signal, passive: true });
  on('pointerdown', e => {
    if (e.button !== 0 || button.disabled) return;
    held.value = true;
    flash();
  });
  for (const event of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) {
    on(event, () => { held.value = false; });
  }
  on('click', e => { if (!e.detail) flash(); });
});
onBeforeUnmount(() => {
  events.abort();
  clearTimeout(timer);
});
</script>

<style scoped>
.mp-cue {
  position:absolute;
  inset:0;
  isolation:isolate;
  pointer-events:none;
  border-radius:inherit;
  z-index:-1;
  animation:cue-in 200ms var(--mp-settle);
}
.mp-cue[hidden] { display:none; }
.mp-cue.source-cue {
  inset:auto auto 0 0;
  width:24px;
  height:5px;
  z-index:1;
  transform-origin:left;
  animation:mark-in 230ms var(--mp-settle);
}
.mp-cue.visibility-cue { animation:select-in 240ms var(--mp-settle); }
@keyframes select-in { from { translate:var(--from, 10px) 0; } }
@keyframes mark-in { from { scale:.15 1; } }
@keyframes cue-in { from { scale:.92; } }
</style>
