<script setup lang="ts">
import { searchTextFromUrl, suggestionIndex } from '~/utils/search-presentation'
const route = useRoute()
const id = useId()
const input = ref<HTMLInputElement | null>(null)
const text = ref(route.path === '/search' ? searchTextFromUrl(route.query.q) : '')
const open = ref(false)
const active = ref(-1)
const suggestions = useSearchSuggestions(text, { debounceMs: 200 })
const items = computed(() => suggestions.data.value?.suggestions ?? [])
watch(() => route.fullPath, () => { text.value = route.path === '/search' ? searchTextFromUrl(route.query.q) : ''; open.value = false; active.value = -1 })
watch(text, () => { active.value = -1; open.value = Boolean(text.value.trim()) }, { flush: 'sync' })
watch(items, () => { active.value = -1 })
function close() { open.value = false; active.value = -1 }
function blur(event: FocusEvent) {
  if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) close()
}
function move(direction: 1 | -1) { open.value = true; active.value = suggestionIndex(active.value, direction, items.value.length) }
async function submit() {
  const selected = open.value && active.value >= 0 ? items.value[active.value] : undefined
  close()
  await navigateTo(selected ? `/product/${encodeURIComponent(selected.handle)}` : { path: '/search', query: text.value.trim() ? { q: text.value.trim() } : {} })
}
function clear() { text.value = ''; close(); input.value?.focus() }
</script>
<template>
  <form role="search" aria-label="Поиск товаров" class="relative min-w-0" @submit.prevent="submit" @focusout="blur">
    <label :for="`${id}-input`" class="sr-only">Поиск товаров</label>
    <div class="flex min-w-0 gap-2">
      <input :id="`${id}-input`" ref="input" v-model="text" type="search" name="q" maxlength="128" autocomplete="off" placeholder="Название, артикул или описание" role="combobox" aria-autocomplete="list" :aria-controls="`${id}-list`" :aria-expanded="open && Boolean(text.trim())" :aria-activedescendant="open && active >= 0 ? `${id}-option-${active}` : undefined" class="min-h-11 w-full min-w-0 flex-1 rounded-control border border-line bg-surface px-3 text-base" @focus="open = Boolean(text.trim())" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.esc.prevent="close">
      <button type="button" :class="{ invisible: !text }" :disabled="!text" :tabindex="text ? undefined : -1" :aria-hidden="!text" class="min-h-11 min-w-11 shrink-0 rounded-control border border-line px-3" aria-label="Очистить поисковую строку" @click="clear">×</button>
      <UiButton type="submit">Найти</UiButton>
    </div>
    <div v-show="open && text.trim()" class="absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-card border border-line bg-surface p-2 shadow-lg">
      <p v-if="suggestions.pending.value" role="status" class="p-2 text-sm text-muted">Загрузка подсказок…</p>
      <p v-else-if="suggestions.error.value" role="status" class="p-2 text-sm text-muted">Подсказки временно недоступны. Нажмите «Найти», чтобы повторить поиск.</p>
      <p v-else-if="!items.length" role="status" class="p-2 text-sm text-muted">Подсказок нет. Нажмите «Найти» для поиска.</p>
      <ul :id="`${id}-list`" role="listbox" aria-label="Поисковые подсказки">
        <li v-for="(item, index) in items" :id="`${id}-option-${index}`" :key="`${item.product_id}:${index}`" role="option" :aria-selected="active === index" :class="active === index ? 'bg-subtle' : ''" class="rounded-control" @pointermove="active = index">
          <NuxtLink :to="`/product/${encodeURIComponent(item.handle)}`" tabindex="-1" class="flex min-h-11 flex-col justify-center break-words rounded-control px-3 py-2 hover:bg-subtle" @click="close"><span>{{ item.text }}</span><span v-if="item.sku" class="text-xs text-muted">{{ item.sku }}</span></NuxtLink>
        </li>
      </ul>
    </div>
  </form>
</template>
<style scoped>
input[type="search"]::-webkit-search-cancel-button { appearance: none; }
</style>
