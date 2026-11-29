import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import {
  ContainerRegistrationKeys,
  PaymentEvents,
} from "@medusajs/framework/utils"
import {
  createNotification,
  fetchPaymentNotificationContext,
  idempotencyKey,
  notificationsEnabled,
} from "../utils/notifications"

/**
 * Письмо «Оплата получена» (этап 6.4, решение №43 в docs/PROGRESS.md).
 *
 * capturePaymentWorkflow эмитирует payment.captured с payload {id} — id
 * ПЛАТЕЖА (живая проба 6.4) — НА КАЖДЫЙ запрос capture, включая no-op
 * повтор после полного. Идемпотентность поэтому строится по конкретной
 * бизнес-операции: ключ = id НОВЕЙШЕГО capture (резолвится Query API):
 *  - несколько частичных capture → разные capture.id → письмо на каждый;
 *  - no-op повторный capture → новейший capture тот же → ключ совпадает
 *    с уже доставленным → модуль пропускает (штатная идемпотентность).
 *
 * Письмо отправляется только после подтвержденного capture: техническая
 * авторизация (COD/authorized ≠ captured) письмом не сопровождается. Суммы
 * берутся из данных платежа и заказа: при частичном capture письмо НЕ
 * утверждает полную оплату (paid_total/total из summary).
 *
 * Платеж без заказа (например, mark-as-paid на коллекции открытой корзины,
 * upstream-особенность 6.1) письма не создает — получателя нет.
 */
export default async function paymentCaptured({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!notificationsEnabled()) {
    return
  }
  const paymentId = event.data?.id
  if (!paymentId) {
    return
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  try {
    const context = await fetchPaymentNotificationContext(container, paymentId)
    if (!context) {
      logger.warn(
        `payment.captured(${paymentId}): платеж не найден через Query API — уведомление не создано`
      )
      return
    }
    const { payment, order } = context
    const latestCapture = payment.captures[0]
    if (!latestCapture) {
      // Практически недостижимо (событие эмитируется после capture), но
      // безопасно пропустить без письма, чем отправить бессодержательное.
      return
    }
    if (!order?.email) {
      // Платеж не связан с заказом или у заказа нет email — получателя нет.
      return
    }

    await createNotification(logger, container, {
      to: order.email,
      channel: "email",
      template: "payment-captured",
      data: {
        display_id: order.display_id,
        currency_code: payment.currency_code || order.currency_code,
        amount: latestCapture.amount,
        paid_total: order.paid_total || latestCapture.amount,
        total: order.total || latestCapture.amount,
        cod: payment.provider_id === "pp_cod_cash",
      },
      trigger_type: PaymentEvents.CAPTURED,
      resource_id: order.id,
      resource_type: "order",
      // Ключ по конкретному capture — не по payment_id (иначе потеря
      // частичных capture) и не по order_id (см. решение №43).
      idempotency_key: idempotencyKey("payment-captured", latestCapture.id),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`payment.captured(${paymentId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: PaymentEvents.CAPTURED,
  context: { subscriberId: "payment-captured-notification" },
}
