<script setup lang="ts">
const config = useRuntimeConfig()
const { initialize } = useStore()
const settings = await useSiteSettings()

// Инициализация контекста магазина (регионы, регион по умолчанию):
// на сервере выполняется один раз при SSR и не повторяется после
// hydration (callOnce использует payload).
await callOnce('store:initialize', () => initialize())

useHead(() => ({
  titleTemplate: settings.data.value?.settings?.seo?.metaTitleTemplate ?? `%s — ${config.public.storeName}`,
  link: settings.data.value?.settings?.favicon
    ? [{ key: 'store-favicon', rel: 'icon', href: settings.data.value.settings.favicon.url }]
    : [],
}))
</script>

<template>
  <NuxtLayout :settings="settings.data.value?.settings" :settings-unavailable="Boolean(settings.error.value)">
    <NuxtPage />
  </NuxtLayout>
</template>
