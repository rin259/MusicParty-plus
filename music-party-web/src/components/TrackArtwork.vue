<template>
  <div class="track-art absolute inset-0 overflow-hidden bg-medical-100" aria-hidden="true">
    <Transition name="artwork">
      <div :key="shown" class="absolute inset-0">
        <img v-if="shown" :src="shown" alt="" class="h-full w-full object-cover" :class="{ 'animate-[pulse_4s_ease-in-out_infinite] opacity-80': pulse }" @error="onError" />
        <div v-else class="flex h-full items-center justify-center text-medical-500"><ImageOff class="h-1/3 w-1/3" :stroke-width="1.5" /></div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ImageOff } from 'lucide-vue-next';

const props = defineProps({ src: { type: String, required: true }, pulse: Boolean });
const shown = ref(props.src);
// Ignore late loads from skipped tracks. Never hold up audio or lyric updates.
watch(() => props.src, (src, _, onCleanup) => {
  const image = new Image();
  const timeout = setTimeout(() => { shown.value = ''; }, 1800);
  image.onload = () => { clearTimeout(timeout); shown.value = src; };
  image.onerror = () => { clearTimeout(timeout); shown.value = ''; };
  onCleanup(() => {
    clearTimeout(timeout);
    image.onload = image.onerror = null;
  });
  image.src = src;
});
function onError(event) {
  if (event.target.getAttribute('src') === shown.value) shown.value = '';
}
</script>

<style scoped>
/* Keep the button, its HUD and the canvas anchored while the two plates cross. */
.artwork-enter-active {
  z-index: 1;
  animation: artwork-in 620ms cubic-bezier(.55,0,.16,1);
}
.artwork-enter-active::after {
  content: '';
  position: absolute;
  inset: -50%;
  background: linear-gradient(135deg, transparent 40%, rgb(var(--accent) / .78) 48%, white 49.4% 50%, transparent 50.3%);
  animation: artwork-scan 620ms cubic-bezier(.55,0,.16,1);
}
.artwork-leave-active { animation: artwork-out 620ms ease-out; }
@keyframes artwork-in {
  from { clip-path: polygon(0 0,0 0,0 0); }
  to { clip-path: polygon(0 0,200% 0,0 200%); }
}
@keyframes artwork-scan {
  from { transform: translate(-25%,-25%); }
  to { transform: translate(25%,25%); }
}
@keyframes artwork-out { to { transform: translate(12%,12%) scale(1.26); opacity: .28; } }
</style>
