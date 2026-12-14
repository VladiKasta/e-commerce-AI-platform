<script setup lang="ts">
import type { CartView } from '#shared/types/private-commerce'
defineProps<{ cart: CartView; disabled: boolean; checkout?: boolean }>()
const { formatPrice } = useStore()
</script>
<template>
  <section class="space-y-4 rounded-card border border-line bg-surface p-5" aria-label="Итоги корзины">
    <h2 class="text-xl font-semibold">Итоги корзины</h2>
    <dl class="space-y-3 text-sm">
      <div class="flex justify-between gap-3"><dt>Промежуточная стоимость</dt><dd>{{ formatPrice(cart.subtotal, cart.currency_code) }}</dd></div>
      <div class="flex justify-between gap-3"><dt>Скидки</dt><dd>{{ formatPrice(cart.discount_total, cart.currency_code) }}</dd></div>
      <div class="flex justify-between gap-3"><dt>Налоги по расчёту магазина</dt><dd>{{ formatPrice(cart.tax_total, cart.currency_code) }}</dd></div>
      <div class="flex flex-wrap justify-between gap-3"><dt>Доставка</dt><dd>{{ cart.shipping_methods.length ? formatPrice(cart.shipping_total, cart.currency_code) : 'Определяется при оформлении' }}</dd></div>
      <div class="flex justify-between gap-3 border-t border-line pt-3 font-semibold"><dt>Текущий итог</dt><dd>{{ formatPrice(cart.total, cart.currency_code) }}</dd></div>
    </dl>
    <p v-if="!cart.shipping_methods.length" class="text-sm text-muted">Стоимость доставки ещё не определена. Итог может измениться при оформлении.</p>
    <NuxtLink v-if="!checkout" to="/checkout" class="flex min-h-11 items-center justify-center rounded-control bg-primary px-4 py-2 text-sm text-white" :class="disabled ? 'pointer-events-none opacity-50' : ''" :aria-disabled="disabled" :tabindex="disabled ? -1 : undefined">К оформлению</NuxtLink>
    <UiButton v-if="checkout" disabled>Оформление заказа недоступно</UiButton>
    <p class="text-sm text-muted">Оплата и завершение заказа пока недоступны.</p>
  </section>
</template>
