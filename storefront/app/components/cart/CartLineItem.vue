<script setup lang="ts">
import type { CartItem } from '#shared/types/private-commerce'
import type { HttpTypes } from '@medusajs/types'
import { cartQuantity } from '~/utils/cart-presentation'
const props = defineProps<{ item: CartItem; product?: HttpTypes.StoreProduct; currency: string; disabled: boolean; detailsPending: boolean; readonly?: boolean }>()
const emit = defineEmits<{ quantity: [id: string, value: number]; remove: [id: string] }>()
const { formatPrice } = useStore()
const draft = ref(String(props.item.quantity))
watch(() => props.item, item => { draft.value = String(item.quantity) })
const variant = computed(() => props.product?.variants?.find(item => item.id === props.item.variant_id))
const priceChanged = computed(() => typeof variant.value?.calculated_price?.calculated_amount === 'number' && variant.value.calculated_price.calculated_amount !== props.item.unit_price)
function update() { const n = cartQuantity(draft.value); if (n !== null && n !== props.item.quantity && !props.disabled) emit('quantity', props.item.id, n) }
</script>
<template>
  <article class="grid min-w-0 gap-4 rounded-card border border-line bg-surface p-4 sm:grid-cols-[6rem_minmax(0,1fr)]">
    <img v-if="item.thumbnail ?? product?.thumbnail" :src="item.thumbnail ?? product?.thumbnail ?? undefined" :alt="item.title" class="aspect-square w-24 rounded-control object-contain" loading="lazy">
    <div v-else class="flex h-24 w-24 items-center justify-center rounded-control bg-subtle text-center text-xs text-muted">Нет изображения</div>
    <div class="min-w-0 space-y-3">
      <h2 class="break-words font-semibold"><NuxtLink v-if="product?.handle" :to="`/product/${encodeURIComponent(product.handle)}`" class="store-text-link">{{ item.title }}</NuxtLink><span v-else>{{ item.title }}</span></h2>
      <p v-if="detailsPending" class="text-sm text-muted">Загрузка параметров товара…</p>
      <p v-else-if="!product || !variant" class="text-sm text-muted">Сведения о варианте недоступны. Магазин проверит доступность при изменении корзины.</p>
      <template v-else>
        <p class="text-sm">Вариант: {{ variant.title }}</p>
        <dl class="space-y-1 text-sm text-muted"><div v-for="option in variant.options ?? []" :key="option.id" class="flex flex-wrap gap-1"><dt>{{ product.options?.find(value => value.id === option.option_id)?.title ?? 'Параметр' }}:</dt><dd>{{ option.value }}</dd></div></dl>
      </template>
      <p v-if="readonly" class="text-sm">Количество: {{ item.quantity }}</p>
      <p class="text-sm">Цена за единицу: {{ formatPrice(item.unit_price, currency) }}</p>
      <p v-if="priceChanged" role="status" class="text-sm text-warning">Текущая цена товара отличается от цены в корзине. Здесь показан расчёт корзины магазина.</p>
      <p class="font-semibold">Стоимость позиции: {{ formatPrice(item.total, currency) }}</p>
      <form v-if="!readonly" class="flex flex-wrap items-end gap-3" @submit.prevent="update">
        <label class="flex flex-col gap-1 text-sm">Количество <span class="sr-only">{{ item.title }}</span><input :value="draft" type="number" min="1" step="1" inputmode="numeric" :disabled="disabled" class="min-h-11 w-24 rounded-control border border-line px-3" @input="draft = ($event.target as HTMLInputElement).value"></label>
        <UiButton variant="secondary" type="submit" :disabled="disabled || cartQuantity(draft) === null || Number(draft) === item.quantity">Обновить количество</UiButton>
        <UiButton variant="secondary" :disabled="disabled" :aria-label="`Удалить ${item.title}`" @click="emit('remove', item.id)">Удалить</UiButton>
      </form>
      <p v-if="!readonly && cartQuantity(draft) === null" role="alert" class="text-sm text-danger">Укажите целое количество от 1.</p>
    </div>
  </article>
</template>
