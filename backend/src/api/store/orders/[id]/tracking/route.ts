import type {
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import type {
  OrderFulfillmentPublicStatus,
  OrderTrackingFulfillment,
  OrderTrackingItem,
  OrderTrackingLabel,
  OrderTrackingResponse,
} from "../../../../../types/order-tracking"

/**
 * GET /store/orders/:id/tracking — безопасное получение покупателем
 * информации об отгрузках и отслеживании заказа (этап 6.4.1, решение №44
 * в docs/PROGRESS.md).
 *
 * Почему собственный маршрут: allowlist Store API 2.23 не пропускает
 * вложенные поля отгрузок (labels/items — проверено живой пробой по 8
 * синтаксисам fields), а само relation fulfillments раскрывается с
 * избыточными внутренними полями (data провайдера, location_id,
 * marked_shipped_by/created_by, metadata). Маршрут read-only, данные —
 * штатный Query API (entity order → fulfillments через link
 * order_fulfillment), Medusa остается единственным источником данных
 * об отгрузках.
 *
 * Доступ — guard заказов 5.2.1 (ensureOrderAccess в src/api/middlewares.ts,
 * matcher этого маршрута): владелец по JWT/сессии, гостевой заказ — по
 * proof `x-cart-id`; отказы — контролируемый 404, знание fulfillment_id
 * права не дает, cart_id в URL не передается. Заказ без отгрузок — 200
 * с пустым списком (право уже проверено).
 *
 * Возвращаются только разрешенные покупателю поля: трек-номера и ссылки
 * отслеживания (labels), товары конкретной отгрузки с отправленными
 * количествами, метки времени и производный статус. Не возвращаются
 * внутренние данные провайдера, label_url, себестоимость и служебные
 * поля. tracking_url допускается только с протоколом http/https (иначе
 * null, без падения ответа); серверных запросов по ссылке не выполняется.
 */

const QUERY_FIELDS = [
  "id",
  "fulfillments.id",
  "fulfillments.created_at",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  "fulfillments.requires_shipping",
  "fulfillments.items.line_item_id",
  "fulfillments.items.title",
  "fulfillments.items.sku",
  "fulfillments.items.quantity",
  "fulfillments.labels.tracking_number",
  "fulfillments.labels.tracking_url",
  "items.id",
  "items.title",
  "items.product_title",
  "items.variant_title",
]

type QueryRow = Record<string, unknown>

type QueryGraph = {
  graph: (input: {
    entity: string
    fields: string[]
    filters?: Record<string, unknown>
  }) => Promise<{ data: QueryRow[] }>
}

/**
 * Число из ответа Query API: количества приходят объектами BigNumber
 * (находка 6.4 — toJSON()/valueOf() отдают числовое значение).
 */
function toQuantity(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value
  }
  if (value !== null && typeof value === "object") {
    const candidate = value as {
      toJSON?: () => unknown
      value?: unknown
      valueOf?: () => unknown
    }
    for (const raw of [
      typeof candidate.toJSON === "function"
        ? candidate.toJSON()
        : undefined,
      candidate.value,
      typeof candidate.valueOf === "function"
        ? candidate.valueOf()
        : undefined,
    ]) {
      if (typeof raw === "number" && Number.isFinite(raw)) {
        return raw
      }
      if (typeof raw === "string") {
        const parsed = Number(raw)
        if (Number.isFinite(parsed)) {
          return parsed
        }
      }
    }
  }
  return 0
}

function toDateString(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString()
  }
  return typeof value === "string" && value.length > 0 ? value : null
}

function toText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

/** Ссылка отслеживания: только http/https, без серверных запросов к ней. */
function toTrackingUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) {
    return null
  }
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null
  } catch {
    return null
  }
}

/**
 * Публичный статус отгрузки — производный от штатных меток времени
 * Medusa (поля status у fulfillment в 2.23 нет): семантика совпадает
 * с Medusa Admin dashboard и словарем order.fulfillment_status.
 */
function publicStatus(fulfillment: QueryRow): OrderFulfillmentPublicStatus {
  if (fulfillment.canceled_at != null) {
    return "canceled"
  }
  if (fulfillment.delivered_at != null) {
    return "delivered"
  }
  if (fulfillment.shipped_at != null) {
    return "shipped"
  }
  return "fulfilled"
}

function mapFulfillment(
  fulfillment: QueryRow,
  orderItems: Map<string, string>
): OrderTrackingFulfillment {
  const labels: OrderTrackingLabel[] = (
    (fulfillment.labels as QueryRow[] | null) ?? []
  )
    .map((label) => ({
      tracking_number: toText(label.tracking_number) ?? "",
      tracking_url: toTrackingUrl(label.tracking_url),
    }))
    .filter((label) => label.tracking_number.length > 0)

  const items: OrderTrackingItem[] = (
    (fulfillment.items as QueryRow[] | null) ?? []
  ).map((item) => {
    const lineItemId = toText(item.line_item_id)
    // Заголовок позиции заказа — источник правды для покупателя (title
    // элемента отгрузки у ядра — заголовок варианта, живая проба 6.4.1);
    // тот же прием, что в подписчиках 6.4 (utils/notifications.ts).
    return {
      line_item_id: lineItemId,
      title:
        (lineItemId != null ? orderItems.get(lineItemId) : undefined) ??
        toText(item.title) ??
        "Товар",
      sku: toText(item.sku),
      quantity: toQuantity(item.quantity),
    }
  })

  return {
    id: String(fulfillment.id),
    status: publicStatus(fulfillment),
    created_at: toDateString(fulfillment.created_at),
    packed_at: toDateString(fulfillment.packed_at),
    shipped_at: toDateString(fulfillment.shipped_at),
    delivered_at: toDateString(fulfillment.delivered_at),
    canceled_at: toDateString(fulfillment.canceled_at),
    requires_shipping: fulfillment.requires_shipping === true,
    items,
    labels,
  }
}

export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<OrderTrackingResponse>
): Promise<void> {
  const orderId = req.params.id
  if (typeof orderId !== "string" || orderId.length === 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order with id: ${orderId} was not found`
    )
  }

  // Право уже проверено middleware 5.2.1 (ensureOrderAccess); здесь
  // только чтение данных отгрузок штатным Query API.
  const query = req.scope.resolve<QueryGraph>(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({
    entity: "order",
    fields: QUERY_FIELDS,
    // Тот же фильтр, что у штатного GET /store/orders/:id (контракт
    // идентичен: draft-заказы недоступны покупателю).
    filters: { id: orderId, is_draft_order: false },
  })
  const order = data[0]
  if (!order) {
    // Не должен случаться после guard-а; контракт отказа — тот же 404.
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order with id: ${orderId} was not found`
    )
  }

  const orderItems = new Map<string, string>(
    ((order.items as QueryRow[] | null) ?? []).map((item) => [
      String(item.id),
      String(item.title ?? item.product_title ?? item.variant_title ?? "Товар"),
    ])
  )

  const fulfillments = (
    (order.fulfillments as QueryRow[] | null) ?? []
  )
    .map((fulfillment) => mapFulfillment(fulfillment, orderItems))
    // Детерминированный порядок: хронологический (в запросе он не
    // гарантирован контрактом Query API), при равенстве дат — по id.
    .sort(
      (a, b) =>
        (a.created_at ?? "").localeCompare(b.created_at ?? "") ||
        a.id.localeCompare(b.id)
    )

  res.json({
    order_id: String(order.id),
    fulfillments,
  })
}

