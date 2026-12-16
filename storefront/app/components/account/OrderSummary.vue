<script setup lang="ts">
import type { OrderView } from '#shared/types/private-commerce'
defineProps<{ order: OrderView }>()
const { formatPrice } = useStore()
const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'Europe/Moscow' })
const labels: Record<string, string> = {
  pending: 'В ожидании', completed: 'Завершён', canceled: 'Отменён', archived: 'В архиве',
  requires_action: 'Требуется действие', not_paid: 'Не оплачен', authorized: 'Авторизована',
  captured: 'Оплачен', partially_captured: 'Частично оплачен', refunded: 'Возврат средств',
  partially_refunded: 'Частичный возврат', not_fulfilled: 'Не выполнен', fulfilled: 'Выполнен',
  partially_fulfilled: 'Частично выполнен', shipped: 'Отправлен', partially_shipped: 'Частично отправлен',
  delivered: 'Доставлен', partially_delivered: 'Частично доставлен',
}
</script>
<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-baseline justify-between gap-2 font-semibold">
      <h3>Заказ № {{ order.display_id }}</h3>
      <span>{{ formatPrice(order.total, order.currency_code) }}</span>
    </div>
    <p v-if="order.created_at" class="text-sm text-muted">{{ date.format(new Date(order.created_at)) }}</p>
    <dl class="grid gap-3 text-sm sm:grid-cols-3">
      <div v-if="order.status"><dt class="text-muted">Статус</dt><dd>{{ labels[order.status] ?? order.status }}</dd></div>
      <div v-if="order.payment_status"><dt class="text-muted">Оплата</dt><dd>{{ labels[order.payment_status] ?? order.payment_status }}</dd></div>
      <div v-if="order.fulfillment_status"><dt class="text-muted">Выполнение</dt><dd>{{ labels[order.fulfillment_status] ?? order.fulfillment_status }}</dd></div>
    </dl>
  </div>
</template>
