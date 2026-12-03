<script setup lang="ts">
import type { ContentCrumb } from '~/utils/cms'
defineProps<{ items: ContentCrumb[] }>()
</script>
<template>
  <nav aria-label="Хлебные крошки"><ol class="flex flex-wrap gap-2 text-sm text-neutral-600">
    <li v-for="(item, index) in items" :key="index" class="flex gap-2"><span v-if="index" aria-hidden="true">/</span><NuxtLink v-if="item.to" :to="item.to" class="underline">{{ item.label }}</NuxtLink><span v-else aria-current="page">{{ item.label }}</span></li>
  </ol></nav>
</template>
