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
 * Письмо «Заказ доставлен» (этап 6.4, решение №43 в docs/PROGRESS.md).
 *
 * markOrderFulfillmentAsDeliveredWorkflow эмитирует delivery.created с
 * payload {id} — id fulfillment (живая проба 6.4; отметка работает и без
 * shipment — «самовывоз вручили»). Письмо сообщает о доставке КОНКРЕТНОЙ
 * отгрузки: при частичной доставке не утверждает доставку всего заказа.
 *
 * no_notification уважается (как у shipment.created); идемпотентность —
 * ключ по fulfillment_id.
 */
export default async function orderDelivered({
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
        `delivery.created(${fulfillmentId}): отгрузка не связана с заказом — уведомление не создано`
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
    const deliveredQuantity = fulfillment.items.reduce(
      (sum, item) => sum + item.quantity,
      0
    )

    await createNotification(logger, container, {
      to: order.email,
      channel: "email",
      template: "order-delivered",
      data: {
        display_id: order.display_id,
        items: fulfillment.items,
        partial: deliveredQuantity < totalOrdered,
      },
      trigger_type: FulfillmentWorkflowEvents.DELIVERY_CREATED,
      resource_id: order.id,
      resource_type: "order",
      idempotency_key: idempotencyKey("order-delivered", fulfillmentId),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`delivery.created(${fulfillmentId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: FulfillmentWorkflowEvents.DELIVERY_CREATED,
  context: { subscriberId: "order-delivered-notification" },
}
