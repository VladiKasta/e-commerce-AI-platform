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
 * Письмо «Оплата получена» (этап 6.4, решение №43 в docs/PROGRESS.md;
 * идемпотентность пересмотрена этапом 6.5).
 *
 * capturePaymentWorkflow эмитирует payment.captured с payload {id} — id
 * ПЛАТЕЖА (живая проба 6.4) — НА КАЖДЫЙ запрос capture, включая no-op
 * повтор после полного. Идемпотентность строится по конкретной
 * бизнес-операции: ключ = id capture.
 *
 * Payload НЕ несет id capture, поэтому подписчик не может узнать, о какой
 * именно операции событие. Дефект 6.4 (воспроизведен живой пробой 29.11.2026,
 * PROGRESS.md): при двух capture до обработки первого события подписчик
 * резолвит «новейший» capture и строит ключ по нему — письмо о первом
 * capture ПОТЕРЯНО (probe: 2 capture 460+920 ₽ подряд → 1 письмо о 920).
 * Обратный порядок и конкурентная обработка дают ту же потерю.
 *
 * Минимальное исправление (штатный Notification Module + idempotency_key
 * конкретной операции, без собственной очереди/таблицы): подписчик создает
 * уведомление для КАЖДОГО capture платежа — ключ по capture.id, один вызов
 * createNotifications массивом. Уже доставленные письма модуль пропускает
 * (штатная идемпотентность), поэтому:
 *  - несколько частичных capture → письмо на каждый (в т.ч. «опережающий»
 *    capture, чье событие обработано после коммита следующего);
 *  - no-op повторный capture / повторная эмиссия → дублей нет;
 *  - порядок обработки событий (прямой/обратный/конкурентный) не влияет
 *    на состав писем: каждая операция получает свое.
 *
 * Сумма «оплачено на момент операции» — префиксная сумма captures этого
 * платежа в порядке возрастания (у заказа один платеж — совпадает с
 * траекторией summary.paid_total; не зависит от порядка обработки).
 *
 * Письмо отправляется только после подтвержденного capture: техническая
 * авторизация (COD/authorized ≠ captured) письмом не сопровождается. При
 * частичном capture письмо НЕ утверждает полную оплату.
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
    if (!payment.captures.length) {
      // Практически недостижимо (событие эмитируется после capture), но
      // безопасно пропустить без письма, чем отправить бессодержательное.
      return
    }
    if (!order?.email) {
      // Платеж не связан с заказом или у заказа нет email — получателя нет.
      return
    }

    // Возрастание created_at: резолвер возвращает captures по убыванию.
    const capturesAsc = [...payment.captures].reverse()
    let cumulativePaid = 0
    const notifications = capturesAsc.map((capture) => {
      cumulativePaid += capture.amount
      return {
        to: order.email!,
        channel: "email" as const,
        template: "payment-captured",
        data: {
          display_id: order.display_id,
          currency_code: payment.currency_code || order.currency_code,
          amount: capture.amount,
          // Оплачено к моменту ЭТОГО capture — детерминированно и не
          // зависит от того, какое событие и в каком порядке обрабатывается.
          paid_total: cumulativePaid,
          total: order.total || cumulativePaid,
          cod: payment.provider_id === "pp_cod_cash",
        },
        trigger_type: PaymentEvents.CAPTURED,
        resource_id: order.id,
        resource_type: "order",
        // Ключ по конкретному capture — не по payment_id (иначе потеря
        // частичных capture) и не по order_id (см. решение №43).
        idempotency_key: idempotencyKey("payment-captured", capture.id),
      }
    })

    await createNotification(logger, container, notifications)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`payment.captured(${paymentId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: PaymentEvents.CAPTURED,
  context: { subscriberId: "payment-captured-notification" },
}
