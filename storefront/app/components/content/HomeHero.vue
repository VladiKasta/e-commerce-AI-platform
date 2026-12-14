<script setup lang="ts">
import type { HomeHero } from '#shared/types/content'
defineProps<{ hero?: HomeHero; fallbackTitle: string }>()
</script>

<template>
  <section class="grid items-center gap-6 rounded-card border border-line bg-surface p-6 sm:p-8" :class="hero?.image ? 'lg:grid-cols-2' : ''">
    <div class="min-w-0 space-y-4">
      <h1 class="break-words text-3xl font-bold tracking-tight sm:text-4xl">{{ hero?.title || fallbackTitle }}</h1>
      <p v-if="hero?.subtitle" class="text-base leading-relaxed text-muted">{{ hero.subtitle }}</p>
      <NuxtLink
        :to="hero?.ctaUrl || '/catalog'"
        class="inline-flex min-h-11 items-center justify-center rounded-control border border-primary bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover"
      >{{ hero?.ctaLabel || 'Открыть каталог' }}</NuxtLink>
    </div>
    <ContentImage v-if="hero?.image" :image="hero.image" eager class="w-full" />
  </section>
</template>
