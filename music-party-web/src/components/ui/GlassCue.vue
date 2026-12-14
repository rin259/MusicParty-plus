<template>
  <i ref="anchor" class="mp-cue" aria-hidden="true">
    <Transition name="cue">
      <GlassLayer v-if="held || pulse || active" cue />
    </Transition>
  </i>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import GlassLayer from './GlassLayer.vue';
import { contact, driveLens } from '../../logic/lensMotion.js';

const props = defineProps({ active: Boolean, press: Boolean, selected: Boolean, both: Boolean });
const anchor = ref(null);
const held = ref(false);
const pulse = ref(false);
let timer;
function flash() {
  clearTimeout(timer);
  pulse.value = true;
  timer = setTimeout(() => { pulse.value = false; }, 210);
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
    if (!e.isPrimary || e.button !== 0 || button.disabled) return;
    held.value = true;
    contact(button, e, 1, anchor.value);
    flash();
  });
  for (const event of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) {
    on(event, () => { held.value = false; driveLens(anchor.value); });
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
}
.mp-cue:empty { display:none; }
.cue-enter-active { transition:transform 165ms var(--mp-touch), opacity 120ms var(--mp-settle); }
.cue-enter-from { transform:scale(.93); opacity:0; }
.cue-leave-active { transition:opacity 140ms var(--mp-blend), transform 140ms var(--mp-exit); }
.cue-leave-to { opacity:0; transform:scale(.97); }
.mp-cue.source-cue {
  inset:auto auto 0 0;
  width:24px;
  height:5px;
  z-index:1;
}
.source-cue .cue-enter-active { transform-origin:left; }
.source-cue .cue-enter-from { transform:scaleX(.15); }
.visibility-cue .cue-enter-from { transform:translateX(var(--from, 10px)); }
</style>
