<script setup lang="ts">
import type { HttpTypes } from '@medusajs/types'
import HomeBlocks from '~/components/content/HomeBlocks.vue'
import HomeHero from '~/components/content/HomeHero.vue'
import { jsonLd } from '~/utils/cms'

const { storeName, currency, formatPrice, error: storeError } = useStore()
const home = useHomeContent()
const banners = useBanners({ placement: 'home-top' })
const products = useProducts({ limit: 6, order: '-created_at' })
const {
	data: collectionList,
	pending: pendingCollectionList,
	error: collectionError,
	refresh: refreshCollectionList,
} = await useCollections({
	has_products: true,
	limit: 6,
})

console.log(collectionList.value)
await Promise.all([home, banners, products])

// A source outage is not an unpublished/empty homepage or an indexable success.
if (home.error.value)
	throw createError({ statusCode: 503, statusMessage: 'Homepage content unavailable' })
useSeoContent().compose({ title: 'Главная', path: '/' })

const siteUrl = useRuntimeConfig().public.siteUrl
const settings = useSiteSettings()
useHead(() => ({
	script: [
		{
			type: 'application/ld+json',
			innerHTML: jsonLd({
				'@context': 'https://schema.org',
				'@type': 'Organization',
				name: settings.data.value?.settings?.legal?.legalName || storeName.value,
				url: new URL('/', siteUrl).href,
			}),
		},
	],
}))

function priceText(product: HttpTypes.StoreProduct): string {
	return getProductPriceText(product, formatPrice, currency.value)
}
</script>

<template>
	<main class="w-full flex-1 py-8 sm:py-10">
		<UiContainer class="space-y-10">
			<HomeHero
				:hero="home.data.value?.home?.hero"
				:fallback-title="storeName"
			/>
			<UiFeedback
				v-if="home.error.value"
				tone="error"
			>
				Не удалось обновить содержимое главной.
				<UiButton
					variant="secondary"
					:pending="home.pending.value"
					class="mt-2"
					@click="home.refresh()"
				>
					Повторить
				</UiButton>
			</UiFeedback>
			<UiFeedback
				v-if="storeError"
				tone="warning"
			>
				Не удалось загрузить регион магазина. Доступность и цены товаров могут быть недоступны.
			</UiFeedback>

			<section
				v-if="banners.data.value?.banners.length || banners.error.value"
				aria-label="Предложения магазина"
				class="space-y-4"
			>
				<UiFeedback
					v-if="banners.error.value"
					tone="warning"
				>
					Предложения временно недоступны.
					<UiButton
						variant="secondary"
						:pending="banners.pending.value"
						class="mt-2"
						@click="banners.refresh()"
					>
						Повторить
					</UiButton>
				</UiFeedback>
				<ContentBanner
					v-for="banner in banners.data.value?.banners ?? []"
					:key="banner.slug"
					:banner="banner"
				/>
			</section>

			<section
				aria-labelledby="home-products-title"
				class="space-y-5"
			>
				<div class="flex flex-wrap items-center justify-between gap-3">
					<h2
						id="home-products-title"
						class="text-2xl font-semibold"
					>
						Новые товары
					</h2>
					<NuxtLink
						to="/catalog"
						class="store-text-link inline-flex min-h-11 items-center"
					>
						Все товары →
					</NuxtLink>
				</div>
				<UiFeedback
					v-if="products.error.value"
					tone="error"
				>
					Не удалось загрузить товары.
					<UiButton
						variant="secondary"
						:pending="products.pending.value"
						class="mt-2"
						@click="products.refresh()"
					>
						Повторить
					</UiButton>
				</UiFeedback>
				<div
					v-else-if="products.pending.value && !products.data.value"
					class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
					aria-busy="true"
				>
					<p
						role="status"
						class="sr-only"
					>
						Загрузка товаров…
					</p>
					<div
						v-for="n in 6"
						:key="n"
						class="animate-pulse rounded-card border border-line bg-surface p-4"
					>
						<div class="aspect-square bg-subtle" />
						<div class="mt-4 h-4 w-2/3 rounded bg-subtle" />
					</div>
				</div>
				<p
					v-else-if="!products.data.value?.products.length"
					class="text-muted"
				>
					Товары пока не добавлены.
				</p>
				<div
					v-else
					class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
					:aria-busy="products.pending.value || undefined"
				>
					<ProductCard
						v-for="product in products.data.value.products"
						:key="product.id"
						:product="product"
						:price-text="priceText(product)"
					/>
				</div>
			</section>

			<UiFeedback
				v-if="collectionError"
				tone="error"
			>
				Не удалось загрузить коллекции.
				<UiButton
					variant="secondary"
					:pending="pendingCollectionList"
					class="mt-2"
					@click="refreshCollectionList()"
				>
					Повторить
				</UiButton>
			</UiFeedback>

			<UiFeedback v-else-if="pendingCollectionList">Загрузка коллекций…</UiFeedback>

			<section
				v-else
				class="collections"
			>
				<div
					v-for="collection in collectionList?.collections"
					:key="collection.id"
				>
					<NuxtLink
						:to="`/catalog?collection=${collection.handle}`"
						class="store-text-link inline-flex min-h-11 items-center"
					>
						{{ collection.title }}
					</NuxtLink>
				</div>
			</section>

			<section class="recent-products"></section>
			<HomeBlocks :blocks="home.data.value?.home?.blocks ?? []" />
		</UiContainer>
	</main>
</template>
