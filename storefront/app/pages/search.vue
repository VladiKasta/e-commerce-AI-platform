<script setup lang="ts">
import type { CatalogSort, CatalogProduct, CatalogQuery } from '#shared/types/catalog'
import type { LocationQueryRaw } from 'vue-router'
import { isPageSize, pageSizeFromQuery, type PageSize } from '~/utils/page-size'
import { catalogSelectedFilters, catalogSortLabels } from '~/utils/catalog-presentation'
import { searchCanonicalPath, searchTextFromUrl } from '~/utils/search-presentation'
definePageMeta({ middleware: to => {
  if (to.query.limit !== undefined && to.query.limit !== String(pageSizeFromQuery(to.query.limit))) return navigateTo({ path: to.path, query: { ...to.query, limit: String(pageSizeFromQuery(to.query.limit)), page: undefined }, hash: to.hash }, { replace: true })
} })
const route = useRoute()
const { currency, formatPrice } = useStore()
const filters = useFilters({ limit: 12 })
const q = computed(() => searchTextFromUrl(route.query.q))
const results = useSearch(q, filters.query)
await results
const { data, error, pending, refresh } = results
const rendered = shallowRef(data.value)
watch(data, value => { if (value) rendered.value = value })
const { page, limit, totalPages } = usePagination(() => rendered.value?.pagination.accessibleTotal ?? rendered.value?.pagination.total ?? 0, { limit: 12, maxLimit: 48, syncUrl: true })
const size = computed<PageSize>(() => isPageSize(limit.value) ? limit.value : 12)
const selected = computed(() => catalogSelectedFilters({ ...filters.query.value, q: undefined }, rendered.value?.facets ?? []))
useSeoContent().compose(() => ({ title: q.value ? `Поиск: ${q.value}` : 'Поиск товаров', path: searchCanonicalPath(filters.query.value), seo: { robotsIndex: false, robotsFollow: true } }))
if (import.meta.server && error.value) setResponseStatus(useRequestEvent()!, error.value.statusCode === 400 ? 400 : 503)
function pageLink(target: number): LocationQueryRaw { return { ...route.query, page: target <= 1 ? undefined : target } }
function reset() { return filters.set({ q: q.value, category: undefined, collection: undefined, filter: undefined, price_min: undefined, price_max: undefined, in_stock: undefined, sort: undefined, limit: 12 }) }
function remove(patch: Partial<CatalogQuery>) { return filters.set(patch) }
function priceText(product: CatalogProduct) { return formatPrice(product.price.amount, product.price.currency_code) }
async function normalizePage() {
  if (!pending.value && !error.value && data.value && page.value > totalPages.value) await navigateTo({ path: '/search', query: pageLink(totalPages.value), hash: route.hash }, { replace: true })
}
await normalizePage()
if (import.meta.client) watch([page, totalPages, pending, data], () => { void normalizePage() })
</script>
<template>
  <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
    <h1 class="break-words text-3xl font-bold">Поиск товаров</h1>
    <p v-if="!q" class="mt-4 text-muted">Введите название, артикул или описание в строке поиска.</p>
    <template v-else>
      <p v-if="!error" class="mt-3 break-words tabular-nums" role="status">Запрос: «{{ q }}» · Найдено товаров: {{ rendered?.pagination.total ?? 0 }}</p>
      <UiFeedback v-if="data?.pagination.accessibleTotal !== undefined && data.pagination.accessibleTotal < data.pagination.total" class="mt-4">Для постраничного просмотра доступны первые {{ data.pagination.accessibleTotal }} товаров из {{ data.pagination.total }}. Уточните запрос или фильтры.</UiFeedback>
      <SearchScopeFilters :query="filters.query.value" @change="filters.set" />
      <div class="my-6 flex flex-wrap items-end justify-between gap-4">
        <PageSizeSelector :model-value="size" :disabled="pending" @change="filters.set({ limit: $event })" />
        <label class="flex min-w-0 flex-col gap-1 text-sm">Сортировка<select :value="filters.query.value.sort ?? 'relevance'" class="min-h-11 max-w-full rounded-control border border-line bg-surface px-3" @change="filters.set({ sort: ($event.target as HTMLSelectElement).value as CatalogSort })"><option v-for="sort in rendered?.sortOptions ?? []" :key="sort" :value="sort" :selected="sort === (filters.query.value.sort ?? 'relevance')">{{ catalogSortLabels[sort] }}</option></select></label>
      </div>
      <section aria-label="Выбранные фильтры поиска" class="mb-6 flex min-h-11 flex-wrap items-start gap-2">
        <button v-for="item in selected" :key="item.key" class="min-h-11 max-w-full break-words rounded-control border border-line px-3 text-left text-sm" :aria-label="`Убрать ${item.label}`" @click="item.code ? filters.setFilter(item.code, item.values ?? []) : remove(item.patch ?? {})">{{ item.label }} ×</button>
        <UiButton v-if="selected.length || filters.query.value.sort" variant="secondary" @click="reset">Сбросить фильтры</UiButton>
      </section>
      <div class="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
        <details class="store-disclosure store-filter-panel mb-6 min-w-0 rounded-card border border-line p-4" open><summary class="min-h-11 cursor-pointer font-semibold">Фильтры поиска</summary><CatalogFilters :facets="rendered?.facets ?? []" :query="filters.query.value" :currency="currency" @change="filters.set" @filter="filters.setFilter" /></details>
        <div class="min-w-0">
          <UiProductSkeleton v-if="pending" :count="limit" />
          <UiFeedback v-else-if="error?.statusCode === 400" tone="error">
            Проверьте параметры поиска и номер страницы.
            <NuxtLink class="store-text-link" :to="{ path: '/search', query: { q } }">Искать без фильтров</NuxtLink>
          </UiFeedback>
          <UiFeedback v-else-if="error" tone="error">Не удалось выполнить поиск. Попробуйте ещё раз.<UiButton variant="secondary" class="mt-3" @click="refresh()">Повторить</UiButton></UiFeedback>
          <div v-else-if="!data?.products.length" class="space-y-3 rounded-card border border-line p-4"><p>По вашему запросу ничего не найдено. Измените запрос или условия поиска.</p><UiButton variant="secondary" @click="reset">Сбросить фильтры</UiButton></div>
          <template v-else>
            <section aria-label="Результаты поиска" class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"><ProductCard v-for="product in data.products" :key="product.id" :product="product" :price-text="priceText(product)" /></section>
            <nav v-if="totalPages > 1" aria-label="Пагинация поиска" class="mt-10 flex flex-wrap items-center justify-center gap-3 text-sm tabular-nums">
              <NuxtLink :to="{ path: '/search', query: pageLink(page - 1) }" class="rounded-lg border border-line px-4 py-3" :class="page <= 1 ? 'pointer-events-none opacity-40' : ''" :aria-disabled="page <= 1" :tabindex="page <= 1 ? -1 : undefined">← Назад</NuxtLink>
              <span>{{ page }} / {{ totalPages }}</span>
              <NuxtLink :to="{ path: '/search', query: pageLink(page + 1) }" class="rounded-lg border border-line px-4 py-3" :class="page >= totalPages ? 'pointer-events-none opacity-40' : ''" :aria-disabled="page >= totalPages" :tabindex="page >= totalPages ? -1 : undefined">Вперёд →</NuxtLink>
            </nav>
          </template>
        </div>
      </div>
    </template>
  </main>
</template>
