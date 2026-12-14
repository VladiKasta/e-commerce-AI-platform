<script setup lang="ts">
import type { HttpTypes } from '@medusajs/types'
import type { CommerceErrorData } from '#shared/types/commerce'
import { usePublicCommerceQuery } from '~/utils/commerce-query'
import { cartErrorMessage } from '~/utils/cart-presentation'
const cart = useCart()
const commerce = useCommerce()
await cart.refresh()
const busy = ref(false), notice = ref(''), failure = ref(''), promo = ref('')
useSeoContent().compose({ title: 'Корзина', path: '/cart', seo: { robotsIndex: false, robotsFollow: true } })
const details = usePublicCommerceQuery('cart-products', () => ({ ids: [...new Set((cart.data.value?.items ?? []).map(item => item.product_id).filter((id): id is string => Boolean(id)))].sort(), region: cart.data.value?.region_id }), async ({ ids, region }, signal) => {
  const products: HttpTypes.StoreProduct[] = []
  for (let start = 0; start < ids.length; start += 100) {
    const result = await commerce.products.list({ id: ids.slice(start, start + 100), limit: 100, region_id: region ?? undefined, signal })
    products.push(...result.products)
  }
  return { products }
})
await details
const products = computed(() => new Map((details.data.value?.products ?? []).map(product => [product.id, product])))
const disabled = computed(() => busy.value || cart.pending.value)
async function refresh() { if (busy.value) return; failure.value = ''; notice.value = ''; await cart.refresh(); if (cart.error.value) failure.value = 'Не удалось обновить корзину. Попробуйте ещё раз.' }
async function mutate(action: () => Promise<unknown>, success: string) {
  if (disabled.value) return
  busy.value = true; failure.value = ''; notice.value = ''
  try { await action(); notice.value = success }
  catch (cause) {
    failure.value = cartErrorMessage(cart.error.value ?? (cause as CommerceErrorData))
    await cart.refresh()
  } finally { busy.value = false }
}
async function applyPromo() {
  const code = promo.value.trim()
  if (!code || disabled.value) return
  await mutate(async () => {
    await cart.promotions.apply([code])
    if (!cart.data.value?.promotions.some(item => item.code === code)) { failure.value = 'Промокод не применён. Проверьте код и условия предложения.'; return }
    promo.value = ''
  }, '')
  if (failure.value && cart.error.value?.statusCode === 400) failure.value = 'Не удалось применить промокод. Проверьте код и условия предложения.'
  if (!failure.value) notice.value = 'Промокод применён. Итоги обновлены магазином.'
}
</script>
<template>
  <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
    <h1 class="text-3xl font-bold">Корзина</h1>
    <p v-if="cart.pending.value && !cart.data.value" role="status" aria-busy="true" class="mt-6">Загрузка корзины…</p>
    <UiFeedback v-if="failure || (cart.error.value && !cart.data.value)" tone="error" class="mt-6">{{ failure || 'Не удалось загрузить корзину. Попробуйте ещё раз.' }}<UiButton variant="secondary" :disabled="disabled" class="ml-2" @click="refresh">Обновить корзину</UiButton></UiFeedback>
    <UiFeedback v-if="notice" tone="success" class="mt-4">{{ notice }}</UiFeedback>
    <p v-if="busy" role="status" class="mt-4">Обновляем корзину…</p>
    <div v-if="!cart.pending.value && !cart.error.value && !cart.data.value?.items.length" class="mt-8 space-y-4"><p>Ваша корзина пуста.</p><NuxtLink to="/catalog" class="store-text-link">Перейти в каталог</NuxtLink></div>
    <div v-else-if="cart.data.value?.items.length" class="mt-8 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" :aria-busy="disabled">
      <div class="min-w-0 space-y-4">
        <UiFeedback v-if="details.error.value" tone="warning">Не удалось загрузить ссылки и параметры товаров. Цены показаны по корзине.<UiButton variant="secondary" @click="details.refresh()">Повторить</UiButton></UiFeedback>
        <CartLineItem v-for="item in cart.data.value.items" :key="item.id" :item="item" :product="products.get(item.product_id ?? '')" :currency="cart.data.value.currency_code" :disabled="disabled" :details-pending="details.pending.value" @quantity="(id, quantity) => mutate(() => cart.updateItem(id, quantity), 'Количество обновлено.')" @remove="id => mutate(() => cart.removeItem(id), 'Позиция удалена.')" />
        <section class="space-y-4 rounded-card border border-line p-4" aria-label="Промокоды">
          <h2 class="text-lg font-semibold">Промокоды</h2>
          <ul class="space-y-2"><li v-for="(item, index) in cart.data.value.promotions" :key="item.code ?? index" class="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{{ item.code ?? 'Предложение магазина' }}{{ item.is_automatic ? ' · автоматически' : '' }}</span><UiButton v-if="item.code && !item.is_automatic" variant="secondary" :disabled="disabled" :aria-label="`Удалить промокод ${item.code}`" @click="mutate(() => cart.promotions.remove([item.code!]), 'Промокод удалён.')">Удалить</UiButton></li></ul>
          <form class="flex flex-wrap items-end gap-3" @submit.prevent="applyPromo"><label class="flex min-w-0 flex-1 flex-col gap-1 text-sm">Промокод<input v-model="promo" type="text" autocomplete="off" :disabled="disabled" class="min-h-11 w-full rounded-control border border-line px-3"></label><UiButton type="submit" :disabled="disabled || !promo.trim()">Применить</UiButton></form>
        </section>
      </div>
      <CartSummary :cart="cart.data.value" :disabled="disabled" class="self-start" />
    </div>
  </main>
</template>
