<script setup lang="ts">
import type { CatalogProduct, CatalogSort } from '#shared/types/catalog'
import type { LocationQueryRaw } from 'vue-router'
import {
	catalogCanonicalPath,
	catalogIsFiltered,
	catalogSelectedFilters,
	catalogSortLabels,
} from '~/utils/catalog-presentation'
import { isPageSize, pageSizeFromQuery, type PageSize } from '~/utils/page-size'

definePageMeta({
	middleware: to => {
		const value = to.query.limit
		if (value === undefined) return
		const normalized = pageSizeFromQuery(value)
		if (value !== String(normalized)) {
			return navigateTo(
				{
					path: to.path,
					query: { ...to.query, limit: String(normalized), page: undefined },
					hash: to.hash,
				},
				{ replace: true }
			)
		}
	},
})

const route = useRoute()
const { currency, formatPrice } = useStore()
const filters = useFilters({ limit: 12 })
const totalCount = ref(0)
const accessibleCount = ref(0)
const { page, limit, totalPages } = usePagination(accessibleCount, {
	limit: 12,
	maxLimit: 48,
	syncUrl: true,
})
const categoryOffset = ref(0)
const collectionOffset = ref(0)
const catalog = useCatalog(filters.query)
const categories = useCategories(() => ({ limit: 50, offset: categoryOffset.value }))
const collections = useCollections(() => ({
	has_products: true,
	limit: 50,
	offset: collectionOffset.value,
}))

const categorySeo = useStoreSeo('category', () => filters.query.value.category ?? '')
const collectionSeo = useStoreSeo('collection', () => filters.query.value.collection ?? '')
await Promise.all([catalog, categories, collections, categorySeo, collectionSeo])
const { data, pending, error, refresh } = catalog
watchEffect(() => {
	totalCount.value = data.value?.pagination.total ?? totalCount.value
	accessibleCount.value = data.value?.pagination.accessibleTotal ?? data.value?.pagination.total ?? accessibleCount.value
})
const products = computed(() => data.value?.products ?? [])
// Keep the last rendered filter geometry while the next response is loading.
const rendered = shallowRef(data.value)
watch(data, value => { if (value) rendered.value = value })
const facets = computed(() => rendered.value?.facets ?? [])
const selected = computed(() => catalogSelectedFilters(filters.query.value, facets.value))
const seoData = computed(() =>
	filters.query.value.category ? categorySeo.data.value : collectionSeo.data.value
)
const filtered = computed(() => catalogIsFiltered(filters.query.value))
const seo = useSeoContent().compose(() => ({
	title: 'Каталог',
	path: catalogCanonicalPath(filters.query.value),
	seo: {
		...seoData.value?.seo,
		...(filtered.value || error.value ? { robotsIndex: false, canonicalUrl: undefined } : {}),
	},
}))
// A search outage must not become an indexable empty catalog on SSR.
if (import.meta.server && error.value)
	setResponseStatus(useRequestEvent()!, error.value.statusCode === 400 ? 400 : 503)
const selectedSize = computed<PageSize>(() => (isPageSize(limit.value) ? limit.value : 12))
function pageLink(target: number): LocationQueryRaw {
	return { ...route.query, page: target <= 1 ? undefined : target }
}
async function changeQtyPerPage(size: PageSize) {
	await filters.set({ limit: size })
}
function priceText(product: CatalogProduct) {
	return formatPrice(product.price.amount, product.price.currency_code)
}
// Normalize page-addressable URLs only after a response, never against a loading total.
async function normalizePage() {
	if (!pending.value && !error.value && data.value && page.value > totalPages.value)
		await navigateTo(
			{ path: '/catalog', query: pageLink(totalPages.value), hash: route.hash },
			{ replace: true }
		)
}
await normalizePage()
if (import.meta.client)
	watch([page, totalPages, pending, data], () => {
		void normalizePage()
	})
</script>
<template>
	<main class="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
		<header class="mb-8">
			<h1 class="text-3xl font-bold tracking-tight">{{ seo.h1 }}</h1>
			<p
				v-if="!error"
				class="mt-2 text-sm text-neutral-600"
			>
				Всего товаров: {{ totalCount }} · Страница {{ page }} из {{ totalPages }} · Валюта:
				{{ currency.toUpperCase() }}
			</p>
		</header>

		<UiFeedback
			v-if="data && accessibleCount < totalCount"
			class="mb-6"
		>
			Найдено {{ totalCount }} товаров. Для постраничного просмотра доступны первые
			{{ accessibleCount }}. Уточните фильтры, чтобы сузить выборку.
		</UiFeedback>
		<div class="mb-6 grid gap-4 sm:grid-cols-2">
			<div class="min-w-0 space-y-2">
				<label class="block text-sm font-medium">
					Категория
					<select
						:value="filters.query.value.category ?? ''"
						class="mt-1 min-h-11 w-full rounded-control border border-line bg-surface px-3"
						@change="
							filters.set({ category: ($event.target as HTMLSelectElement).value || undefined })
						"
					>
						<option
							value=""
							:selected="!filters.query.value.category"
						>
							Все категории
						</option>
						<option
							v-if="
								filters.query.value.category &&
								!categories.data.value?.product_categories.some(
									item => item.handle === filters.query.value.category
								)
							"
							:value="filters.query.value.category"
							selected
						>
							{{ filters.query.value.category }}
						</option>
						<option
							v-for="category in categories.data.value?.product_categories ?? []"
							:key="category.id"
							:value="category.handle"
							:selected="category.handle === filters.query.value.category"
						>
							{{ category.name }}
						</option>
					</select>
				</label>
				<p
					v-if="categories.error.value"
					role="alert"
					class="text-sm text-danger"
				>
					Не удалось загрузить категории.
					<button
						class="underline"
						@click="categories.refresh()"
					>
						Повторить
					</button>
				</p>
				<div
					v-if="(categories.data.value?.count ?? 0) > 50"
					class="flex gap-3 text-sm"
				>
					<button
						:disabled="categoryOffset === 0 || categories.pending.value"
						class="min-h-11 underline disabled:opacity-40"
						@click="categoryOffset -= 50"
					>
						Предыдущие категории
					</button>
					<button
						:disabled="
							categoryOffset + 50 >= (categories.data.value?.count ?? 0) || categories.pending.value
						"
						class="min-h-11 underline disabled:opacity-40"
						@click="categoryOffset += 50"
					>
						Следующие категории
					</button>
				</div>
			</div>
			<div class="min-w-0 space-y-2">
				<label class="block text-sm font-medium">
					Коллекция
					<select
						:value="filters.query.value.collection ?? ''"
						class="mt-1 min-h-11 w-full rounded-control border border-line bg-surface px-3"
						@change="
							(filters.set({ collection: ($event.target as HTMLSelectElement).value || undefined }),
							console.log(collections))
						"
					>
						<option
							value=""
							:selected="!filters.query.value.collection"
						>
							Все коллекции
						</option>
						<template
							v-for="collection in collections.data.value?.collections ?? []"
							:key="collection.id"
						>
							<option
								:value="collection.handle ?? undefined"
								:selected="collection.handle === filters.query.value.collection"
							>
								{{ collection.title }}
							</option>
						</template>
					</select>
				</label>
				<p
					v-if="collections.error.value"
					role="alert"
					class="text-sm text-danger"
				>
					Не удалось загрузить коллекции.
					<button
						class="underline"
						@click="collections.refresh()"
					>
						Повторить
					</button>
				</p>
				<div
					v-if="(collections.data.value?.count ?? 0) > 50"
					class="flex gap-3 text-sm"
				>
					<button
						:disabled="collectionOffset === 0 || collections.pending.value"
						class="min-h-11 underline disabled:opacity-40"
						@click="collectionOffset -= 50"
					>
						Предыдущие коллекции
					</button>
					<button
						:disabled="
							collectionOffset + 50 >= (collections.data.value?.count ?? 0) ||
							collections.pending.value
						"
						class="min-h-11 underline disabled:opacity-40"
						@click="collectionOffset += 50"
					>
						Следующие коллекции
					</button>
				</div>
			</div>
		</div>
		<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
			<PageSizeSelector
				:model-value="selectedSize"
				:disabled="pending"
				@change="changeQtyPerPage"
			/>

			<label class="flex min-w-0 flex-col gap-1 text-sm">
				Сортировка
				<select
					:value="filters.query.value.sort ?? 'relevance'"
					class="min-h-11 max-w-full rounded-control border border-line bg-surface px-3"
					@change="filters.set({ sort: ($event.target as HTMLSelectElement).value as CatalogSort })"
				>
					<option value="">По умолчанию</option>

					<option
						v-for="sort in data?.sortOptions ?? []"
						:key="sort"
						:value="sort"
						:selected="sort === (filters.query.value.sort ?? 'relevance')"
					>
						{{ catalogSortLabels[sort] }}
					</option>
				</select>
			</label>
		</div>

		<section
						aria-label="Выбранные фильтры"
			class="mb-6 flex min-h-11 flex-wrap items-start gap-2"
		>
			<button
				v-for="item in selected"
				:key="item.key"
				class="min-h-11 max-w-full break-words rounded-control border border-line px-3 text-left text-sm"
				:aria-label="`Убрать ${item.label}`"
				@click="
					item.code
						? filters.setFilter(item.code, item.values ?? [])
						: filters.set(item.patch ?? {})
				"
			>
				{{ item.label }} ×
			</button>
			<UiButton
        v-if="selected.length || filtered"
				variant="secondary"
				@click="filters.reset()"
			>
				Сбросить фильтры
			</UiButton>
		</section>
		<div class="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
			<!-- Native details remains keyboard-accessible and usable before hydration. -->
			<details
				class="store-disclosure store-filter-panel mb-6 min-w-0 rounded-card border border-line p-4"
				open
			>
				<summary class="min-h-11 cursor-pointer font-semibold">Фильтры</summary>
				<CatalogFilters
					:facets="facets"
					:query="filters.query.value"
					:currency="currency"
					@change="filters.set"
					@filter="filters.setFilter"
				/>
			</details>
			<div class="min-w-0">
				<ContentMarkdown
					v-if="!filtered && !error && seoData?.seoTextHtml && seo.seoTextPosition === 'before'"
					class="mb-6"
					:html="seoData.seoTextHtml"
				/>

				<UiProductSkeleton v-if="pending" :count="limit" />

				<UiFeedback
					v-else-if="error?.statusCode === 400"
					tone="error"
				>
					Проверьте параметры каталога и номер страницы.
					<NuxtLink
						class="store-text-link"
						to="/catalog"
					>
						Открыть каталог без фильтров
					</NuxtLink>
				</UiFeedback>
				<div
					v-else-if="error"
					role="alert"
					class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
				>
					<p class="font-medium">Не удалось загрузить каталог.</p>
					<p class="mt-1">Поиск временно недоступен. Попробуйте ещё раз.</p>
					<UiButton
						variant="secondary"
						class="mt-3"
						@click="refresh()"
					>
						Повторить
					</UiButton>
				</div>

				<div
					v-else-if="products.length === 0"
					class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700"
				>
					Товары не найдены. Измените условия поиска или сбросьте фильтры.
					<UiButton
						variant="secondary"
						class="mt-3"
						@click="filters.reset()"
					>
						Сбросить фильтры
					</UiButton>
				</div>

				<template v-else>
					<section class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
						<ProductCard
							v-for="product in products"
							:key="product.id"
							:product="product"
							:price-text="priceText(product)"
						/>
					</section>

					<nav
						v-if="totalPages > 1"
						class="mt-10 flex flex-wrap items-center justify-center gap-3 text-sm tabular-nums"
						aria-label="Пагинация каталога"
					>
						<NuxtLink
							:to="{ path: '/catalog', query: pageLink(page - 1) }"
							class="rounded-lg border border-neutral-300 px-4 py-2 font-medium transition-colors hover:border-neutral-500"
							:class="page <= 1 ? 'pointer-events-none opacity-40' : ''"
							:aria-disabled="page <= 1"
							:tabindex="page <= 1 ? -1 : undefined"
						>
							← Назад
						</NuxtLink>

						<span class="text-neutral-500">{{ page }} / {{ totalPages }}</span>

						<NuxtLink
							:to="{ path: '/catalog', query: pageLink(page + 1) }"
							class="rounded-lg border border-neutral-300 px-4 py-2 font-medium transition-colors hover:border-neutral-500"
							:class="page >= totalPages ? 'pointer-events-none opacity-40' : ''"
							:aria-disabled="page >= totalPages"
							:tabindex="page >= totalPages ? -1 : undefined"
						>
							Вперёд →
						</NuxtLink>
					</nav>
				</template>
				<ContentMarkdown
					v-if="!filtered && !error && seoData?.seoTextHtml && seo.seoTextPosition !== 'before'"
					class="mt-8"
					:html="seoData.seoTextHtml"
				/>
			</div>
		</div>
	</main>
</template>
