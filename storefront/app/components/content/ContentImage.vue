<script setup lang="ts">
import type { ContentMedia } from '#shared/types/content'
withDefaults(defineProps<{ image: ContentMedia; eager?: boolean }>(), { eager: false })
</script>
<template>
  <img :src="image.url" :alt="image.alt" :width="image.width" :height="image.height" :loading="eager ? 'eager' : 'lazy'" class="h-auto max-w-full rounded-lg">
</template>
