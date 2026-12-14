<script setup lang="ts">
import type { CatalogQuery } from '#shared/types/catalog'
defineProps<{ query: CatalogQuery }>()
const emit = defineEmits<{ change: [patch: Partial<CatalogQuery>] }>()
const offsets = reactive({ category: 0, collection: 0 })
const categories = useCategories(() => ({ limit: 50, offset: offsets.category }))
const collections = useCollections(() => ({ limit: 50, offset: offsets.collection }))
await Promise.all([categories, collections])
const scopes = computed(() => [
  { key: 'category' as const, label: 'Категория', all: 'Все категории', options: (categories.data.value?.product_categories ?? []).map(item => ({ value: item.handle, label: item.name })), count: categories.data.value?.count ?? 0, pending: categories.pending.value, error: categories.error.value, refresh: categories.refresh },
  { key: 'collection' as const, label: 'Коллекция', all: 'Все коллекции', options: (collections.data.value?.collections ?? []).filter(item => item.handle).map(item => ({ value: item.handle!, label: item.title })), count: collections.data.value?.count ?? 0, pending: collections.pending.value, error: collections.error.value, refresh: collections.refresh },
])
</script>
<template>
  <div class="my-6 grid gap-4 sm:grid-cols-2">
    <div v-for="scope in scopes" :key="scope.key" class="min-w-0 space-y-2">
      <label class="block text-sm">{{ scope.label }}<select :value="query[scope.key] ?? ''" class="mt-1 min-h-11 w-full rounded-control border border-line bg-surface px-3" @change="emit('change', { [scope.key]: ($event.target as HTMLSelectElement).value || undefined })">
        <option value="" :selected="!query[scope.key]">{{ scope.all }}</option>
        <option v-if="query[scope.key] && !scope.options.some(option => option.value === query[scope.key])" :value="query[scope.key]" selected>{{ query[scope.key] }}</option>
        <option v-for="option in scope.options" :key="option.value" :value="option.value" :selected="option.value === query[scope.key]">{{ option.label }}</option>
      </select></label>
      <p v-if="scope.error" role="alert" class="text-sm text-danger">Не удалось загрузить список. <button class="min-h-11 underline" @click="scope.refresh()">Повторить</button></p>
      <div v-if="scope.count > 50" class="flex flex-wrap gap-3 text-sm"><button class="min-h-11 underline disabled:opacity-40" :disabled="scope.pending || !offsets[scope.key]" @click="offsets[scope.key] -= 50">Предыдущие</button><button class="min-h-11 underline disabled:opacity-40" :disabled="scope.pending || offsets[scope.key] + 50 >= scope.count" @click="offsets[scope.key] += 50">Следующие</button></div>
    </div>
  </div>
</template>
