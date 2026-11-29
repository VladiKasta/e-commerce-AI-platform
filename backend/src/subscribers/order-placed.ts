import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import {
  ContainerRegistrationKeys,
  OrderWorkflowEvents,
} from "@medusajs/framework/utils"
import {
  createNotification,
  fetchNotificationOrder,
  idempotencyKey,
  notificationsEnabled,
  paymentMethodLabel,
  paymentStatusNote,
} from "../utils/notifications"

/**
 * Письмо «Заказ оформлен» (этап 6.4, решение №43 в docs/PROGRESS.md).
 *
 * completeCartWorkflow эмитирует order.placed с payload {id} (живая проба
 * 6.4). Подписчик резолвит заказ штатным Query API: получатель — только
 * email заказа (серверные данные), без email (гость без контакта) письмо
 * не создается. В письме: номер, состав (товары × количество), серверные
 * итоги, способ доставки, способ оплаты и фактический статус оплаты —
 * техническая авторизация (COD/demo) не выдается за получение денег.
 *
 * Идемпотентность — штатная, ключ по id заказа: повторная доставка события
 * и повторный complete (идемпотентен сам по себе, 4.5) дублей не создают.
 * Встроенный подписчик ядра configurable-notifications на order.created в
 * 2.23.0 мертв (событие модуля называется order.order.created) — дубль
 * «письма о заказе» невозможен (аудит 6.4).
 *
 * Ссылок на заказ в письме нет: cart_id не используется как публичный
 * токен (модель доступа 5.2.1), письмо информативно само по себе.
 */
export default async function orderPlaced({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!notificationsEnabled()) {
    return
  }
  const orderId = event.data?.id
  if (!orderId) {
    return
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  try {
    const order = await fetchNotificationOrder(container, orderId)
    if (!order) {
      logger.warn(
        `order.placed(${orderId}): заказ не найден через Query API — уведомление не создано`
      )
      return
    }
    if (!order.email) {
      // Гость без email: получателя нет — письмо не создается.
      return
    }

    const sessionProviders = [
      ...new Set(
        order.payment_collections.flatMap((collection) =>
          collection.payment_sessions.map((session) => session.provider_id)
        )
      ),
    ]

    await createNotification(logger, container, {
      to: order.email,
      channel: "email",
      template: "order-placed",
      data: {
        display_id: order.display_id,
        currency_code: order.currency_code,
        items: order.items.map((item) => ({
          title: item.title,
          quantity: item.quantity,
        })),
        item_total: order.item_subtotal,
        shipping_total: order.shipping_total,
        discount_total: order.discount_total,
        tax_total: order.tax_total,
        total: order.total,
        shipping_method: order.shipping_methods[0]?.name ?? undefined,
        payment_method:
          sessionProviders.length > 0
            ? sessionProviders.map(paymentMethodLabel).join(", ")
            : undefined,
        payment_note: paymentStatusNote(order),
      },
      trigger_type: OrderWorkflowEvents.PLACED,
      resource_id: orderId,
      resource_type: "order",
      // Один заказ = одно письмо о приемке.
      idempotency_key: idempotencyKey("order-placed", orderId),
    })
  } catch (error) {
    // Subscriber не бросает (штатная шина без ретраев события) — but
    // логируем для диагностики.
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`order.placed(${orderId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: OrderWorkflowEvents.PLACED,
  context: { subscriberId: "order-placed-notification" },
}
