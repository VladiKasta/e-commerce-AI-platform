<script setup lang="ts">

defineProps<{
  product: { title: string; handle?: string | null; thumbnail?: string | null; images?: { url: string }[] | null }
  priceText: string
}>()
</script>

<template>
  <article
    class="group flex h-full min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface shadow-sm transition-shadow duration-150 hover:shadow-md"
  >
    <NuxtLink :to="`/product/${product.handle}`" class="flex h-full min-w-0 flex-col">
      <div class="aspect-square w-full shrink-0 overflow-hidden bg-subtle">
        <img
          v-if="product.images?.[0]?.url ?? product.thumbnail"
          :src="product.images?.[0]?.url ?? product.thumbnail ?? undefined"
          :alt="product.title"
          class="h-full w-full object-cover transition-transform duration-150 motion-safe:group-hover:scale-105"
          loading="lazy"
        >
        <div
          v-else
          class="flex h-full w-full items-center justify-center text-4xl text-neutral-300"
        >
          🛍️
        </div>
      </div>
      <div class="flex min-h-28 min-w-0 flex-1 flex-col items-start gap-3 p-4">
        <h2 class="w-full min-w-0 break-words text-sm font-medium leading-6 text-ink">
          {{ product.title }}
        </h2>
        <p class="mt-auto max-w-full break-words text-sm font-semibold tabular-nums text-ink">
          {{ priceText }}
        </p>
      </div>
    </NuxtLink>
  </article>
</template>
