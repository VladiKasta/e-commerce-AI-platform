<script setup lang="ts">
defineProps<{ title: string; excerpt?: string }>()
</script>
<template>
  <header class="space-y-3">
    <h1 class="text-3xl font-semibold tracking-tight">{{ title }}</h1>
    <p v-if="excerpt" class="text-lg text-neutral-600">{{ excerpt }}</p>
  </header>
</template>
