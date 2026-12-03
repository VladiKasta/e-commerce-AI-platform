<script setup lang="ts">
import type { NewsCategory } from '#shared/types/content'
defineProps<{ category: NewsCategory }>()
</script>
<template><NuxtLink :to="{ path: '/news', query: { category: category.slug } }" class="text-sm underline">{{ category.title }}</NuxtLink></template>
