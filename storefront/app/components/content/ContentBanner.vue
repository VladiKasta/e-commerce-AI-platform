<script setup lang="ts">
import type { Banner } from '#shared/types/content'
defineProps<{ banner: Banner }>()
</script>

<template>
  <article class="overflow-hidden rounded-card border border-line bg-surface">
    <picture>
      <source v-if="banner.mobileImage" media="(max-width: 639px)" :srcset="banner.mobileImage.url" :width="banner.mobileImage.width" :height="banner.mobileImage.height" >
      <img :src="banner.image.url" :alt="banner.image.alt" :width="banner.image.width" :height="banner.image.height" loading="lazy" class="h-auto w-full object-contain" >
    </picture>
    <div v-if="banner.title || banner.text || banner.linkUrl" class="space-y-3 p-5">
      <h2 v-if="banner.title" class="text-xl font-semibold">{{ banner.title }}</h2>
      <p v-if="banner.text" class="text-muted">{{ banner.text }}</p>
      <NuxtLink v-if="banner.linkUrl" :to="banner.linkUrl" class="store-text-link inline-flex min-h-11 items-center font-medium">{{ banner.linkLabel || banner.title || 'Подробнее' }}</NuxtLink>
    </div>
  </article>
</template>
