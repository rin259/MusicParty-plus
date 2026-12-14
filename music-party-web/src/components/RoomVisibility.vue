<template>
  <fieldset class="grid min-w-0 grid-cols-2 gap-1 rounded-lg bg-medical-100 p-1">
    <legend class="sr-only">房间可见性</legend>
    <label v-for="option in choices" :key="option.value" class="relative cursor-pointer">
      <input v-model="visibility" type="radio" :name="groupName" :value="option.value" class="peer sr-only" />
      <span class="relative isolate flex min-h-11 items-center justify-center gap-1 rounded-md text-xs font-medium text-medical-600 transition-colors hover:text-medical-900 peer-checked:bg-surface-1 peer-checked:text-medical-900 peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-accent-text">
        <GlassCue class="visibility-cue" :style="{ '--from': option.value === 'public' ? '10px' : '-10px' }" :selected="visibility === option.value" />
        <Check v-if="visibility === option.value" aria-hidden="true" class="visibility-check h-4 w-4 text-accent-text" />
        {{ option.label }}
      </span>
    </label>
  </fieldset>
</template>

<script setup>
import { useId } from 'vue';
import GlassCue from './ui/GlassCue.vue';
import { Check } from 'lucide-vue-next';

const visibility = defineModel({ type: String, required: true });
const groupName = useId();
const choices = [
  { value: 'public', label: '列表可见' },
  { value: 'unlisted', label: '不在列表显示' }
];
</script>

<style scoped>
.visibility-check { animation:check-in 180ms var(--mp-settle); }
@keyframes check-in { from { transform:translateX(-3px) scale(.9); } }
</style>
