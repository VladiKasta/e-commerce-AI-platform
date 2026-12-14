<script setup lang="ts">
import CartIndicator from '~/components/cart/CartIndicator.vue'
import SearchField from '~/components/search/SearchField.vue'
import StoreNavigation from '~/components/layout/StoreNavigation.vue'
import StoreMobileNavigation from '~/components/layout/StoreMobileNavigation.vue'
import type { NavItem, SiteNavigation, SiteSettings } from '#shared/types/content'
import { computed } from 'vue'
const props = defineProps<{
  settings?: SiteSettings | null
  navigation?: SiteNavigation | null
  pending?: boolean
  navigationError?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()
const { storeName, region, currency } = useStore()
const items = computed<NavItem[]>(() => {
  const values = props.navigation?.items ?? []
  return values.some(item => item.url === '/catalog') ? values : [{ label: 'Каталог', url: '/catalog' }, ...values]
})
</script>

<template>
  <header class="border-b border-line bg-surface">
    <UiContainer class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
      <NuxtLink to="/" class="flex min-w-0 items-center gap-3 rounded-control text-lg font-bold tracking-tight" :aria-label="`${storeName} — главная`">
        <img v-if="settings?.logo" :src="settings.logo.url" alt="" :width="settings.logo.width" :height="settings.logo.height" class="h-10 w-auto max-w-24 object-contain" >
        <span class="min-w-0 break-words">{{ storeName }}</span>
      </NuxtLink>
      <div class="col-span-2 row-start-2 flex min-w-0 flex-wrap gap-2 text-sm text-muted lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:justify-end">
        <CartIndicator />
        <span v-if="region" class="rounded-control bg-subtle px-2 py-1">{{ region.name }}</span>
        <span class="rounded-control bg-subtle px-2 py-1 uppercase">{{ currency }}</span>
      </div>
      <SearchField class="col-span-2" />
      <StoreNavigation :items="items" label="Основная навигация" class="col-span-2 hidden lg:block" />
      <StoreMobileNavigation :items="items" />
      <UiFeedback v-if="navigationError" tone="warning" class="col-span-2">
        <span>Меню временно недоступно. Каталог остается доступен.</span>
        <UiButton variant="secondary" class="ml-2" :pending="pending" @click="emit('retry')">Повторить</UiButton>
      </UiFeedback>
      <p v-else-if="pending" role="status" class="col-span-2 text-sm text-muted">Загрузка меню…</p>
    </UiContainer>
  </header>
</template>
