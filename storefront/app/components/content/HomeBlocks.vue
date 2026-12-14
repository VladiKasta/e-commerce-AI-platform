<script setup lang="ts">
import type { HomeBlock } from '#shared/types/content'
// bodyHtml is an optional presentation field from the existing Nitro endpoint.
// The domain SDK stays HomeContent; old responses safely fall back to plain text.
defineProps<{ blocks: Array<HomeBlock & { bodyHtml?: string }> }>()
</script>

<template>
  <div v-if="blocks.length" class="space-y-8">
    <section v-for="(block, index) in blocks" :key="index" class="min-w-0">
      <template v-if="block.type === 'text'">
        <h2 v-if="block.heading" class="mb-3 text-2xl font-semibold">{{ block.heading }}</h2>
        <ContentMarkdown v-if="typeof block.bodyHtml === 'string'" :html="block.bodyHtml" />
        <p v-else class="whitespace-pre-line leading-relaxed text-muted">{{ block.text }}</p>
      </template>
      <figure v-else-if="block.type === 'image'" class="space-y-2">
        <NuxtLink v-if="block.url" :to="block.url" class="block rounded-card"><ContentImage :image="block.image" /></NuxtLink>
        <ContentImage v-else :image="block.image" />
        <figcaption v-if="block.caption" class="text-sm text-muted">{{ block.caption }}</figcaption>
      </figure>
      <div v-else-if="block.type === 'link'" class="rounded-card border border-line bg-surface p-5">
        <NuxtLink :to="block.url" class="store-text-link text-lg font-semibold">{{ block.label }}</NuxtLink>
        <p v-if="block.note" class="mt-2 text-sm text-muted">{{ block.note }}</p>
      </div>
    </section>
  </div>
</template>
