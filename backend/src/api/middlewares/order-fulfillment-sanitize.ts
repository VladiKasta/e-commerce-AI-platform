import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"

/**
 * Санитизация relation `fulfillments` в ответах ШТАТНЫХ Store API заказа
 * — этап 6.5, закрывает находку повторного аудита 6.4.1 (№2 в PROGRESS.md).
 *
 * Проблема: allowlist Store API 2.23 допускает relation `fulfillments`
 * (`fields=+fulfillments` на GET /store/orders/:id и GET /store/orders),
 * но состав полей самой отгрузки НЕ фильтруется ядром — живая проба
 * 6.5 подтвердила, что покупатель получает внутренние поля: `data`
 * (произвольные данные провайдера доставки — с внешним провайдером могут
 * содержать учетные данные/внутренние ссылки), `location_id`,
 * `created_by`/`marked_shipped_by` (id администраторов), `provider_id`,
 * `shipping_option_id`, `delivery_address_id`, `metadata`, `deleted_at`.
 * Ограничить состав полей relation средствами Store API нельзя — allowlist
 * зашит в ядре; ядро не изменяется (правила проекта).
 *
 * Минимальное поддерживаемое ограничение — middleware на штатных
 * маршрутах (тот же контракт, что guards 4.5/5.2.1/5.3.1), оборачивающий
 * res.json и вырезающий из каждого fulfillment все поля, кроме
 * разрешенных покупателю (allowlist — будущие внутренние поля ядра
 * скрываются автоматически):
 *   id, created_at, packed_at, shipped_at, delivered_at, canceled_at,
 *   requires_shipping.
 * Совпадает с набором дат/статусов, которые витрина реально использует
 * (трек-номера и товары отгрузок покупателю доставляет собственный
 * маршрут GET /store/orders/:id/tracking 6.4.1 — его контракт не меняется).
 *
 * Санитизация не может уронить ответ: любые ошибки молча пропускаются,
 * тело передается в res.json неизменным. На ответы без fulfillments
 * (включая ошибки и другие ресурсы) не влияет.
 */

/** Поля отгрузки, разрешенные покупателю (allowlist, этап 6.4.1/6.5). */
const CUSTOMER_VISIBLE_FULFILLMENT_FIELDS = new Set([
  "id",
  "created_at",
  "packed_at",
  "shipped_at",
  "delivered_at",
  "canceled_at",
  "requires_shipping",
])

type MaybeFulfillments = { fulfillments?: unknown } | null | undefined

function sanitizeFulfillments(value: unknown): void {
  if (!Array.isArray(value)) {
    return
  }
  for (const fulfillment of value) {
    if (fulfillment === null || typeof fulfillment !== "object") {
      continue
    }
    for (const key of Object.keys(fulfillment)) {
      if (!CUSTOMER_VISIBLE_FULFILLMENT_FIELDS.has(key)) {
        delete (fulfillment as Record<string, unknown>)[key]
      }
    }
  }
}

function sanitizeBody(body: unknown): void {
  if (body === null || typeof body !== "object") {
    return
  }
  const root = body as { order?: MaybeFulfillments; orders?: MaybeFulfillments[] }
  if (root.order) {
    sanitizeFulfillments(root.order.fulfillments)
  }
  if (Array.isArray(root.orders)) {
    for (const order of root.orders) {
      if (order) {
        sanitizeFulfillments(order.fulfillments)
      }
    }
  }
}

/**
 * Оборачивает res.json: перед отправкой клиенту из relation `fulfillments`
 * удаляются все поля, кроме разрешенных покупателю.
 */
export function sanitizeStoreOrderFulfillments(
  _req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  const originalJson = res.json.bind(res)
  res.json = ((body: unknown) => {
    try {
      sanitizeBody(body)
    } catch {
      // Санитизация отказоустойчива: ответ отправляется в любом виде.
    }
    return originalJson(body)
  }) as typeof res.json
  next()
}
