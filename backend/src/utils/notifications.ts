import { TEMPLATE_NAMES } from "../modules/notification-smtp/providers/smtp/templates"
import { deliverNotification } from "./notification-delivery"
import { notificationErrorCode } from "./notification-error"
import { createHash } from "node:crypto"
import type { Logger, NotificationTypes } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Общий слой подписчиков уведомлений (этап 5.2.3; расширен этапом 6.4 —
 * резолверы данных заказа/платежа/отгрузки для транзакционных писем,
 * решение №43 в docs/PROGRESS.md).
 *
 * Тонкие подписчики событий (auth.password_reset, order.transfer_requested,
 * order.placed, order.canceled, payment.captured, payment.refunded,
 * shipment.created, delivery.created) собирают CreateNotificationDTO и
 * отдают их штатному Notification Module — официальный паттерн Medusa для
 * доставки email. Собственной рассылки/очереди/Event Bus здесь нет.
 *
 * Правила безопасности (решение №39, №43 в docs/PROGRESS.md):
 *  - NOTIFICATION_ENABLED=false полностью выключает создание уведомлений;
 *  - ошибки создания НЕ бросаются наружу (как у штатного configurable-
 *    notifications ядра): сбой SMTP не ломает штатные сценарии — запрос
 *    complete/capture/refund отвечает своим обычным кодом, notification
 *    остается в статусе FAILURE и подхватывается job-ом notification-retry;
 *  - токены и адреса получателей не логируются (в лог — только шаблон и
 *    текст ошибки);
 *  - получатель — только email заказа из серверных данных (Query API).
 */

type MedusaContainer = { resolve: <T>(key: string) => T }

export function notificationsEnabled(): boolean {
  return process.env.NOTIFICATION_ENABLED !== "false"
}

/** Стабильный идемпотентный ключ: SHA-256 по уникальной части токена. */
export function idempotencyKey(prefix: string, secret: string): string {
  return `${prefix}:${createHash("sha256").update(secret).digest("hex")}`
}

/**
 * Создание уведомления через штатный Notification Module.
 * Ошибки логируются, но не бросаются (см. выше).
 *
 * Принимает и массив DTO (этап 6.5): подписчики payment.captured/refunded
 * создают по одному уведомлению на каждую фактическую операцию (capture/
 * refund) с idempotency_key конкретной операции — штатная идемпотентность
 * модуля пропускает уже доставленные строки, поэтому повторная эмиссия
 * события и no-op операции дублей не создают (один вызов вместо N).
 */
export async function createNotification(
  logger: Logger,
  container: MedusaContainer,
  input:
    | NotificationTypes.CreateNotificationDTO
    | NotificationTypes.CreateNotificationDTO[]
): Promise<void> {
  if (!notificationsEnabled()) {
    return
  }
  const entries = Array.isArray(input) ? input : [input]
  try {
    for (const entry of entries) await deliverNotification(container, entry)
  } catch (error) {
    const message = notificationErrorCode(error)
    const templates = [...new Set(entries.map((entry) => TEMPLATE_NAMES.includes(entry.template ?? "") ? entry.template : "unknown"))].join(", ")
    logger.error(
      `Не удалось создать уведомление (шаблон ${templates}): ${message}`
    )
  }
}

// ── Резолверы данных транзакционных писем (этап 6.4) ────────────────────────
//
// Все данные собираются штатным Query API. Payload событий несет минимум
// идентификаторов (аудит 6.4: order.placed {id}, payment.captured {id} — id
// ПЛАТЕЖА, shipment.created {id} — id fulfillment), поэтому подписчики
// резолвят контекст запросами к модулю и link-ам ядра:
//  - order_payment_collection — тот же entry point использует сам
//    capturePaymentWorkflow ядра;
//  - order_fulfillment — link отгрузки к заказу;
//  - payment.captures / payment.refunds — поля, которые запрашивают
//    capture/refund workflows ядра.
// Формы ответов гарантированы запрошенными fields (образец — подписчик
// order-transfer-requested: локальные типы вместо неточных штатных).

type QueryGraph = {
  graph: (input: {
    entity: string
    fields: string[]
    filters?: Record<string, unknown>
  }) => Promise<{ data: Array<Record<string, unknown>> }>
}

function resolveQuery(container: MedusaContainer): QueryGraph {
  return container.resolve<QueryGraph>(ContainerRegistrationKeys.QUERY)
}

/**
 * Число из ответа Query API: Medusa возвращает денежные суммы и количества
 * как объекты BigNumber (живая проба 6.4: у экземпляра нет публичного
 * .value, числовое значение отдают toJSON()/valueOf(); toString —
 * «390.00000000»), иногда — number/string/{value,precision}. null, если
 * числового значения нет.
 */
function toNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === "string") {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  if (value !== null && typeof value === "object") {
    const candidate = value as {
      toJSON?: () => unknown
      value?: unknown
      valueOf?: () => unknown
    }
    if (typeof candidate.toJSON === "function") {
      // Medusa BigNumber.toJSON() → число (с округлением epsilon).
      const parsed = Number(candidate.toJSON())
      if (Number.isFinite(parsed)) {
        return parsed
      }
    }
    if (typeof candidate.value === "string" || typeof candidate.value === "number") {
      const parsed = Number(candidate.value)
      if (Number.isFinite(parsed)) {
        return parsed
      }
    }
    const coerced = Number(candidate.valueOf?.())
    if (Number.isFinite(coerced)) {
      return coerced
    }
  }
  return null
}

/** Число с fallback 0 (для сумм, отсутствие которых не должно ронять письмо). */
function toNumberOrZero(value: unknown): number {
  return toNumber(value) ?? 0
}

/** Позиция заказа в email-уведомлениях. */
export type NotificationOrderItem = {
  id: string
  title: string
  quantity: number
  unit_price: number | null
}

export type NotificationOrder = {
  id: string
  display_id: string
  email: string | null
  currency_code: string
  item_subtotal: number
  shipping_total: number
  discount_total: number
  tax_total: number
  total: number
  paid_total: number
  refunded_total: number
  items: NotificationOrderItem[]
  shipping_methods: Array<{ name: string | null }>
  payment_collections: Array<{
    status: string
    captured_amount: number | null
    payment_sessions: Array<{ provider_id: string; status: string }>
  }>
}

const ORDER_NOTIFICATION_FIELDS = [
  "id",
  "display_id",
  "email",
  "currency_code",
  "item_subtotal",
  "shipping_total",
  "discount_total",
  "tax_total",
  "total",
  "summary.paid_total",
  "summary.refunded_total",
  "items.id",
  "items.title",
  "items.product_title",
  "items.variant_title",
  "items.quantity",
  "items.unit_price",
  "shipping_methods.name",
  "payment_collections.status",
  "payment_collections.captured_amount",
  "payment_collections.payment_sessions.provider_id",
  "payment_collections.payment_sessions.status",
]

/** Заказ для уведомления: null, если заказ не найден. */
export async function fetchNotificationOrder(
  container: MedusaContainer,
  orderId: string
): Promise<NotificationOrder | null> {
  const { data } = await resolveQuery(container).graph({
    entity: "order",
    fields: ORDER_NOTIFICATION_FIELDS,
    filters: { id: orderId },
  })
  const order = data[0]
  if (!order) {
    return null
  }
  return {
    id: String(order.id),
    display_id: String(order.display_id ?? ""),
    email: (order.email as string | null) || null,
    currency_code: String(order.currency_code ?? ""),
    item_subtotal: toNumberOrZero(order.item_subtotal),
    shipping_total: toNumberOrZero(order.shipping_total),
    discount_total: toNumberOrZero(order.discount_total),
    tax_total: toNumberOrZero(order.tax_total),
    total: toNumberOrZero(order.total),
    paid_total: toNumberOrZero(
      (order.summary as { paid_total?: unknown } | null)?.paid_total
    ),
    refunded_total: toNumberOrZero(
      (order.summary as { refunded_total?: unknown } | null)?.refunded_total
    ),
    items: (
      (order.items as Array<Record<string, unknown>> | null) ?? []
    ).map((item) => ({
      id: String(item.id),
      title: String(
        item.title ?? item.product_title ?? item.variant_title ?? "Товар"
      ),
      quantity: toNumberOrZero(item.quantity),
      unit_price: toNumber(item.unit_price),
    })),
    shipping_methods: (
      (order.shipping_methods as Array<{ name: string | null }> | null) ?? []
    ).map((method) => ({ name: method.name ?? null })),
    payment_collections: (
      (order.payment_collections as Array<Record<string, unknown>> | null) ??
      []
    ).map((collection) => ({
      status: String(collection.status ?? ""),
      captured_amount: toNumber(collection.captured_amount),
      payment_sessions: (
        (collection.payment_sessions as Array<Record<string, unknown>> | null) ??
        []
      ).map((session) => ({
        provider_id: String(session.provider_id ?? ""),
        status: String(session.status ?? ""),
      })),
    })),
  }
}

/** Человекочитаемое название способа оплаты (расширяемо реальными провайдерами). */
export function paymentMethodLabel(providerId: string): string {
  if (providerId === "pp_cod_cash") {
    return "Оплата при получении (наличными)"
  }
  if (providerId === "pp_demo_online") {
    return "Онлайн-оплата (тестовый способ)"
  }
  return providerId
}

/**
 * Фраза о фактическом статусе оплаты на момент оформления заказа
 * (семантика 6.1/6.2: техническая авторизация ≠ получение денег).
 * Канонический payment_status — вычисляемая агрегация getOrderDetailWorkflow;
 * для письма достаточно truthful-фразы из данных коллекций.
 */
export function paymentStatusNote(order: NotificationOrder): string {
  const sessions = order.payment_collections.flatMap(
    (collection) => collection.payment_sessions
  )
  const providers = [
    ...new Set(sessions.map((session) => session.provider_id)),
  ]
  const isCod = providers.includes("pp_cod_cash")
  const captured = order.payment_collections.some(
    (collection) => (collection.captured_amount ?? 0) > 0
  )
  const hasPending = sessions.some(
    (session) => session.status === "pending_authorization"
  )
  const awaitingCollection = order.payment_collections.some(
    (collection) => collection.status === "awaiting"
  )

  if (hasPending || awaitingCollection) {
    return "Заказ ожидает подтверждения оплаты."
  }
  if (captured) {
    return "Оплата заказа частично получена."
  }
  if (isCod) {
    return "Оплата при получении: оплата будет принята при вручении заказа."
  }
  if (sessions.length > 0) {
    return "Платеж авторизован; списание средств произойдет позднее (оплата еще не получена)."
  }
  return "Способ оплаты не определен."
}

/** Платеж + заказ для писем capture/refund. */
export type PaymentNotificationContext = {
  payment: {
    id: string
    provider_id: string
    currency_code: string
    payment_collection_id: string
    captures: Array<{ id: string; amount: number; created_at: string }>
    refunds: Array<{ id: string; amount: number; created_at: string }>
  }
  order: {
    id: string
    display_id: string
    email: string | null
    currency_code: string
    total: number
    paid_total: number
    refunded_total: number
  } | null
}

/**
 * Контекст письма о платежной операции: платеж (со всеми captures/refunds)
 * и заказ через link `order_payment_collection`. Заказ может отсутствовать
 * (платеж без заказа, например mark-as-paid на коллекции открытой корзины) —
 * тогда уведомление не отправляется (нет получателя).
 */
export async function fetchPaymentNotificationContext(
  container: MedusaContainer,
  paymentId: string
): Promise<PaymentNotificationContext | null> {
  const query = resolveQuery(container)
  const { data } = await query.graph({
    entity: "payment",
    fields: [
      "id",
      "provider_id",
      "currency_code",
      "payment_collection_id",
      "captures.id",
      "captures.amount",
      "captures.created_at",
      "refunds.id",
      "refunds.amount",
      "refunds.created_at",
    ],
    filters: { id: paymentId },
  })
  const payment = data[0]
  if (!payment) {
    return null
  }

  const { data: orderRows } = await query.graph({
    entity: "order_payment_collection",
    fields: [
      "order.id",
      "order.display_id",
      "order.email",
      "order.currency_code",
      "order.total",
      "order.summary.paid_total",
      "order.summary.refunded_total",
    ],
    filters: {
      payment_collection_id: String(payment.payment_collection_id),
    },
  })
  const orderRow = orderRows[0]?.order as Record<string, unknown> | undefined

  return {
    payment: {
      id: String(payment.id),
      provider_id: String(payment.provider_id ?? ""),
      currency_code: String(payment.currency_code ?? ""),
      payment_collection_id: String(payment.payment_collection_id ?? ""),
      captures: (
        (payment.captures as Array<Record<string, unknown>> | null) ?? []
      )
        .map((capture) => ({
          id: String(capture.id),
          amount: toNumberOrZero(capture.amount),
          created_at: String(capture.created_at ?? ""),
        }))
        .sort(
          (a, b) =>
            b.created_at.localeCompare(a.created_at) ||
            b.id.localeCompare(a.id)
        ),
      refunds: ((payment.refunds as Array<Record<string, unknown>> | null) ?? [])
        .map((refund) => ({
          id: String(refund.id),
          amount: toNumberOrZero(refund.amount),
          created_at: String(refund.created_at ?? ""),
        }))
        .sort(
          (a, b) =>
            b.created_at.localeCompare(a.created_at) ||
            b.id.localeCompare(a.id)
        ),
    },
    order: orderRow
      ? {
          id: String(orderRow.id),
          display_id: String(orderRow.display_id ?? ""),
          email: (orderRow.email as string | null) || null,
          currency_code: String(orderRow.currency_code ?? ""),
          total: toNumberOrZero(orderRow.total),
          paid_total: toNumberOrZero(
            (orderRow.summary as { paid_total?: unknown } | null)?.paid_total
          ),
          refunded_total: toNumberOrZero(
            (orderRow.summary as { refunded_total?: unknown } | null)
              ?.refunded_total
          ),
        }
      : null,
  }
}

/** Отгрузка + заказ для писем отправки/доставки. */
export type FulfillmentNotificationContext = {
  order: {
    id: string
    display_id: string
    email: string | null
    currency_code: string
    items: Array<{ id: string; title: string; quantity: number }>
  }
  fulfillment: {
    id: string
    items: Array<{ title: string; quantity: number }>
    tracking_number: string | null
    tracking_url: string | null
  }
}

/**
 * Контекст письма об отгрузке: заказ через link `order_fulfillment`, товары
 * конкретной отгрузки (fulfillment.items → названия позиций заказа по
 * line_item_id), трек-номер/ссылка из labels. Отгрузка без заказа —
 * уведомление не отправляется.
 */
export async function fetchFulfillmentNotificationContext(
  container: MedusaContainer,
  fulfillmentId: string
): Promise<FulfillmentNotificationContext | null> {
  const query = resolveQuery(container)
  const { data: linkRows } = await query.graph({
    entity: "order_fulfillment",
    fields: ["order_id"],
    filters: { fulfillment_id: fulfillmentId },
  })
  const orderId = (linkRows[0] as { order_id?: string } | undefined)?.order_id
  if (!orderId) {
    return null
  }

  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "email",
      "currency_code",
      "items.id",
      "items.title",
      "items.product_title",
      "items.variant_title",
      "items.quantity",
      "fulfillments.id",
      "fulfillments.items.line_item_id",
      "fulfillments.items.quantity",
      "fulfillments.labels.tracking_number",
      "fulfillments.labels.tracking_url",
    ],
    filters: { id: orderId },
  })
  const order = data[0]
  if (!order) {
    return null
  }

  const orderItems = (
    (order.items as Array<Record<string, unknown>> | null) ?? []
  ).map((item) => ({
    id: String(item.id),
    title: String(
      item.title ?? item.product_title ?? item.variant_title ?? "Товар"
    ),
    quantity: toNumberOrZero(item.quantity),
  }))
  const titleByLineItemId = new Map(orderItems.map((item) => [item.id, item]))

  const fulfillments = (order.fulfillments as Array<Record<string, unknown>> | null) ?? []
  const fulfillment = fulfillments.find(
    (candidate) => String(candidate.id) === fulfillmentId
  )
  if (!fulfillment) {
    return null
  }

  const labels =
    (fulfillment.labels as Array<Record<string, unknown>> | null) ?? []
  const items = (
    (fulfillment.items as Array<Record<string, unknown>> | null) ?? []
  ).map((item) => ({
    title:
      titleByLineItemId.get(String(item.line_item_id))?.title ?? "Товар",
    quantity: toNumberOrZero(item.quantity),
  }))

  return {
    order: {
      id: String(order.id),
      display_id: String(order.display_id ?? ""),
      email: (order.email as string | null) || null,
      currency_code: String(order.currency_code ?? ""),
      items: orderItems,
    },
    fulfillment: {
      id: fulfillmentId,
      items,
      tracking_number: (labels[0]?.tracking_number as string | null) || null,
      tracking_url: (labels[0]?.tracking_url as string | null) || null,
    },
  }
}
