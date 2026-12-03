<script setup lang="ts">
import type { LocationQuery } from 'vue-router'
const props = defineProps<{ path: string; page: number; pages: number; query: LocationQuery }>()
const target = (page: number) => ({ path: props.path, query: { ...props.query, page: page === 1 ? undefined : String(page) } })
</script>
<template>
  <nav v-if="pages > 1" aria-label="Страницы новостей" class="flex items-center justify-between gap-4">
    <NuxtLink v-if="page > 1" :to="target(page - 1)" rel="prev" class="underline">Назад</NuxtLink><span v-else />
    <span aria-current="page">Страница {{ page }} из {{ pages }}</span>
    <NuxtLink v-if="page < pages" :to="target(page + 1)" rel="next" class="underline">Далее</NuxtLink><span v-else />
  </nav>
</template>
