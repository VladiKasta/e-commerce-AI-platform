import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты безопасного получения покупателем данных об
 * отгрузках и отслеживании заказа — этап 6.4.1 (маршрут
 * GET /store/orders/:id/tracking; архитектура — решение №44 в
 * docs/PROGRESS.md).
 *
 * Покрыто:
 * - контракт данных: заказ без отгрузок; одна отгрузка (статус fulfilled,
 *   без трек-номера); несколько частичных отгрузок с товарами и
 *   отправленными количествами каждой; shipment с трек-номером и ссылкой
 *   отслеживания; несколько tracking labels на одну отгрузку; доставленная
 *   отгрузка; отмененная отгрузка;
 * - матрица доступа (переиспользованный guard 5.2.1): владелец по JWT;
 *   посторонний покупатель — 404; анонимный запрос без proof — 404;
 *   гость с корректным proof — 200; гостевой proof закрывается после
 *   transfer accept; proof не открывает заказ зарегистрированного
 *   покупателя.
 *
 * Изоляция: уникальные email/заказы на прогон (spec-641-*); вариант
 * STICKER-PACK — максимальный остаток seed; shipment необратимо списывает
 * stocked_quantity, поэтому остаток, зафиксированный в beforeAll,
 * восстанавливается в afterAll штатным Admin API (побочный эффект —
 * тестовые заказы остаются, API удаления нет; PROGRESS.md).
 */

const baseUrl =
  process.env.NUXT_MEDUSA_URL ?? process.env.MEDUSA_URL ?? "http://localhost:9000"
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ??
  process.env.MEDUSA_PUBLISHABLE_KEY
const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

type ApiResult<T> = { status: number; body: T | null }

async function rawFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<ApiResult<T>> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return {
    status: res.status,
    body: (await res.json().catch(() => null)) as T | null,
  }
}

function storeFetch<T>(
  path: string,
  init?: {
    method?: string
    body?: unknown
    headers?: Record<string, string>
    bearer?: string
    guestProof?: string
  }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: {
      "x-publishable-api-key": publishableKey!,
      ...(init?.bearer ? { Authorization: `Bearer ${init.bearer}` } : {}),
      ...(init?.guestProof ? { "x-cart-id": init.guestProof } : {}),
      ...(init?.headers ?? {}),
    },
  })
}

let adminToken = ""

async function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<ApiResult<T>> {
  if (!adminToken) {
    const res = await rawFetch<{ token: string }>("/auth/user/emailpass", {
      method: "POST",
      body: { email: adminEmail, password: adminPassword },
    })
    adminToken = res.body?.token ?? ""
  }
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: {
      "x-publishable-api-key": publishableKey!,
      Authorization: `Bearer ${adminToken}`,
    },
  })
}

// ── Типы ответов (локальные, только используемые поля) ─────────────────────

type Cart = { id: string }

type Order = { id: string }

type TrackingLabel = { tracking_number: string; tracking_url: string | null }

type TrackingItem = {
  line_item_id: string | null
  title: string
  sku: string | null
  quantity: number
}

type TrackingFulfillment = {
  id: string
  status: "fulfilled" | "shipped" | "delivered" | "canceled"
  created_at: string | null
  packed_at: string | null
  shipped_at: string | null
  delivered_at: string | null
  canceled_at: string | null
  requires_shipping: boolean
  items: TrackingItem[]
  labels: TrackingLabel[]
}

type TrackingResponse = {
  order_id: string
  fulfillments: TrackingFulfillment[]
}

// ── Состояние ───────────────────────────────────────────────────────────────

const runId = Date.now()
const emailOwner = `spec-641-${runId}-owner@example.com`
const emailOutsider = `spec-641-${runId}-outsider@example.com`
const emailTransfer = `spec-641-${runId}-transfer@example.com`

let regionId = ""
let variantId = ""
let locationId = ""
/** Остаток STICKER-PACK до прогона — восстанавливается в afterAll. */
let initialStocked = 0
const createdOrderIds: string[] = []
const createdCartIds: string[] = []

// ── Хелперы ─────────────────────────────────────────────────────────────────

async function guestCheckout(
  email: string,
  quantity: number,
  bearer?: string
): Promise<{ orderId: string; cartId: string }> {
  const cart = (
    await storeFetch<{ cart: Cart }>("/store/carts", {
      method: "POST",
      body: { region_id: regionId },
      ...(bearer ? { bearer } : {}),
    })
  ).body!.cart
  createdCartIds.push(cart.id)

  await storeFetch(`/store/carts/${cart.id}`, {
    method: "POST",
    bearer,
    body: {
      email,
      shipping_address: {
        first_name: "Спека",
        last_name: "6-4-1",
        address_1: "ул. Тестовая, 1",
        city: "Москва",
        country_code: "ru",
        postal_code: "101000",
      },
    },
  })
  await storeFetch(`/store/carts/${cart.id}/line-items`, {
    method: "POST",
    bearer,
    body: { variant_id: variantId, quantity },
  })
  const options = (
    await storeFetch<{
      shipping_options: Array<{ id: string; name: string }>
    }>(`/store/shipping-options?cart_id=${cart.id}`)
  ).body!.shipping_options
  await storeFetch(`/store/carts/${cart.id}/shipping-methods`, {
    method: "POST",
    bearer,
    body: {
      option_id: options.find((o) => o.name === "Стандартная доставка")!.id,
    },
  })
  const pc = (
    await storeFetch<{ payment_collection: { id: string } }>(
      "/store/payment-collections",
      { method: "POST", bearer, body: { cart_id: cart.id } }
    )
  ).body!.payment_collection
  await storeFetch(
    `/store/payment-collections/${pc.id}/payment-sessions`,
    { method: "POST", bearer, body: { provider_id: "pp_cod_cash" } }
  )
  const done = await storeFetch<{ type: string; order: Order }>(
    `/store/carts/${cart.id}/complete`,
    { method: "POST", bearer, body: {} }
  )
  expect(done.status).toBe(200)
  const orderId = done.body!.order.id
  createdOrderIds.push(orderId)
  return { orderId, cartId: cart.id }
}

type AdminOrderItem = { id: string; title: string; quantity: number }

async function orderItems(orderId: string): Promise<AdminOrderItem[]> {
  const order = (
    await adminFetch<{ order: { items: AdminOrderItem[] } }>(
      `/admin/orders/${orderId}?fields=*items`
    )
  ).body!.order
  return order.items
}

async function createFulfillment(
  orderId: string,
  items: Array<{ id: string; quantity: number }>
): Promise<string> {
  const created = await adminFetch(`/admin/orders/${orderId}/fulfillments`, {
    method: "POST",
    body: { location_id: locationId, items },
  })
  expect(created.status).toBe(200)
  const order = (
    await adminFetch<{
      order: { fulfillments: Array<{ id: string; canceled_at: string | null }> }
    }>(`/admin/orders/${orderId}?fields=*fulfillments`)
  ).body!.order
  const active = order.fulfillments.filter((f) => !f.canceled_at)
  return active[active.length - 1]!.id
}

async function tracking(
  orderId: string,
  access?: { bearer?: string; guestProof?: string }
): Promise<ApiResult<TrackingResponse>> {
  return storeFetch<TrackingResponse>(
    `/store/orders/${orderId}/tracking`,
    access ?? {}
  )
}

async function registerCustomer(
  email: string
): Promise<string> {
  const register = await storeFetch<{ token: string }>(
    "/auth/customer/emailpass/register",
    { method: "POST", body: { email, password: `Pass-641-${runId}` } }
  )
  expect(register.status).toBe(200)
  const profile = await storeFetch("/store/customers", {
    method: "POST",
    bearer: register.body!.token,
    body: { email, first_name: "Спека", last_name: "641" },
  })
  expect(profile.status).toBe(200)
  const login = await storeFetch<{ token: string }>(
    "/auth/customer/emailpass",
    { method: "POST", body: { email, password: `Pass-641-${runId}` } }
  )
  expect(login.status).toBe(200)
  return login.body!.token
}

// ── Подготовка и очистка ────────────────────────────────────────────────────

beforeAll(async () => {
  const regions = await storeFetch<{ regions: Array<{ id: string }> }>(
    "/store/regions"
  )
  regionId = regions.body!.regions[0]!.id

  const products = await storeFetch<{
    products: Array<{ variants: Array<{ id: string; sku?: string }> }>
  }>(`/store/products?limit=50&region_id=${regionId}&fields=*variants`)
  const sticker = products
    .body!.products.flatMap((p) => p.variants)
    .find((v) => v.sku === "STICKER-PACK")
  variantId = sticker!.id

  const locations = await adminFetch<{ stock_locations: Array<{ id: string }> }>(
    "/admin/stock-locations"
  )
  locationId = locations.body!.stock_locations[0]!.id

  // Остаток до прогона: shipment необратимо списывает stocked_quantity —
  // afterAll возвращает это значение (механизм ремонта из PROGRESS 6.4).
  const inv = await adminFetch<{
    inventory_items: Array<{ id: string; sku: string }>
  }>("/admin/inventory-items?q=STICKER-PACK")
  const itemId = inv.body!.inventory_items[0]!.id
  const levels = await adminFetch<{
    inventory_levels: Array<{
      location_id: string
      stocked_quantity: number
    }>
  }>(`/admin/inventory-items/${itemId}/location-levels`)
  initialStocked = levels.body!.inventory_levels[0]!.stocked_quantity
})

afterAll(async () => {
  if (!adminToken) return
  // Резервирования тестовых заказов прогона — только свои.
  for (const orderId of createdOrderIds) {
    const order = await adminFetch<{ order: { items: Array<{ id: string }> } }>(
      `/admin/orders/${orderId}?fields=+items.*`
    )
    for (const item of order.body?.order.items ?? []) {
      const res = await adminFetch<{
        reservations: Array<{ id: string }>
      }>(`/admin/reservations?line_item_id[]=${item.id}`)
      for (const rv of res.body?.reservations ?? []) {
        await adminFetch(`/admin/reservations/${rv.id}`, { method: "DELETE" })
      }
    }
  }
  // Восстановление остатка STICKER-PACK (штатный Admin API, тот же
  // механизм, что при ремонте окружения 6.4): shipment списал 2 единицы
  // прогона — возвращаем зафиксированное значение.
  if (initialStocked > 0) {
    const inv = await adminFetch<{
      inventory_items: Array<{ id: string; sku: string }>
    }>("/admin/inventory-items?q=STICKER-PACK")
    const itemId = inv.body?.inventory_items[0]?.id
    if (itemId) {
      const levels = await adminFetch<{
        inventory_levels: Array<{ location_id: string }>
      }>(`/admin/inventory-items/${itemId}/location-levels`)
      const location = levels.body?.inventory_levels[0]?.location_id
      if (location) {
        await adminFetch(
          `/admin/inventory-items/${itemId}/location-levels/${location}`,
          { method: "POST", body: { stocked_quantity: initialStocked } }
        )
      }
    }
  }
})

// ── Тесты: контракт данных ──────────────────────────────────────────────────

describe("Отслеживание отгрузок: контракт данных (этап 6.4.1)", () => {
  it(
    "заказ без отгрузок: 200, пустой список",
    async () => {
      const { orderId, cartId } = await guestCheckout(emailOwner, 1)
      const res = await tracking(orderId, { guestProof: cartId })
      expect(res.status).toBe(200)
      expect(res.body!.order_id).toBe(orderId)
      expect(res.body!.fulfillments).toEqual([])
    },
    30_000
  )

  it(
    "одна отгрузка без shipment: статус fulfilled, товары отгрузки, без трек-номера",
    async () => {
      const { orderId, cartId } = await guestCheckout(emailOwner, 2)
      const items = await orderItems(orderId)
      await createFulfillment(orderId, [
        { id: items[0]!.id, quantity: items[0]!.quantity },
      ])

      const res = await tracking(orderId, { guestProof: cartId })
      expect(res.status).toBe(200)
      expect(res.body!.fulfillments.length).toBe(1)

      const ff = res.body!.fulfillments[0]!
      expect(ff.status).toBe("fulfilled")
      expect(ff.packed_at).toBeTruthy()
      expect(ff.shipped_at).toBeNull()
      expect(ff.delivered_at).toBeNull()
      expect(ff.canceled_at).toBeNull()
      expect(ff.labels).toEqual([])
      expect(ff.items.length).toBe(1)
      expect(ff.items[0]!.line_item_id).toBe(items[0]!.id)
      expect(ff.items[0]!.title).toBe(items[0]!.title)
      expect(ff.items[0]!.sku).toBe("STICKER-PACK")
      expect(ff.items[0]!.quantity).toBe(2)
    },
    30_000
  )

  it(
    "несколько частичных отгрузок: товары и количества каждой; shipment с трек-номером, ссылкой и двумя labels; отметка о доставке",
    async () => {
      const { orderId, cartId } = await guestCheckout(emailOwner, 3)
      const items = await orderItems(orderId)
      const line = items[0]!

      // Первая отгрузка: 2 единицы из 3 + shipment с ДВУМЯ labels
      // (одна отгрузка — несколько трек-номеров).
      const ff1 = await createFulfillment(orderId, [
        { id: line.id, quantity: 2 },
      ])
      const trackingNumber = `SPEC-641-${runId}`
      const shipment = await adminFetch(
        `/admin/orders/${orderId}/fulfillments/${ff1}/shipments`,
        {
          method: "POST",
          body: {
            items: [{ id: line.id, quantity: 2 }],
            labels: [
              {
                tracking_number: `${trackingNumber}-A`,
                tracking_url: `https://track.example.com/${runId}-a`,
                label_url: `https://label.example.com/${runId}-a.pdf`,
              },
              {
                tracking_number: `${trackingNumber}-B`,
                tracking_url: `https://track.example.com/${runId}-b`,
                label_url: `https://label.example.com/${runId}-b.pdf`,
              },
            ],
          },
        }
      )
      expect(shipment.status).toBe(200)

      // Вторая отгрузка: оставшаяся 1 единица, без shipment.
      await createFulfillment(orderId, [{ id: line.id, quantity: 1 }])

      const afterShip = await tracking(orderId, { guestProof: cartId })
      expect(afterShip.status).toBe(200)
      expect(afterShip.body!.fulfillments.length).toBe(2)

      const [shipped, pending] = afterShip.body!.fulfillments
      expect(shipped.status).toBe("shipped")
      expect(shipped.shipped_at).toBeTruthy()
      expect(shipped.items.length).toBe(1)
      expect(shipped.items[0]!.quantity).toBe(2)
      expect(shipped.items[0]!.line_item_id).toBe(line.id)
      expect(shipped.items[0]!.title).toBe(line.title)
      // Несколько tracking labels на одну отгрузку
      expect(shipped.labels.length).toBe(2)
      expect(shipped.labels.map((l) => l.tracking_number).sort()).toEqual([
        `${trackingNumber}-A`,
        `${trackingNumber}-B`,
      ])
      for (const label of shipped.labels) {
        expect(label.tracking_url).toMatch(/^https:\/\/track\.example\.com\//)
      }

      expect(pending.status).toBe("fulfilled")
      expect(pending.items.length).toBe(1)
      expect(pending.items[0]!.quantity).toBe(1)
      expect(pending.labels).toEqual([])

      // Доставленная отгрузка: статус delivered и delivered_at.
      const deliveredMark = await adminFetch(
        `/admin/orders/${orderId}/fulfillments/${ff1}/mark-as-delivered`,
        { method: "POST", body: {} }
      )
      expect(deliveredMark.status).toBe(200)

      const afterDelivery = await tracking(orderId, { guestProof: cartId })
      expect(afterDelivery.status).toBe(200)
      const delivered = afterDelivery.body!.fulfillments.find(
        (f) => f.id === ff1
      )!
      expect(delivered.status).toBe("delivered")
      expect(delivered.delivered_at).toBeTruthy()
      expect(delivered.canceled_at).toBeNull()
    },
    60_000
  )

  it(
    "отмененная отгрузка: статус canceled и canceled_at",
    async () => {
      const { orderId, cartId } = await guestCheckout(emailOwner, 1)
      const items = await orderItems(orderId)
      const fid = await createFulfillment(orderId, [
        { id: items[0]!.id, quantity: 1 },
      ])

      const canceled = await adminFetch(
        `/admin/orders/${orderId}/fulfillments/${fid}/cancel`,
        { method: "POST", body: {} }
      )
      expect(canceled.status).toBe(200)

      const res = await tracking(orderId, { guestProof: cartId })
      expect(res.status).toBe(200)
      const ff = res.body!.fulfillments.find((f) => f.id === fid)!
      expect(ff.status).toBe("canceled")
      expect(ff.canceled_at).toBeTruthy()
      expect(ff.items[0]!.quantity).toBe(1)
    },
    30_000
  )

  it(
    "несуществующий заказ — 404 как у GET /store/orders/:id",
    async () => {
      const res = await tracking("order_01M8DOESNOTEXIST0000000", {
        guestProof: "cart_01M8DOESNOTEXIST0000000",
      })
      expect(res.status).toBe(404)
    },
    15_000
  )

  it(
    "штатный Store API заказа не раскрывает внутренние поля fulfillments (санитизация 6.5)",
    async () => {
      // Находка 6.4.1 №2 (живая проба 6.5): fields=+fulfillments раскрывал
      // data провайдера, location_id, created_by/marked_shipped_by,
      // provider_id, metadata и пр. Middleware 6.5 вырезает все, кроме
      // разрешенных покупателю полей (allowlist — как у маршрута tracking).
      const { orderId, cartId } = await guestCheckout(emailOwner, 1)
      const items = await orderItems(orderId)
      await createFulfillment(orderId, [
        { id: items[0]!.id, quantity: items[0]!.quantity },
      ])

      const res = await storeFetch<{
        order: { fulfillments: Array<Record<string, unknown>> }
      }>(`/store/orders/${orderId}?fields=+fulfillments`, {
        guestProof: cartId,
      })
      expect(res.status).toBe(200)
      const fulfillments = res.body!.order.fulfillments
      expect(fulfillments.length).toBe(1)
      const allowed = new Set([
        "id",
        "created_at",
        "packed_at",
        "shipped_at",
        "delivered_at",
        "canceled_at",
        "requires_shipping",
      ])
      for (const fulfillment of fulfillments) {
        for (const key of Object.keys(fulfillment)) {
          expect(allowed.has(key), `недопустимое поле ${key}`).toBe(true)
        }
      }
      // Контроль конкретных закрытых полей (все — из живой пробы 6.5).
      expect(fulfillments[0]!.data).toBeUndefined()
      expect(fulfillments[0]!.location_id).toBeUndefined()
      expect(fulfillments[0]!.created_by).toBeUndefined()
      expect(fulfillments[0]!.marked_shipped_by).toBeUndefined()
      expect(fulfillments[0]!.provider_id).toBeUndefined()
      expect(fulfillments[0]!.metadata).toBeUndefined()
      // Разрешенные поля остаются (витрина использует их для статусов).
      expect(fulfillments[0]!.id).toBeTruthy()
      expect(fulfillments[0]!.packed_at).toBeTruthy()
      expect(fulfillments[0]!.requires_shipping).toBe(true)

      // Маршрут tracking при этом работает и возвращает полный контракт.
      const track = await tracking(orderId, { guestProof: cartId })
      expect(track.status).toBe(200)
      expect(track.body!.fulfillments.length).toBe(1)
      expect(track.body!.fulfillments[0]!.labels).toEqual([])
    },
    45_000
  )
})

// ── Тесты: матрица доступа (guard 5.2.1) ────────────────────────────────────

describe("Отслеживание отгрузок: матрица доступа (guard 5.2.1)", () => {
  it(
    "владелец по JWT — 200; посторонний покупатель и аноним — 404; proof не открывает заказ владельца",
    async () => {
      const ownerJwt = await registerCustomer(emailOwner)
      const { orderId } = await guestCheckout(emailOwner, 1, ownerJwt)
      const items = await orderItems(orderId)
      await createFulfillment(orderId, [
        { id: items[0]!.id, quantity: items[0]!.quantity },
      ])

      // Владелец
      const own = await tracking(orderId, { bearer: ownerJwt })
      expect(own.status).toBe(200)
      expect(own.body!.order_id).toBe(orderId)
      expect(own.body!.fulfillments.length).toBe(1)

      // Посторонний покупатель
      const outsiderJwt = await registerCustomer(emailOutsider)
      const outsider = await tracking(orderId, { bearer: outsiderJwt })
      expect(outsider.status).toBe(404)

      // Анонимный запрос без proof
      const anonymous = await tracking(orderId)
      expect(anonymous.status).toBe(404)

      // Гостевой proof не открывает заказ зарегистрированного покупателя
      const ownCartId = createdCartIds[createdCartIds.length - 1]!
      const proofed = await tracking(orderId, { guestProof: ownCartId })
      expect(proofed.status).toBe(404)
    },
    60_000
  )

  it(
    "гость с корректным proof — 200; после transfer accept proof закрывается, заказ читает владелец",
    async () => {
      const { orderId, cartId } = await guestCheckout(emailTransfer, 1)
      const items = await orderItems(orderId)
      await createFulfillment(orderId, [
        { id: items[0]!.id, quantity: items[0]!.quantity },
      ])

      // До переноса: голый id — 404, корректный proof — 200
      const bare = await tracking(orderId)
      expect(bare.status).toBe(404)
      const proved = await tracking(orderId, { guestProof: cartId })
      expect(proved.status).toBe(200)
      expect(proved.body!.fulfillments.length).toBe(1)

      // Штатный перенос заказа покупателю с email заказа
      const jwt = await registerCustomer(emailTransfer)
      const request = await storeFetch(
        `/store/orders/${orderId}/transfer/request`,
        { method: "POST", bearer: jwt, body: {} }
      )
      expect(request.status).toBe(200)

      const changes = await adminFetch<{
        order_changes: Array<{
          actions: Array<{ details: { token?: string } | null }>
        }>
      }>(`/admin/orders/${orderId}/changes`)
      const token = changes
        .body!.order_changes.flatMap((c) => c.actions.map((a) => a.details?.token))
        .find(Boolean)
      expect(token).toBeTruthy()

      const accept = await storeFetch(
        `/store/orders/${orderId}/transfer/accept`,
        { method: "POST", body: { token } }
      )
      expect(accept.status).toBe(200)

      // Гостевой proof больше не открывает отслеживание (404)
      const provedAfter = await tracking(orderId, { guestProof: cartId })
      expect(provedAfter.status).toBe(404)

      // Владелец читает по JWT — 200
      const owned = await tracking(orderId, { bearer: jwt })
      expect(owned.status).toBe(200)
      expect(owned.body!.fulfillments.length).toBe(1)
    },
    60_000
  )
})
