<script setup lang="ts">
import { cartItemCount } from '~/utils/cart-presentation'
const cart = useCart()
const count = computed(() => cartItemCount(cart.data.value?.items))
</script>
<template>
  <NuxtLink to="/cart" class="inline-flex min-h-11 items-center gap-2 rounded-control border border-line px-3 text-sm text-ink transition-colors hover:bg-subtle" :aria-label="cart.error.value && !cart.data.value ? 'Корзина: не удалось обновить количество' : cart.pending.value ? 'Корзина: обновление' : `Корзина: товаров ${count}`">
    Корзина <span aria-live="polite" class="inline-block min-w-[3ch] text-center tabular-nums">{{ cart.error.value && !cart.data.value ? '!' : cart.pending.value ? '…' : count }}</span>
  </NuxtLink>
</template>
