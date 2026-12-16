<script setup lang="ts">
import StoreNavigation from '~/components/layout/StoreNavigation.vue'
import type { NavItem } from '#shared/types/content'
import { useRoute } from '#app'
import { ref, useId, useTemplateRef, watch } from 'vue'
defineProps<{ items: NavItem[] }>()
const open = ref(false)
const id = useId()
const trigger = useTemplateRef<{ focus: () => void }>('trigger')
const route = useRoute()
function close(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}
watch(() => route.fullPath, () => close())
</script>

<template>
  <div class="contents lg:hidden" @keydown.esc.prevent="close(true)">
    <UiButton
      ref="trigger"
      variant="secondary"
      class="col-start-2 row-start-1"
      :aria-expanded="open"
      :aria-controls="id"
      @click="open = !open"
    >
      <span aria-hidden="true" class="inline-flex h-5 w-5 shrink-0 items-center justify-center text-lg leading-none">{{ open ? '×' : '☰' }}</span>
      <span>Меню</span>
    </UiButton>
    <div v-show="open" :id="id" class="col-span-2 row-start-3 border-t border-line pt-3">
      <StoreNavigation :items="items" label="Мобильная навигация" stacked @navigate="close()" />
    </div>
  </div>
</template>
