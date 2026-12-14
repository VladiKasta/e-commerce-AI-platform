<script setup lang="ts">
import type { NavItem } from '#shared/types/content'
import { useRoute } from '#app'
import { useTemplateRef, watch } from 'vue'
withDefaults(defineProps<{ items: NavItem[]; label: string; stacked?: boolean }>(), { stacked: false })
const emit = defineEmits<{ navigate: [] }>()
const navigation = useTemplateRef<HTMLElement>('navigation')
const route = useRoute()
function closeDetails() {
  navigation.value?.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(item => { item.open = false })
}
function navigate() { closeDetails(); emit('navigate') }
function escape(event: KeyboardEvent) {
  const detail = event.target instanceof Element ? event.target.closest('details') : null
  if (detail instanceof HTMLDetailsElement && detail.open) {
    event.preventDefault()
    event.stopPropagation()
    detail.open = false
    detail.querySelector('summary')?.focus()
  }
}
watch(() => route.fullPath, closeDetails)
</script>

<template>
  <nav ref="navigation" :aria-label="label" @keydown.esc="escape">
    <ul class="min-w-0 gap-1" :class="stacked ? 'flex flex-col' : 'flex flex-wrap items-center'">
      <li v-for="(item, index) in items" :key="`${item.url}:${index}`" class="min-w-0">
        <details v-if="item.children?.length && !stacked" class="relative">
          <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control px-3 py-2 text-sm text-muted hover:bg-subtle hover:text-ink">
            <span class="break-words">{{ item.label }}</span>
            <span aria-hidden="true">⌄</span>
          </summary>
          <ul class="absolute left-0 z-20 mt-1 w-60 max-w-[calc(100vw-2rem)] space-y-1 rounded-card border border-line bg-surface p-2 shadow-sm">
            <li><NuxtLink :to="item.url" class="store-nav-link" @click="navigate">{{ item.label }}</NuxtLink></li>
            <li v-for="(child, childIndex) in item.children" :key="`${child.url}:${childIndex}`">
              <NuxtLink :to="child.url" class="store-nav-link" @click="navigate">{{ child.label }}</NuxtLink>
            </li>
          </ul>
        </details>
        <template v-else>
          <NuxtLink :to="item.url" class="store-nav-link" @click="navigate">{{ item.label }}</NuxtLink>
          <ul v-if="item.children?.length" class="ml-3 border-l border-line pl-3">
            <li v-for="(child, childIndex) in item.children" :key="`${child.url}:${childIndex}`">
              <NuxtLink :to="child.url" class="store-nav-link" @click="navigate">{{ child.label }}</NuxtLink>
            </li>
          </ul>
        </template>
      </li>
    </ul>
  </nav>
</template>
