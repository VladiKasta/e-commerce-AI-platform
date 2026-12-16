<script setup lang="ts">
import type { CatalogFacet, CatalogQuery } from '#shared/types/catalog'
import { catalogPriceBounds } from '~/utils/catalog-presentation'

const props = defineProps<{ facets: CatalogFacet[]; query: CatalogQuery; currency: string }>()
const emit = defineEmits<{ change: [patch: Partial<CatalogQuery>]; filter: [code: string, values: string[]] }>()
const minimum = ref('')
const maximum = ref('')
const priceError = ref('')
watch([() => props.query.price_min, () => props.query.price_max], () => {
  minimum.value = props.query.price_min?.toString() ?? ''
  maximum.value = props.query.price_max?.toString() ?? ''
  priceError.value = ''
}, { immediate: true })
function applyPrice() {
  const bounds = catalogPriceBounds(minimum.value, maximum.value)
  if (!bounds) {
    priceError.value = 'Укажите неотрицательные границы: от не больше до.'
    return
  }
  priceError.value = ''
  emit('change', bounds)
}
function changeOption(code: string, value: string, event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  // Read current props, so quick changes do not replace unrelated selected values.
  const values = props.query.filter?.[code] ?? []
  emit('filter', code, checked ? [...new Set([...values, value])] : values.filter(item => item !== value))
}
function stockCount(value: string) {
  const facet = props.facets.find(item => item.code === 'in_stock')
  const count = facet && 'options' in facet ? facet.options.find(option => option.value === value)?.count : undefined
  return count === undefined ? '' : ` (${count})`
}
function selectOption(code: string, event: Event) {
  const value = (event.target as HTMLSelectElement).value
  emit('filter', code, value ? [value] : [])
}
function hasAvailableOptions(facet: CatalogFacet) {
  if (facet.type === 'range') return true
  return facet.options.some(option => option.count > 0 || props.query.filter?.[facet.code]?.includes(option.value))
}
</script>

<template>
  <div class="grid min-w-0 gap-5">
    <form class="space-y-3 rounded-card border border-line p-4" @submit.prevent="applyPrice">
      <fieldset class="min-w-0 space-y-3">
        <legend class="mb-2 max-w-full break-words font-semibold leading-6">Цена · {{ currency.toUpperCase() }}</legend>
        <p v-for="facet in facets.filter(item => item.code === 'price' && item.type === 'range')" :key="facet.code" class="break-words text-sm tabular-nums text-muted">
          <template v-if="facet.type === 'range'">В выборке: {{ facet.min }} — {{ facet.max }} {{ facet.unit }}</template>
        </p>
        <div class="grid grid-cols-2 gap-3">
          <label class="min-w-0 text-sm">От<input :value="minimum" type="number" min="0" step="any" inputmode="decimal" class="mt-1 min-h-11 w-full rounded-control border border-line px-3" @input="minimum = ($event.target as HTMLInputElement).value"></label>
          <label class="min-w-0 text-sm">До<input :value="maximum" type="number" min="0" step="any" inputmode="decimal" class="mt-1 min-h-11 w-full rounded-control border border-line px-3" @input="maximum = ($event.target as HTMLInputElement).value"></label>
        </div>
      </fieldset>
      <p v-if="priceError" role="alert" class="text-sm text-danger">{{ priceError }}</p>
      <UiButton variant="secondary" type="submit">Применить цену</UiButton>
    </form>
    <label class="block space-y-2 text-sm"><span class="mb-2 max-w-full break-words font-semibold leading-6">Наличие</span>
      <select :value="query.in_stock === undefined ? '' : String(query.in_stock)" class="min-h-11 w-full rounded-control border border-line bg-surface px-3" @change="emit('change', { in_stock: ($event.target as HTMLSelectElement).value === '' ? undefined : ($event.target as HTMLSelectElement).value === 'true' })">
        <option value="" :selected="query.in_stock === undefined">Любое</option><option value="true" :selected="query.in_stock === true">В наличии{{ stockCount('true') }}</option><option value="false" :selected="query.in_stock === false">Есть отсутствующие варианты{{ stockCount('false') }}</option>
      </select>
      <span class="block break-words text-xs leading-5 text-muted">Товар с частью отсутствующих вариантов может попасть в оба списка.</span>
    </label>
    <template v-for="facet in facets.filter(item => !['price', 'in_stock'].includes(item.code) && hasAvailableOptions(item))" :key="facet.code">
      <fieldset class="store-filter-group min-w-0 space-y-2">
        <legend class="mb-2 max-w-full break-words font-semibold leading-6">{{ facet.label }}<template v-if="'unit' in facet && facet.unit"> · {{ facet.unit }}</template></legend>
        <p v-if="facet.type === 'range'" class="break-words text-sm tabular-nums text-muted">{{ facet.min }} — {{ facet.max }}. Диапазон указан справочно.</p>
        <label v-else-if="facet.type === 'select'" class="block text-sm">
          <span class="sr-only">{{ facet.label }}</span>
          <select :value="query.filter?.[facet.code]?.[0] ?? ''" class="min-h-11 w-full rounded-control border border-line bg-surface px-3" @change="selectOption(facet.code, $event)">
            <option value="" :selected="!query.filter?.[facet.code]?.length">Все</option>
            <option v-for="option in facet.options" :key="option.value" :value="option.value" :selected="query.filter?.[facet.code]?.includes(option.value)">{{ option.label }} ({{ option.count }})</option>
          </select>
        </label>
        <div v-else-if="facet.type === 'radio'" class="space-y-1">
          <label class="store-filter-option"><input type="radio" :name="facet.code" :checked="!query.filter?.[facet.code]?.length" @change="emit('filter', facet.code, [])"><span class="min-w-0 break-words">Все</span></label>
          <label v-for="option in facet.options" :key="option.value" class="store-filter-option"><input type="radio" :name="facet.code" :checked="query.filter?.[facet.code]?.includes(option.value) ?? false" @change="emit('filter', facet.code, [option.value])"><span class="min-w-0 break-words">{{ option.label }}</span><span class="store-filter-count">({{ option.count }})</span></label>
        </div>
        <template v-else>
          <label v-for="option in facet.options" :key="option.value" class="store-filter-option">
            <input type="checkbox" :checked="query.filter?.[facet.code]?.includes(option.value) ?? false" :disabled="option.count === 0 && !query.filter?.[facet.code]?.includes(option.value)" @change="changeOption(facet.code, option.value, $event)">
            <span class="min-w-0 break-words">{{ option.label }}</span>
            <span class="store-filter-count">({{ option.count }})</span>
          </label>
        </template>
      </fieldset>
    </template>
  </div>
</template>
