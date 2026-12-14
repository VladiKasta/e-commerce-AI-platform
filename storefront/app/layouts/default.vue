<script setup lang="ts">
import StoreHeader from '~/components/layout/StoreHeader.vue'
import StoreFooter from '~/components/layout/StoreFooter.vue'
import type { SiteSettings } from '#shared/types/content'
defineProps<{ settings?: SiteSettings | null; settingsUnavailable?: boolean }>()
const header = useNavigation('header')
const footer = useNavigation('footer')
await Promise.all([header, footer])
</script>

<template>
  <div class="flex min-h-screen flex-col bg-canvas text-ink">
    <a href="#main-content" class="store-skip-link">Перейти к содержимому</a>
    <StoreHeader
      :settings="settings"
      :navigation="header.data.value?.navigation"
      :pending="header.pending.value"
      :navigation-error="Boolean(header.error.value)"
      @retry="header.refresh()"
    />
    <div id="main-content" tabindex="-1" class="flex min-w-0 flex-1 flex-col">
      <slot />
    </div>
    <StoreFooter :settings="settings" :navigation="footer.data.value?.navigation" :unavailable="Boolean(settingsUnavailable || footer.error.value)" />
  </div>
</template>
