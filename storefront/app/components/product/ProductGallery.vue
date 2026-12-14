<script setup lang="ts">
const props = defineProps<{ title: string; images: { url: string }[]; thumbnail?: string | null }>()
const selected = ref(0)
const urls = computed(() => props.images.length ? props.images.map(image => image.url) : props.thumbnail ? [props.thumbnail] : [])
watch(urls, () => { selected.value = 0 })
</script>
<template>
  <div class="min-w-0 space-y-4">
    <div class="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
      <img v-if="urls[selected]" :src="urls[selected]" :alt="title" class="aspect-square w-full object-contain">
      <div v-else class="flex aspect-square items-center justify-center bg-subtle text-muted">Нет изображения</div>
    </div>
    <div v-if="urls.length > 1" class="grid grid-cols-4 gap-3" aria-label="Изображения товара">
      <button v-for="(url, index) in urls" :key="index" type="button" class="overflow-hidden rounded-lg border bg-white p-1" :class="index === selected ? 'border-ink' : 'border-line'" :aria-label="`Изображение ${index + 1}`" :aria-pressed="index === selected" @click="selected = index"><img :src="url" alt="" class="aspect-square w-full object-contain" loading="lazy"></button>
    </div>
  </div>
</template>
