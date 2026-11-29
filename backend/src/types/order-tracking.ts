/**
 * Контракт `GET /store/orders/:id/tracking` (этап 6.4.1, решение №44
 * в docs/PROGRESS.md) — минимальный read-only маршрут отслеживания
 * отгрузок для витрины: Store API 2.23 не раскрывает вложенные поля
 * fulfillments (labels/items) allowlist-ом ядра, а само relation
 * раскрывается с избыточными внутренними полями.
 *
 * Возвращаются только необходимые покупателю данные; Medusa остается
 * единственным источником данных об отгрузках (Query API, link
 * order_fulfillment).
 */

/** Трек-номер и ссылка отслеживания (labels отгрузки; может быть несколько). */
export type OrderTrackingLabel = {
  tracking_number: string
  /** Только http/https; иные протоколы отбрасываются (null), см. маршрут. */
  tracking_url: string | null
}

/** Товар конкретной отгрузки и отправленное количество. */
export type OrderTrackingItem = {
  /** Позиция заказа (для сопоставления с GET /store/orders/:id). */
  line_item_id: string | null
  title: string
  sku: string | null
  quantity: number
}

/**
 * Публичный статус отгрузки — производный от фактических штатных полей
 * Medusa (поля status у fulfillment в 2.23 нет): canceled_at → canceled;
 * delivered_at → delivered; shipped_at → shipped; иначе → fulfilled
 * (создана/собрана). Словарь совпадает со штатным order.fulfillment_status.
 */
export type OrderFulfillmentPublicStatus =
  | "fulfilled"
  | "shipped"
  | "delivered"
  | "canceled"

export type OrderTrackingFulfillment = {
  id: string
  status: OrderFulfillmentPublicStatus
  created_at: string | null
  packed_at: string | null
  shipped_at: string | null
  delivered_at: string | null
  canceled_at: string | null
  requires_shipping: boolean
  items: OrderTrackingItem[]
  labels: OrderTrackingLabel[]
}

export type OrderTrackingResponse = {
  order_id: string
  fulfillments: OrderTrackingFulfillment[]
}
