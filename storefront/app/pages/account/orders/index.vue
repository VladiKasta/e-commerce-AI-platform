<script setup lang="ts">
const route = useRoute()
const limit = 10
const page = computed(() => {
  const value = Number(route.query.page)
  return Number.isSafeInteger(value) && value > 0 ? value : 1
})
const orders = useOrders(() => ({ limit, offset: (page.value - 1) * limit }))
const { data, pending, error } = orders
const auth = useAuth()
watch(error, value => { if (value?.statusCode === 401) auth.refresh() })
</script>
<template>
  <div class="space-y-5">
    <h2 class="text-2xl font-semibold">Мои заказы</h2>
    <p v-if="pending" role="status">Загружаем заказы…</p>
    <UiFeedback v-else-if="error" tone="error">
      Не удалось загрузить заказы.
      <UiButton variant="secondary" @click="orders.refresh()">Повторить</UiButton>
    </UiFeedback>
    <template v-else-if="data">
      <p v-if="!data.count">Заказов пока нет. <NuxtLink class="store-text-link" to="/catalog">Перейти в каталог</NuxtLink></p>
      <p v-else-if="!data.orders.length">На этой странице нет заказов.</p>
      <article v-for="order in data.orders" :key="order.id" class="space-y-4 rounded-card border border-line bg-surface p-5">
        <AccountOrderSummary :order="order" />
        <NuxtLink class="store-text-link inline-block" :to="'/account/orders/' + encodeURIComponent(order.id)" :aria-label="'Подробнее о заказе № ' + order.display_id">Подробнее</NuxtLink>
      </article>
      <nav v-if="page > 1 || data.offset + data.limit < data.count" aria-label="Страницы заказов" class="flex flex-wrap gap-5">
        <NuxtLink v-if="page > 1" class="store-text-link" :to="{ query: { page: page - 1 } }">Назад</NuxtLink>
        <span>Страница {{ page }}</span>
        <NuxtLink v-if="data.offset + data.limit < data.count" class="store-text-link" :to="{ query: { page: page + 1 } }">Далее</NuxtLink>
      </nav>
    </template>
  </div>
</template>
