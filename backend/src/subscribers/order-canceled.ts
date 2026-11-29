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
} from "../utils/notifications"

/**
 * Письмо «Заказ отменен» (этап 6.4, решение №43 в docs/PROGRESS.md).
 *
 * cancelOrderWorkflow эмитирует order.canceled с payload {id} (живая проба
 * 6.4). Отмена заказа возвращает оплаченные платежи (refundCapturedPayments
 * ядра) и отменяет неоплаченные: письмо информирует о факте отмены, а о
 * возврате средств покупатель получает отдельное письмо payment.refunded
 * (если возврат был инициирован). had_payments определяется по серверному
 * summary.paid_total — ложных обещаний о возврате нет.
 *
 * Идемпотентность — ключ по id заказа (повторная отмена невозможна, повтор
 * доставки события дубля не создает).
 */
export default async function orderCanceled({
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
        `order.canceled(${orderId}): заказ не найден через Query API — уведомление не создано`
      )
      return
    }
    if (!order.email) {
      return
    }

    await createNotification(logger, container, {
      to: order.email,
      channel: "email",
      template: "order-canceled",
      data: {
        display_id: order.display_id,
        currency_code: order.currency_code,
        total: order.total,
        had_payments: order.paid_total > 0,
      },
      trigger_type: OrderWorkflowEvents.CANCELED,
      resource_id: orderId,
      resource_type: "order",
      idempotency_key: idempotencyKey("order-canceled", orderId),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`order.canceled(${orderId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: OrderWorkflowEvents.CANCELED,
  context: { subscriberId: "order-canceled-notification" },
}
