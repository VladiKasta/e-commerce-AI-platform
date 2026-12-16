<script setup lang="ts">
defineProps<{ count: number }>()
</script>

<template>
  <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-busy="true">
    <span class="sr-only">Загрузка товаров…</span>
    <div v-for="index in count" :key="index" class="overflow-hidden rounded-card border border-line bg-surface motion-safe:animate-pulse" aria-hidden="true">
      <div class="aspect-square w-full bg-subtle" />
      <div class="flex min-h-28 flex-col items-start gap-3 p-4">
        <div class="h-6 w-3/4 rounded bg-subtle" />
        <div class="mt-auto h-5 w-1/3 rounded bg-subtle" />
      </div>
    </div>
  </div>
</template>
