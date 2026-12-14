<template>
  <canvas ref="canvas" width="0" height="0" class="mp-lens" :class="{ 'mp-card-lens': card }" aria-hidden="true"></canvas>
</template>

<script>
// Short feedback must never synchronously compile shaders on the first click.
let ready = false;
</script>

<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue';

const canvas = ref(null);
const props = defineProps({ seek: Boolean, card: Boolean, cue: Boolean, volume: Boolean, floating: Boolean });
let disposed = false;
let release;
let observer;
let idle;

onMounted(() => {
  const host = canvas.value.parentElement;
  if ((props.cue || props.volume) && !ready) return;
  if (!window.IntersectionObserver || !window.ResizeObserver || !CSS.supports('selector(:has(*))')) return;
  const load = async () => {
    if (disposed) return;
    try {
      const { mountLens } = await import('../../logic/glassLens.js');
      if (!disposed) release = mountLens(host, canvas.value, props, () => { ready = true; });
    } catch {
      // The native button stays fully usable if the optional chunk or WebGL fails.
    }
  };
  if (props.seek || props.cue) return load();
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    if (window.requestIdleCallback) idle = window.requestIdleCallback(load, { timeout: 1200 });
    else load();
  });
  observer.observe(host);
});

onBeforeUnmount(() => {
  disposed = true;
  observer?.disconnect();
  if (idle != null) window.cancelIdleCallback(idle);
  release?.();
});
</script>

<style scoped>
.mp-lens {
  position: absolute;
  pointer-events: none;
  z-index: -1;
  width: 0;
  height: 0;
  border-radius: inherit;
}
</style>
