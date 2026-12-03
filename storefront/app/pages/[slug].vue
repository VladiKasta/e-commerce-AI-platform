<script setup lang="ts">
import { breadcrumbData, isPageSlug, jsonLd } from '~/utils/cms'
definePageMeta({ key: route => route.path, validate: route => isPageSlug(route.params.slug) })
const route = useRoute()

const resource = await useContent().getPage(() => String(route.params.slug))
if (resource.error.value)
	throw createError({
		statusCode: resource.error.value.statusCode ?? 503,
		statusMessage: 'Content unavailable',
	})
if (!resource.data.value?.page)
	throw createError({ statusCode: 404, statusMessage: 'Page not found' })
const page = computed(() => resource.data.value!.page!)
const seo = useSeoContent().compose(() => ({
	title: page.value.title,
	seo: page.value.seo,
	path: `/${encodeURIComponent(page.value.slug)}`,
}))
const crumbs = computed(() => [{ label: 'Главная', to: '/' }, { label: page.value.title }])
const config = useRuntimeConfig()
useHead(() => ({
	script: [
		{
			key: 'cms-structured-data',
			type: 'application/ld+json',
			innerHTML: jsonLd(breadcrumbData(crumbs.value, `/${page.value.slug}`, config.public.siteUrl)),
		},
	],
}))
</script>
<template>
	<ContentLayout :template="page.template">
		<ContentBreadcrumbs :items="crumbs" />
		<ContentHeading :title="seo.h1" />
		<ContentMarkdown :html="resource.data.value?.bodyHtml ?? ''" />
		<ContentForms :slugs="page.formSlugs" />
	</ContentLayout>
</template>
