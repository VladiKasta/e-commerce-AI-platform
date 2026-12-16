<script setup lang="ts">
import { breadcrumbData, jsonLd } from '~/utils/cms'
import { productStructuredData } from '~/utils/product-presentation'

const route = useRoute()
const config = useRuntimeConfig()
const handle = computed(() =>
	Array.isArray(route.params.handle) ? (route.params.handle[0] ?? '') : (route.params.handle ?? '')
)
const detail = useProduct(handle, { fields: '+*categories' })

const storeSeo = useStoreSeo('product', handle)


await Promise.all([detail, storeSeo])

const product = computed(() => detail.data.value?.product ?? null)
if (!product.value && !detail.error.value)
	throw createError({ statusCode: 404, statusMessage: 'Товар не найден', fatal: true })
if (import.meta.server && detail.error.value) setResponseStatus(useRequestEvent()!, 503)
const selection = useProductVariants(product)
// A sole variant needs no shopper choice; the existing composable validates its options.
watch(
	product,
	current => {
		if (current?.variants?.length !== 1) return
		for (const option of current.variants[0]?.options ?? []) {
			if (option.option_id && option.value) selection.selectOption(option.option_id, option.value)
		}
	},
	{ immediate: true, flush: 'sync' }
)
const reviewPage = ref(1)
const reviews = useProductReviews(
	() => product.value?.id,
	() => ({ limit: 20, offset: (reviewPage.value - 1) * 20 })
)
await reviews
const seo = useSeoContent().compose(() => ({
	title: product.value?.title ?? 'Товар',
	description: product.value?.description,
	path: `/product/${encodeURIComponent(handle.value)}`,
	seo: { ...storeSeo.data.value?.seo, ...(detail.error.value ? { robotsIndex: false } : {}) },
	ogImageFallbacks: [product.value?.images?.[0]?.url, product.value?.thumbnail],
}))
const crumbs = computed(() => [
	{ label: 'Главная', to: '/' },
	{ label: 'Каталог', to: '/catalog' },
	{ label: product.value?.title ?? 'Товар' },
])
useHead(() => ({
	script: product.value
		? [
				{
					key: 'product-structured-data',
					type: 'application/ld+json',
					innerHTML: jsonLd([
						productStructuredData(
							product.value,
							selection.selectedVariant.value,
							selection.inStock.value,
							seo.value.canonicalUrl ?? '',
							reviews.error.value ? undefined : reviews.data.value?.stats
						),
						breadcrumbData(
							crumbs.value,
							`/product/${encodeURIComponent(handle.value)}`,
							config.public.siteUrl
						),
					]),
				},
			]
		: [],
}))
</script>

<template>
	<main class="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
		<UiFeedback
			v-if="detail.error.value"
			tone="error"
		>
			Не удалось загрузить товар.
			<UiButton
				variant="secondary"
				class="mt-3"
				@click="detail.refresh()"
			>
				Повторить
			</UiButton>
			<p class="mt-3">
				<NuxtLink
					to="/catalog"
					class="store-text-link"
				>
					← Вернуться в каталог
				</NuxtLink>
			</p>
		</UiFeedback>
		<p
			v-else-if="detail.pending.value"
			role="status"
		>
			Загрузка товара…
		</p>
		<template v-else-if="product">
			<ContentBreadcrumbs :items="crumbs" />
			<div class="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-2">
				<ProductGallery
					:key="product.id"
					:title="product.title"
					:images="product.images ?? []"
					:thumbnail="product.thumbnail"
				/>
				<div class="min-w-0">
					<h1 class="break-words text-3xl font-bold tracking-tight">{{ seo.h1 }}</h1>
					<p
						v-if="product.subtitle"
						class="mt-1 text-neutral-500"
					>
						{{ product.subtitle }}
					</p>
					<ProductPurchase
						:key="product.id"
						:product="product"
						:selection="selection"
					/>
					<section
						v-if="product.description"
						class="mt-8 space-y-3"
						aria-label="Описание товара"
					>
						<h2 class="text-xl font-semibold">Описание</h2>
						<p class="whitespace-pre-line break-words text-neutral-700">
							{{ product.description }}
						</p>
					</section>
					<section
						v-if="product.categories?.length"
						class="mt-6 space-y-3"
						aria-label="Категории товара"
					>
						<h2 class="text-lg font-semibold">Категории</h2>
						<ul class="flex flex-wrap gap-3">
							<li
								v-for="category in product.categories"
								:key="category.id"
							>
								<NuxtLink
									:to="{ path: '/catalog', query: { category: category.handle } }"
									class="store-text-link"
								>
									{{ category.name }}
								</NuxtLink>
							</li>
						</ul>
					</section>
				</div>
			</div>
			<ContentMarkdown
				v-if="storeSeo.data.value?.seoTextHtml"
				class="mt-8"
				:html="storeSeo.data.value.seoTextHtml"
			/>
			<ProductReviews
				:key="product.id"
				:product-id="product.id"
				:reviews="reviews"
				:page="reviewPage"
				@page="reviewPage = $event"
			/>
		</template>
	</main>
</template>
