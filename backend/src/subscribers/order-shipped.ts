import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import {
  ContainerRegistrationKeys,
  FulfillmentWorkflowEvents,
} from "@medusajs/framework/utils"
import {
  createNotification,
  fetchFulfillmentNotificationContext,
  idempotencyKey,
  notificationsEnabled,
} from "../utils/notifications"

/**
 * Письмо «Заказ отправлен» (этап 6.4, решение №43 в docs/PROGRESS.md).
 *
 * createShipmentWorkflow эмитирует shipment.created с payload {id} — id
 * fulfillment (живая проба 6.4). Письмо содержит только товары КОНКРЕТНОЙ
 * отгрузки (fulfillments.items → названия позиций заказа) — при частичной
 * отгрузке не утверждает отправку всего заказа; трек-номер и ссылка
 * отслеживания — из labels fulfillment (Store API их не раскрывает —
 * ограничение allowlist 2.23; письмо — штатный канал доставки трек-номера).
 *
 * no_notification (штатный флаг Admin API «не уведомлять покупателя»)
 * присутствует в payload только когда передан явно; при true письмо
 * не создается.
 *
 * Идемпотентность — ключ по fulfillment_id: несколько отгрузок одного
 * заказа дают по письму, повторная доставка события дубля не создает.
 */
export default async function orderShipped({
  event,
  container,
}: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  if (!notificationsEnabled()) {
    return
  }
  const fulfillmentId = event.data?.id
  if (!fulfillmentId || event.data?.no_notification === true) {
    return
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  try {
    const context = await fetchFulfillmentNotificationContext(
      container,
      fulfillmentId
    )
    if (!context) {
      logger.warn(
        `shipment.created(${fulfillmentId}): отгрузка не связана с заказом — уведомление не создано`
      )
      return
    }
    const { order, fulfillment } = context
    if (!order.email) {
      return
    }

    const totalOrdered = order.items.reduce(
      (sum, item) => sum + item.quantity,
      0
    )
    const shippedQuantity = fulfillment.items.reduce(
      (sum, item) => sum + item.quantity,
      0
    )

    await createNotification(logger, container, {
      to: order.email,
      channel: "email",
      template: "order-shipped",
      data: {
        display_id: order.display_id,
        items: fulfillment.items,
        tracking_number: fulfillment.tracking_number ?? undefined,
        tracking_url: fulfillment.tracking_url ?? undefined,
        partial: shippedQuantity < totalOrdered,
      },
      trigger_type: FulfillmentWorkflowEvents.SHIPMENT_CREATED,
      resource_id: order.id,
      resource_type: "order",
      idempotency_key: idempotencyKey("order-shipped", fulfillmentId),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`shipment.created(${fulfillmentId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: FulfillmentWorkflowEvents.SHIPMENT_CREATED,
  context: { subscriberId: "order-shipped-notification" },
}
