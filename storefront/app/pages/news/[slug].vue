<script setup lang="ts">
import { breadcrumbData, isContentSlug, jsonLd } from '~/utils/cms'
definePageMeta({ key: route => route.path, validate: route => isContentSlug(route.params.slug) })
const route = useRoute()
const resource = await useNews().getArticle(() => String(route.params.slug))
if (resource.error.value) throw createError({ statusCode: resource.error.value.statusCode ?? 503, statusMessage: 'Content unavailable' })
if (!resource.data.value?.article) throw createError({ statusCode: 404, statusMessage: 'Article not found' })
const article = computed(() => resource.data.value!.article!)
const seo = useSeoContent().compose(() => ({ title: article.value.title, description: article.value.excerpt, seo: article.value.seo, ogImageFallbacks: [article.value.cover?.url], path: `/news/${encodeURIComponent(article.value.slug)}` }))
const crumbs = computed(() => [{ label: 'Главная', to: '/' }, { label: 'Новости', to: '/news' }, { label: article.value.title }])
const config = useRuntimeConfig()
useHead(() => ({ meta: [{ property: 'og:type', content: 'article' }, { property: 'og:url', content: seo.value.canonicalUrl }, { property: 'article:published_time', content: article.value.publishedAt }, { property: 'article:modified_time', content: article.value.updatedAt }], script: [{ key: 'cms-structured-data', type: 'application/ld+json', innerHTML: jsonLd([
  breadcrumbData(crumbs.value, `/news/${article.value.slug}`, config.public.siteUrl),
  { '@context': 'https://schema.org', '@type': 'Article', headline: article.value.title, description: article.value.excerpt, datePublished: article.value.publishedAt, dateModified: article.value.updatedAt, mainEntityOfPage: seo.value.canonicalUrl, image: seo.value.ogImage?.url, articleSection: article.value.category?.title },
]) }] }))
</script>
<template>
  <ContentLayout>
    <ContentBreadcrumbs :items="crumbs" />
    <article class="space-y-6">
      <ContentHeading :title="seo.h1" :excerpt="article.excerpt" />
      <div class="flex gap-4"><ContentDate :value="article.publishedAt" /><ContentCategory v-if="article.category" :category="article.category" /></div>
      <ContentImage v-if="article.cover" :image="article.cover" eager />
      <ContentMarkdown :html="resource.data.value?.bodyHtml ?? ''" />
    </article>
    <ContentForms :slugs="article.formSlugs" />
  </ContentLayout>
</template>
