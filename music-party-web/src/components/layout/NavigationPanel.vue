<template>
  <dialog ref="panel" :id="id" aria-label="菜单" class="navigation-panel mp-scroll" @click.self="dismissBackdrop" @cancel.prevent="close" @keydown.esc.stop>
    <div class="navigation-content bg-surface-1 text-medical-900">
      <header class="flex min-h-14 items-center justify-between gap-3 border-b border-medical-200 px-3">
        <slot name="heading"><h2 class="text-sm font-bold">更多</h2></slot>
        <button type="button" autofocus class="grid h-11 w-11 shrink-0 place-items-center text-medical-600 hover:bg-medical-100" aria-label="关闭菜单" @click="close()">
          <X class="h-4 w-4" aria-hidden="true" />
        </button>
      </header>
      <div class="px-3 pb-2"><slot :choose="choose" /></div>
    </div>
  </dialog>
</template>

<script setup>
import { ref } from 'vue';
import { X } from 'lucide-vue-next';

defineProps({ id: { type: String, required: true } });
const emit = defineEmits(['change']);
const panel = ref(null);

function open(event) {
  const dialog = panel.value;
  if (dialog.open) return;
  const trigger = event.currentTarget;
  const bounds = trigger.getBoundingClientRect();
  dialog.style.setProperty('--menu-top', `${Math.max(8, Math.min(bounds.bottom + 6, window.innerHeight - 280))}px`);
  dialog.style.setProperty('--menu-right', `${Math.max(12, window.innerWidth - bounds.right)}px`);
  trigger.focus({ preventScroll: true });
  dialog.showModal();
  emit('change', true);
}

function close() {
  if (!panel.value?.open) return false;
  panel.value.close();
  emit('change', false);
  return true;
}

function choose(action) {
  close();
  action();
}

function dismissBackdrop(event) {
  const box = panel.value.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
}

defineExpose({ open, close });
</script>

<style scoped>
.navigation-panel {
  position: fixed;
  inset: var(--inset-top) var(--inset-right) var(--inset-bottom) auto;
  margin: 0;
  width: min(19rem, calc(100% - var(--inset-left) - var(--inset-right) - .75rem));
  max-width: none;
  height: calc(100% - var(--inset-top) - var(--inset-bottom));
  max-height: none;
  padding: 0;
  background: rgb(var(--surface-1));
  border: 1px solid rgb(var(--medical-200));
  box-shadow: 0 12px 32px rgb(var(--scrim) / .22);
  overscroll-behavior: contain;
}
.navigation-panel[open] { animation: navigation-in 220ms var(--mp-settle); }
.navigation-panel::backdrop { background: rgb(var(--scrim) / .44); }
.navigation-panel[open] > .navigation-content { animation: none; }
.navigation-content :deep(.navigation-group) { padding: .55rem 0 .2rem; border-bottom: 1px solid rgb(var(--medical-200)); }
.navigation-content :deep(.navigation-group:last-child) { border-bottom: 0; }
.navigation-content :deep(.navigation-label) { padding: .25rem .5rem; font-size: .75rem; color: rgb(var(--medical-600)); }
.navigation-content :deep(.navigation-row) { display: flex; align-items: center; gap: .65rem; width: 100%; min-height: 2.75rem; padding: 0 .5rem; text-align: left; font-size: .875rem; }
.navigation-content :deep(.navigation-row:hover), .navigation-content :deep(.navigation-row:focus-visible) { background: rgb(var(--medical-100)); color: rgb(var(--accent-text)); }
@keyframes navigation-in { from { opacity: .4; transform: translateX(24px); } }
@keyframes navigation-backdrop-in {
  from {
    opacity: 0;
    -webkit-backdrop-filter: blur(0px);
    backdrop-filter: blur(0px);
  }
}
@media (max-width: 1279px) and (orientation: portrait) {
  .navigation-panel::backdrop {
    background: rgb(var(--scrim) / .38);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
  }
  .navigation-panel[open]::backdrop {
    animation: navigation-backdrop-in 220ms var(--mp-settle);
  }
  @supports (transition-behavior: allow-discrete) and (overlay: auto) {
    .navigation-panel::backdrop {
      transition: opacity 180ms var(--mp-blend),
        backdrop-filter 180ms var(--mp-blend),
        -webkit-backdrop-filter 180ms var(--mp-blend),
        display 180ms allow-discrete,
        overlay 180ms allow-discrete;
    }
    .navigation-panel:not([open])::backdrop {
      opacity: 0;
      -webkit-backdrop-filter: blur(0px);
      backdrop-filter: blur(0px);
    }
  }
}
@media (min-width: 1280px) {
  .navigation-panel {
    inset: var(--menu-top) max(var(--menu-right), var(--inset-right)) auto auto;
    height: auto;
    max-height: calc(100dvh - var(--menu-top) - var(--inset-bottom) - .5rem);
  }
  .navigation-panel::backdrop { background: rgb(var(--scrim) / .18); }
  @keyframes navigation-in { from { opacity: .4; transform: translateY(-6px); } }
}
</style>
