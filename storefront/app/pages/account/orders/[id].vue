<script setup lang="ts">
import { usePublicCommerceQuery } from '~/utils/commerce-query'
import { useIdentityRevision } from '~/utils/private-commerce'
const id = String(useRoute().params.id)
const auth = useAuth()
const identity = useIdentityRevision()
const orders = useOrders({}, { detailOnly: true })
const detail = usePublicCommerceQuery('private:order', { id, identity: identity.value }, () => orders.get(id))
const { data: order, pending, error } = detail
const tracking = useOrderTracking(id)
const { formatPrice } = useStore()
const totals = [
  ['subtotal', 'Промежуточная стоимость'], ['discount_total', 'Скидки'],
  ['shipping_total', 'Доставка'], ['tax_total', 'Налоги'], ['total', 'Итого'],
] as const
const stages = { fulfilled: 'Выполнено', shipped: 'Отправлено', delivered: 'Доставлено', canceled: 'Отменено' }
watch([error, tracking.error], errors => {
  if (errors.some(value => value?.statusCode === 401)) auth.refresh()
})
</script>
<template>
  <div class="space-y-5">
    <NuxtLink class="store-text-link" to="/account/orders">Все заказы</NuxtLink>
    <h2 class="text-2xl font-semibold">Детали заказа</h2>
    <p v-if="pending" role="status">Загружаем заказ…</p>
    <UiFeedback v-else-if="error" tone="error">
      {{ error.statusCode === 404 ? 'Заказ не найден или недоступен.' : 'Не удалось загрузить заказ.' }}
      <UiButton variant="secondary" @click="detail.refresh()">Повторить</UiButton>
    </UiFeedback>
    <template v-else-if="order && order.id === id">
      <AccountOrderSummary :order="order" class="rounded-card border border-line bg-surface p-5" />
      <section class="space-y-4 rounded-card border border-line bg-surface p-5">
        <h3 class="font-semibold">Состав заказа</h3>
        <article v-for="item in order.items" :key="item.id" class="flex flex-wrap gap-4 border-t border-line pt-4">
          <img v-if="item.thumbnail" :src="item.thumbnail" :alt="item.title" class="size-20 rounded-control object-contain">
          <div class="min-w-0 flex-1">
            <h4>{{ item.title }}</h4>
            <p v-if="item.variant_id" class="text-xs text-muted">Вариант {{ item.variant_id }}</p>
            <p class="text-sm">{{ item.quantity }} шт. × {{ formatPrice(item.unit_price, order.currency_code) }}</p>
          </div>
          <strong v-if="item.total != null">{{ formatPrice(item.total, order.currency_code) }}</strong>
        </article>
        <dl class="space-y-2 border-t border-line pt-4">
          <template v-for="[key, label] in totals" :key="key">
            <div v-if="order[key] != null && (key !== 'tax_total' || order[key])" class="flex flex-wrap justify-between gap-2" :class="{ 'font-semibold': key === 'total' }">
              <dt>{{ label }}</dt><dd>{{ formatPrice(order[key], order.currency_code) }}</dd>
            </div>
          </template>
        </dl>
      </section>
      <section v-if="order.shipping_address" class="space-y-2">
        <h3 class="font-semibold">Адрес доставки</h3>
        <AccountAddress :address="order.shipping_address" />
      </section>
      <section class="space-y-3">
        <h3 class="font-semibold">Отслеживание доставки</h3>
        <p v-if="tracking.pending.value" role="status">Загружаем отправления…</p>
        <UiFeedback v-else-if="tracking.error.value" tone="error">
          Отслеживание недоступно.
          <UiButton variant="secondary" @click="tracking.refresh()">Повторить</UiButton>
        </UiFeedback>
        <p v-else-if="!tracking.data.value?.fulfillments.length">Данных об отправлениях пока нет.</p>
        <article v-for="shipment in tracking.data.value?.fulfillments" v-else :key="shipment.id" class="space-y-2 rounded-card border border-line p-4">
          <p>{{ stages[shipment.status] ?? shipment.status }}</p>
          <p v-for="(label, index) in shipment.labels" :key="index">
            Трек-номер {{ label.tracking_number }}
            <a v-if="label.tracking_url && /^https?:\/\//i.test(label.tracking_url)" :href="label.tracking_url" target="_blank" rel="noopener noreferrer" class="store-text-link">Отследить</a>
          </p>
        </article>
      </section>
    </template>
  </div>
</template>
