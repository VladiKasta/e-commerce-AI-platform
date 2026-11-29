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
 * Письмо «Возврат средств» (этап 6.4, решение №43 в docs/PROGRESS.md).
 *
 * refundPaymentWorkflow эмитирует payment.refunded с payload {id} — id
 * платежа (живая проба 6.4) — на каждый НОВЫЙ refund (на replay успешного
 * refund событие НЕ эмитируется — isReplay-щит workflow). Ключ
 * идемпотентности — id НОВЕЙШЕГО refund: несколько частичных возвратов
 * дают письмо на каждый; повторная доставка события дубля не создает.
 *
 * Содержание: фактическая сумма операции + refunded_total/total из
 * summary заказа — различаются частичный и полный возврат. Для COD
 * возврат — ручная финансовая операция (деньги возвращаются покупателю
 * вне системы): письмо не утверждает автоматический перевод средств
 * (семантика 6.2). Отмена заказа с оплаченными платежами инициирует
 * авто-возврат ядра → покупатель получает и это письмо.
 */
export default async function paymentRefunded({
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
        `payment.refunded(${paymentId}): платеж не найден через Query API — уведомление не создано`
      )
      return
    }
    const { payment, order } = context
    const latestRefund = payment.refunds[0]
    if (!latestRefund) {
      return
    }
    if (!order?.email) {
      return
    }

    await createNotification(logger, container, {
      to: order.email,
      channel: "email",
      template: "payment-refunded",
      data: {
        display_id: order.display_id,
        currency_code: payment.currency_code || order.currency_code,
        amount: latestRefund.amount,
        refunded_total: order.refunded_total || latestRefund.amount,
        // База «возвращено X из Y» — полученная оплата (стабильна);
        // order.total после возврата уменьшается кредит-линиями.
        paid_total: order.paid_total || latestRefund.amount,
        cod: payment.provider_id === "pp_cod_cash",
      },
      trigger_type: PaymentEvents.REFUNDED,
      resource_id: order.id,
      resource_type: "order",
      idempotency_key: idempotencyKey("payment-refunded", latestRefund.id),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`payment.refunded(${paymentId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: PaymentEvents.REFUNDED,
  context: { subscriberId: "payment-refunded-notification" },
}
