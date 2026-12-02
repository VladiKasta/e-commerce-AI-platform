<script setup lang="ts">
const { initialize } = useStore()
await callOnce('store:initialize', () => initialize())
const auth = useAuth()
const cart = useCart()
const settings = await useSiteSettings()
const storeSeo = await useStoreSeo('product', 'hudi-polyarnoe')
const metadata = useSeoContent().compose({
	title: 'SDK fixture',
	seo: { robotsIndex: false },
	path: '/sdk-fixture',
})
const hydrated = ref(false)
onMounted(() => {
	hydrated.value = true
})
const offset = ref(0)
const primary = await useProducts(() => ({ limit: 1, offset: offset.value }))

const secondary = await useProducts({ limit: 1, offset: 1 })
const missing = await useProduct('stage9-ssr-missing-handle')
const missingForm = await useForm('stage89-ssr-missing-form')
const reviews = await useProductReviews(() => primary.data.value?.products[0]?.id)
const started = useState<number>('fixture:started')
const cancelled = useState<number>('fixture:cancelled')
</script>
<template>
	<main>
		<h1>Public SDK integration fixture</h1>
		<p id="hydrated">hydrated: {{ hydrated }}</p>
		<p id="started">started: {{ started }}</p>
		<p id="cancelled">cancelled: {{ cancelled }}</p>
		<p id="primary">
			primary: {{ primary.data.value?.products[0]?.id }} offset: {{ primary.data.value?.offset }}
		</p>
		<p id="secondary">
			secondary: {{ secondary.data.value?.products[0]?.id }} offset:
			{{ secondary.data.value?.offset }}
		</p>
		<p id="forms-reviews">form missing: {{ missingForm.data.value?.form === null }} reviews: {{ reviews.data.value?.count }} errors: {{ missingForm.error.value?.message ?? reviews.error.value?.message ?? 'none' }}</p>
		<p id="missing">missing: {{ missing.data.value?.product === null }}</p>
		<p id="session">guest: {{ !auth.loggedIn.value }} cart: {{ cart.data.value === null }}</p>
		<p id="content">
			settings: {{ Boolean(settings.data.value?.settings) }} seo:
			{{ storeSeo.data.value?.notFound === false }} robots: {{ metadata.robots }}
		</p>
		<p id="error">error: {{ primary.error.value?.message ?? 'none' }}</p>
		<button
			id="slow"
			@click="offset = 4"
		>
			Slow request
		</button>
		<button
			id="fast"
			@click="offset = 2"
		>
			Fast request
		</button>
	</main>
</template>
