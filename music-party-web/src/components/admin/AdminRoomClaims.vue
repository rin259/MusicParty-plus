<template>
  <section class="space-y-3 border border-medical-200 bg-surface-1 p-3 text-sm">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-bold">旧房间移转</h3>
      <button type="button" class="min-h-11 border border-medical-200 px-3 hover:border-accent" :disabled="busy" @click="load">查看待认领房间</button>
    </div>
    <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
    <p v-if="rooms && !rooms.length" class="text-medical-600">没有待认领的房间。</p>
    <ul v-if="rooms?.length" class="divide-y divide-medical-200">
      <li v-for="room in rooms" :key="room.id" class="flex items-center justify-between gap-2 py-2">
        <span class="min-w-0 break-words">{{ room.name }} <small class="block font-mono text-medical-600">{{ room.id }}</small></span>
        <button type="button" class="min-h-11 shrink-0 border border-medical-200 px-2 hover:border-accent" :disabled="busy" @click="issue(room)">生成认领码</button>
      </li>
    </ul>
    <div v-if="ticket" class="space-y-1 border border-accent p-3">
      <p>请私下把「{{ ticket.name }}」的认领码交给原房主。24 小时内仅可使用一次。</p>
      <code class="block select-all break-all font-mono">{{ ticket.code }}</code>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import client from '../../api/client';

const props = defineProps({ adminPassword: String });
const rooms = ref(null);
const ticket = ref(null);
const busy = ref(false);
const error = ref('');
const path = '/api/admin/legacy-rooms';
const options = () => ({ headers: { 'X-Admin-Password': props.adminPassword } });

async function run(action) {
  busy.value = true;
  error.value = '';
  try { await action(); }
  catch (failure) { error.value = failure.response?.data?.message || '暂时无法处理房间移转。'; }
  finally { busy.value = false; }
}

function load() {
  return run(async () => { rooms.value = await client.get(path, options()); });
}

function issue(room) {
  return run(async () => {
    const result = await client.post(`${path}/${encodeURIComponent(room.id)}/claim`, null, options());
    ticket.value = { ...result, name: room.name };
  });
}
</script>
