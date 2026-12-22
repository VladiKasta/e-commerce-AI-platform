<script setup lang="ts">
import type { HttpTypes } from '@medusajs/types'
import type { UseProductVariantsReturn } from '~/composables/useProductVariants'
import { productVariantOptions } from '~/utils/product-presentation'
const props = defineProps<{ product: HttpTypes.StoreProduct; selection: UseProductVariantsReturn }>()
const { formatPrice, regionId } = useStore()
const selection = props.selection
const options = computed(() => productVariantOptions(props.product))
const cart = useCart()
const quantity = ref('1')
const added = ref(false)
const localError = ref('')
const pending = ref(false)
const variant = selection.selectedVariant
const price = selection.price
const stock = selection.inStock
const validQuantity = computed(() => Number.isSafeInteger(Number(quantity.value)) && Number(quantity.value) >= 1)
const canAdd = computed(() => Boolean(variant.value && price.value?.currency_code && typeof price.value.calculated_amount === 'number' && stock.value !== false && validQuantity.value && !pending.value && !cart.pending.value))
watch([variant, regionId, quantity], () => { added.value = false; localError.value = '' })
async function add() {
  if (!canAdd.value || !variant.value) return
  const id = variant.value.id, productId = props.product.id, region = regionId.value, count = Number(quantity.value)
  added.value = false; localError.value = ''; pending.value = true
  try {
    // Never silently switch the region of an existing cart in the PDP.
    await cart.refresh()
    if (props.product.id !== productId || variant.value?.id !== id || regionId.value !== region) return
    // A previous mutation error must not prevent a new attempt after a successful read.
    if (!cart.data.value) await cart.getOrCreate()
    if (props.product.id !== productId || variant.value?.id !== id || regionId.value !== region) return
    if (!region || (cart.data.value && cart.data.value.region_id !== region)) {
      localError.value = 'Регион корзины отличается от текущего. Проверьте регион корзины перед добавлением.'
      return
    }
    await cart.addItem(id, count)
    if (props.product.id === productId && variant.value?.id === id && regionId.value === region) added.value = true
  } catch {
    localError.value = 'Не удалось добавить товар. Проверьте доступность и попробуйте ещё раз.'
  } finally { pending.value = false }
}
</script>
<template>
  <section class="mt-6 space-y-5" aria-label="Выбор варианта и покупка">
    <fieldset v-for="option in options" :key="option.id" class="min-w-0 space-y-2">
      <legend class="font-semibold">{{ option.title }}</legend>
      <div class="flex flex-wrap gap-2">
        <button v-for="value in option.values ?? []" :key="value.id" type="button" class="min-h-11 rounded-control border px-4 py-2" :class="selection.selectedOptions.value[option.id] === value.value ? 'border-ink bg-subtle' : 'border-line'" :aria-pressed="selection.selectedOptions.value[option.id] === value.value" :disabled="pending" @click="selection.selectOption(option.id, value.value)">{{ value.value }}</button>
      </div>
    </fieldset>
    <p v-if="!variant" role="status" class="text-muted">Выберите доступную комбинацию параметров товара.</p>
    <template v-else>
      <p v-if="variant.sku" class="text-sm text-muted">Артикул: {{ variant.sku }}</p>
      <p class="flex flex-wrap items-baseline gap-3 text-2xl font-semibold">
        <span>{{ formatPrice(price?.calculated_amount, price?.currency_code ?? undefined) }}</span>
        <del v-if="price && typeof price.original_amount === 'number' && typeof price.calculated_amount === 'number' && price.original_amount > price.calculated_amount" class="text-base font-normal text-muted">{{ formatPrice(price.original_amount, price.currency_code ?? undefined) }}</del>
      </p>
      <p role="status">{{ stock === null ? 'Наличие уточняется при добавлении в корзину' : stock ? 'В наличии' : 'Нет в наличии' }}</p>
    </template>
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="add">
      <label class="flex flex-col gap-1 text-sm">Количество<input :value="quantity" type="number" min="1" step="1" inputmode="numeric" :disabled="pending" class="min-h-11 w-24 rounded-control border border-line px-3" @input="quantity = ($event.target as HTMLInputElement).value"></label>
      <UiButton type="submit" :disabled="!canAdd" :pending="pending">Добавить в корзину</UiButton>
    </form>
    <p v-if="!validQuantity" role="alert" class="text-sm text-danger">Укажите целое количество от 1.</p>
    <UiFeedback v-if="localError" tone="error">{{ localError }}</UiFeedback>
    <UiFeedback v-if="added" tone="success">Товар добавлен в корзину. <NuxtLink to="/cart" class="store-text-link">Открыть корзину</NuxtLink></UiFeedback>
  </section>
</template>
