<template>
  <!-- Avoid measuring every row on long queues. The scroll container stays mounted. -->
  <TransitionGroup v-if="items.length <= 40" name="queue-row">
    <QueueItem v-for="(item, index) in items" :key="item.queueId" :item="item" :index="index" />
  </TransitionGroup>
  <template v-else>
    <QueueItem v-for="(item, index) in items" :key="item.queueId" :item="item" :index="index" />
  </template>
</template>

<script setup>
import QueueItem from './QueueItem.vue';
defineProps({ items: { type: Array, required: true } });
</script>
