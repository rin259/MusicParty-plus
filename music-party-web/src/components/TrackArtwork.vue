<template>
  <div class="track-art absolute inset-0 overflow-hidden bg-medical-100" aria-hidden="true">
    <div ref="plates" class="absolute inset-0"></div>
    <div v-if="failed" class="artwork-error absolute inset-0 flex items-center justify-center bg-medical-100 text-medical-500">
      <ImageOff class="h-1/3 w-1/3" :stroke-width="1.5" />
    </div>
    <SignalRail v-if="pending" active variant="sweep" class="artwork-wait" />
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ImageOff } from 'lucide-vue-next';
import SignalRail from './SignalRail.vue';

const props = defineProps({ src: String });
const plates = ref(null);
const pending = ref(false);
const failed = ref(false);

// Display the decoded node itself. Keep the previous plate opaque until covered.
watch([plates, () => props.src], ([root, src], _, onCleanup) => {
  if (!root) return;
  failed.value = false;
  pending.value = !!src;
  if (!src) { root.replaceChildren(); return; }
  const image = new Image();
  image.alt = '';
  image.className = 'absolute inset-0 h-full w-full object-cover';
  let stale = false;
  onCleanup(() => {
    stale = true;
    image.onload = image.onerror = null;
  });
  image.onerror = () => {
    if (stale) return;
    pending.value = false;
    failed.value = true;
    root.replaceChildren();
  };
  image.onload = async () => {
    try { await image.decode?.(); } catch {
      // Some WebViews reject decode() even for an already loaded image.
      if (!image.naturalWidth) { image.onerror?.(); return; }
    }
    if (stale) return;
    pending.value = false;
    const previous = root.lastElementChild;
    root.append(image);
    const fade = image.animate([
      { opacity: 0, transform: 'scale(1.025)' },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration: previous ? 520 : 320, easing: 'cubic-bezier(.22,.65,.28,1)' });
    fade.onfinish = () => previous?.remove();
  };
  image.src = src;
}, { flush: 'post' });
</script>

<style scoped>
.artwork-wait.signal-rail { position: absolute; inset: auto 12% 8%; animation: wait-reveal 150ms 300ms backwards; }
.artwork-error { animation: wait-reveal 200ms 180ms backwards; }
@keyframes wait-reveal { from { opacity: 0; } }
</style>
