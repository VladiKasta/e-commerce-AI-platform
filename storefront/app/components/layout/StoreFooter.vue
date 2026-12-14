<script setup lang="ts">
import StoreNavigation from '~/components/layout/StoreNavigation.vue'
import type { SiteNavigation, SiteSettings } from '#shared/types/content'
defineProps<{
  settings?: SiteSettings | null
  navigation?: SiteNavigation | null
  unavailable?: boolean
}>()
const { storeName } = useStore()
</script>

<template>
  <footer class="mt-auto border-t border-line bg-surface">
    <UiContainer class="grid gap-6 py-8 sm:grid-cols-2">
      <div class="min-w-0 space-y-3">
        <p class="break-words font-semibold">{{ storeName }}</p>
        <address v-if="settings?.contacts" class="space-y-2 break-words text-sm not-italic text-muted">
          <p v-if="settings.contacts.phone"><a :href="`tel:${settings.contacts.phone}`" class="store-text-link">{{ settings.contacts.phone }}</a></p>
          <p v-if="settings.contacts.email"><a :href="`mailto:${settings.contacts.email}`" class="store-text-link">{{ settings.contacts.email }}</a></p>
          <p v-if="settings.contacts.address">{{ settings.contacts.address }}</p>
        </address>
        <p v-if="settings?.hours" class="text-sm text-muted">{{ settings.hours }}</p>
        <ul v-if="settings?.socials?.length" class="flex flex-wrap gap-3 text-sm">
          <li v-for="social in settings.socials" :key="social.url"><NuxtLink :to="social.url" class="store-text-link">{{ social.platform }}</NuxtLink></li>
        </ul>
      </div>
      <StoreNavigation v-if="navigation?.items.length" :items="navigation.items" label="Навигация в подвале" stacked />
      <div v-if="settings?.legal" class="space-y-1 break-words text-sm text-muted sm:col-span-2">
        <p v-if="settings.legal.legalName">{{ settings.legal.legalName }}</p>
        <p v-if="settings.legal.legalAddress">{{ settings.legal.legalAddress }}</p>
        <p v-if="settings.legal.inn">ИНН {{ settings.legal.inn }}</p>
        <p v-if="settings.legal.note">{{ settings.legal.note }}</p>
      </div>
      <UiFeedback v-if="unavailable" tone="warning" class="sm:col-span-2">Часть информации о магазине временно недоступна.</UiFeedback>
    </UiContainer>
  </footer>
</template>
