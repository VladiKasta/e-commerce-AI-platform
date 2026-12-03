<script setup lang="ts">
import { breadcrumbData, contentExcerpt, jsonLd } from '~/utils/cms'
definePageMeta({ key: route => route.fullPath })
const route = useRoute(), router = useRouter()
const total = ref(0)
const pagination = usePagination(total, { limit: 10, maxLimit: 100, syncUrl: true })
const category = computed(() => typeof route.query.category === 'string' ? route.query.category : undefined)
const news = useNews()
const categories = await news.categories()
const resource = await news.list(() => ({ limit: pagination.limit.value, offset: pagination.offset.value, category: category.value }))
if (resource.error.value || categories.error.value) throw createError({ statusCode: 503, statusMessage: 'Content unavailable' })
watchEffect(() => { total.value = resource.data.value?.total ?? 0 })
if (pagination.page.value > 1 && pagination.offset.value >= total.value) throw createError({ statusCode: 404, statusMessage: 'Page not found' })
const selected = computed(() => categories.data.value?.categories.find(item => item.slug === category.value))
const title = computed(() => selected.value ? `Новости: ${selected.value.title}` : 'Новости')
const path = computed(() => {
  const query = new URLSearchParams()
  if (category.value) query.set('category', category.value)
  if (pagination.page.value > 1) query.set('page', String(pagination.page.value))
  if (pagination.limit.value !== 10) query.set('limit', String(pagination.limit.value))
  return `/news${query.size ? `?${query}` : ''}`
})
useSeoContent().compose(() => ({ title: title.value, path: path.value, seo: { robotsIndex: !category.value && pagination.page.value === 1 && pagination.limit.value === 10 } }))
const crumbs = [{ label: 'Главная', to: '/' }, { label: 'Новости' }]
const config = useRuntimeConfig()
useHead(() => ({ script: [{ key: 'cms-structured-data', type: 'application/ld+json', innerHTML: jsonLd(breadcrumbData(crumbs, '/news', config.public.siteUrl)) }] }))
async function filter(event: Event) { const value = (event.target as HTMLSelectElement).value; await router.push({ path: '/news', query: { category: value || undefined } }) }
</script>
<template>
  <ContentLayout>
    <ContentBreadcrumbs :items="crumbs" />
    <ContentHeading :title="title" />
    <label class="flex flex-col gap-2">Рубрика<select :value="category ?? ''" class="rounded border border-neutral-300 bg-white p-2" @change="filter"><option value="">Все новости</option><option v-for="item in categories.data.value?.categories" :key="item.slug" :value="item.slug">{{ item.title }}</option></select></label>
    <p v-if="resource.pending.value" role="status">Загрузка новостей…</p>
    <p v-else-if="resource.error.value" role="alert">Не удалось загрузить новости.</p>
    <div v-else-if="resource.data.value?.items.length" class="grid gap-6 sm:grid-cols-2">
      <article v-for="item in resource.data.value.items" :key="item.slug" class="space-y-3 rounded-lg border border-neutral-200 bg-white p-5">
        <NuxtLink :to="`/news/${item.slug}`"><ContentImage v-if="item.cover" :image="item.cover" /><h2 class="mt-3 text-xl font-semibold">{{ item.title }}</h2></NuxtLink>
        <div class="flex flex-wrap gap-3"><ContentDate :value="item.publishedAt" /><ContentCategory v-if="item.category" :category="item.category" /></div>
        <p>{{ contentExcerpt(item) }}</p>
      </article>
    </div>
    <p v-else>В этой рубрике пока нет новостей.</p>
    <ContentPagination :path="route.path" :page="pagination.page.value" :pages="pagination.totalPages.value" :query="route.query" />
  </ContentLayout>
</template>
