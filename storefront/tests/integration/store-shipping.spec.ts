import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты базовых способов доставки этапа 6.3
 * (живая Medusa; архитектура — решение №42 в docs/PROGRESS.md).
 *
 * Демо-набор seed (все — штатные Shipping Options провайдера manual_manual):
 * - «Стандартная доставка» 500 ₽, зона «Россия» (страна) + штатная условная
 *   цена 0 ₽ при item_total ≥ 5000 ₽ (бесплатная доставка от суммы);
 * - «Экспресс-доставка» 990 ₽, зона «Россия»;
 * - «Самовывоз из магазина» 0 ₽, fulfillment set типа pickup, зона «Москва»
 *   (гео-зона city) — доступность зависит от города адреса корзины.
 *
 * Покрыто:
 * - листинг опций корзины (цены серверные, insufficient_inventory);
 * - географическая зона самовывоза (другой город скрывает опцию);
 * - порог бесплатной доставки: ниже / ровно / выше;
 * - выбор и переключение способа (один метод на профиль), невозможность
 *   подмены суммы клиентом;
 * - потеря права на бесплатную доставку после изменения состава корзины
 *   (сумма метода пересчитывается серверно);
 * - смена адреса: выбранный самовывоз удаляется ядром, complete без
 *   доставки → 400;
 * - полный checkout COD + частичная отгрузка, shipment с трек-номером,
 *   отметка о доставке, Store API fulfillment_status/fulfillments;
 * - отмена fulfillment (заказ fulfillment_status canceled — особенность
 *   Medusa 2.23) и восстановление повторной отгрузкой.
 *
 * Изоляция: уникальные email на прогон; резервирования инвентаря созданных
 * заказов удаляются в afterAll (API удаления заказов нет — заказы остаются,
 * побочный эффект зафиксирован в PROGRESS.md, как у этапов 4–6.2).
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
  return { status: res.status, body: (await res.json().catch(() => null)) as T | null }
}

function storeFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: {
      "x-publishable-api-key": publishableKey!,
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

type ShippingOption = {
  id: string
  name: string
  amount: number | null
  provider_id: string
  insufficient_inventory?: boolean
}

type Cart = {
  id: string
  item_total: number
  shipping_total: number
  total: number
  shipping_methods?: Array<{ id: string; shipping_option_id: string }>
  items?: Array<{ id: string; title: string; quantity: number }>
}

type Order = {
  id: string
  total: number
  shipping_total: number
  fulfillment_status?: string
  fulfillments?: Array<{
    id: string
    packed_at: string | null
    shipped_at: string | null
    delivered_at: string | null
    canceled_at: string | null
    labels?: unknown
    items?: Array<{ quantity: number }>
  }>
}

// ── Состояние ──────────────────────────────────────────────────────────────

let regionId = ""
const variantIds: Record<string, string> = {}
let locationId = ""
let initialStocked = 0
const createdOrderIds: string[] = []

const PRICE_STICKER = 390
const PRICE_BASIC_TEE = 990
const PRICE_MED_TEE_S = 1490
const PRICE_WARM_HOODIE = 4590
const FREE_SHIPPING_THRESHOLD = 5000

const runId = Date.now()
const email = `spec-63-${runId}@example.com`

// ── Хелперы ─────────────────────────────────────────────────────────────────

async function createCart(city: string): Promise<string> {
  const res = await storeFetch<{ cart: Cart }>("/store/carts", {
    method: "POST",
    body: { region_id: regionId },
  })
  const cartId = res.body!.cart.id
  await storeFetch(`/store/carts/${cartId}`, {
    method: "POST",
    body: {
      email,
      shipping_address: {
        first_name: "Спека",
        last_name: "6.3",
        address_1: "ул. Тестовая, 1",
        city,
        country_code: "ru",
        postal_code: "101000",
      },
    },
  })
  return cartId
}

async function addItem(cartId: string, sku: string, quantity: number) {
  const res = await storeFetch(`/store/carts/${cartId}/line-items`, {
    method: "POST",
    body: { variant_id: variantIds[sku], quantity },
  })
  expect(res.status).toBe(200)
}

async function listOptions(
  cartId: string
): Promise<Array<{ id: string; name: string; amount: number | null }>> {
  const res = await storeFetch<{ shipping_options: ShippingOption[] }>(
    `/store/shipping-options?cart_id=${cartId}`
  )
  expect(res.status).toBe(200)
  return res.body!.shipping_options
}

function amountsByName(options: Array<{ name: string; amount: number | null }>) {
  return Object.fromEntries(options.map((o) => [o.name, o.amount]))
}

async function selectOption(cartId: string, optionId: string) {
  return storeFetch<{ cart: Cart }>(`/store/carts/${cartId}/shipping-methods`, {
    method: "POST",
    body: { option_id: optionId },
  })
}

// ── Подготовка ──────────────────────────────────────────────────────────────

beforeAll(async () => {
  const regions = await storeFetch<{
    regions: Array<{ id: string }>
  }>("/store/regions")
  regionId = regions.body!.regions[0]!.id

  const products = await storeFetch<{
    products: Array<{
      id: string
      variants: Array<{ id: string; sku?: string }>
    }>
  }>(`/store/products?limit=50&region_id=${regionId}&fields=*variants`)
  for (const product of products.body!.products) {
    for (const variant of product.variants) {
      if (variant.sku) variantIds[variant.sku] = variant.id
    }
  }

  const locations = await adminFetch<{
    stock_locations: Array<{ id: string }>
  }>("/admin/stock-locations")
  locationId = locations.body!.stock_locations[0]!.id

  // Фиксация остатка STICKER-PACK: тест полного checkout отгружает единицу
  // (shipment необратимо списывает stocked_quantity) — afterAll восстановит
  // значение (тот же механизм, что store-order-tracking.spec.ts; закрывает
  // техдолг 6.4 о возобновляемых остатках lifecycle-тестов).
  const inv = await adminFetch<{
    inventory_items: Array<{ id: string }>
  }>("/admin/inventory-items?q=STICKER-PACK")
  const invItemId = inv.body?.inventory_items[0]?.id
  if (invItemId) {
    const levels = await adminFetch<{
      inventory_levels: Array<{ stocked_quantity: number }>
    }>(`/admin/inventory-items/${invItemId}/location-levels`)
    initialStocked = levels.body?.inventory_levels[0]?.stocked_quantity ?? 0
  }
})

afterAll(async () => {
  // Резервирования инвентаря тестовых заказов прогона (только свои).
  if (createdOrderIds.length && adminToken) {
    for (const orderId of createdOrderIds) {
      const order = await adminFetch<{
        order: { items: Array<{ id: string }> }
      }>(`/admin/orders/${orderId}?fields=+items.*`)
      for (const item of order.body?.order.items ?? []) {
        const res = await adminFetch<{
          reservations: Array<{ id: string }>
        }>(`/admin/reservations?line_item_id[]=${item.id}`)
        for (const rv of res.body?.reservations ?? []) {
          await adminFetch(`/admin/reservations/${rv.id}`, { method: "DELETE" })
        }
      }
    }
  }
  // Восстановление отгруженного остатка STICKER-PACK (штатный Admin API).
  if (initialStocked > 0 && adminToken) {
    try {
      const inv = await adminFetch<{
        inventory_items: Array<{ id: string }>
      }>("/admin/inventory-items?q=STICKER-PACK")
      const invItemId = inv.body?.inventory_items[0]?.id
      const levels = await adminFetch<{
        inventory_levels: Array<{ location_id: string }>
      }>(`/admin/inventory-items/${invItemId}/location-levels`)
      const location = levels.body?.inventory_levels[0]?.location_id
      if (invItemId && location) {
        await adminFetch(
          `/admin/inventory-items/${invItemId}/location-levels/${location}`,
          { method: "POST", body: { stocked_quantity: initialStocked } }
        )
      }
    } catch {
      // Восстановление best-effort — эффект задокументирован
    }
  }
})

// ── Тесты ───────────────────────────────────────────────────────────────────

describe("Доставка: демонстрационные способы (этап 6.3)", () => {
  it(
    "листинг: три демо-способа с серверными ценами (Москва)",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "TEE-BASIC-OS", 1)

      const options = await listOptions(cartId)
      const amounts = amountsByName(options)

      expect(options.length).toBe(3)
      expect(amounts["Стандартная доставка"]).toBe(500)
      expect(amounts["Экспресс-доставка"]).toBe(990)
      expect(amounts["Самовывоз из магазина"]).toBe(0)
      for (const option of options) {
        expect(option.provider_id).toBe("manual_manual")
        expect(option.id).toMatch(/^so_/)
      }
    },
    20_000
  )

  it(
    "гео-зона самовывоза: адрес в другом городе скрывает опцию",
    async () => {
      const cartId = await createCart("Казань")
      await addItem(cartId, "TEE-BASIC-OS", 1)

      const options = await listOptions(cartId)

      expect(options.length).toBe(2)
      expect(options.some((o) => o.name === "Самовывоз из магазина")).toBe(false)
    },
    20_000
  )

  it(
    `бесплатная доставка: ниже порога (${PRICE_WARM_HOODIE + PRICE_STICKER} ₽) — курьер платный`,
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "HOODIE-POL-S", 1)
      await addItem(cartId, "STICKER-PACK", 1)

      const amounts = amountsByName(await listOptions(cartId))
      expect(amounts["Стандартная доставка"]).toBe(500)
    },
    20_000
  )

  it(
    `бесплатная доставка: ровно порог (${FREE_SHIPPING_THRESHOLD} ₽) — курьер 0 ₽`,
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "STICKER-PACK", 9)
      await addItem(cartId, "TEE-MED-S-BLK", 1)

      const cart = (await storeFetch<{ cart: Cart }>(`/store/carts/${cartId}`))
        .body!.cart
      expect(cart.item_total).toBe(FREE_SHIPPING_THRESHOLD)

      const amounts = amountsByName(await listOptions(cartId))
      expect(amounts["Стандартная доставка"]).toBe(0)
      expect(amounts["Экспресс-доставка"]).toBe(990)
    },
    20_000
  )

  it(
    "бесплатная доставка: выше порога — курьер 0 ₽",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "STICKER-PACK", 9)
      await addItem(cartId, "TEE-MED-S-BLK", 2)

      const amounts = amountsByName(await listOptions(cartId))
      expect(amounts["Стандартная доставка"]).toBe(0)
    },
    20_000
  )

  it(
    "выбор способа: серверная сумма, подмена amount клиентом игнорируется",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "TEE-BASIC-OS", 1)
      const options = await listOptions(cartId)
      const standard = options.find((o) => o.name === "Стандартная доставка")!

      // Клиентское amount не участвует в расчете: сумма берется из
      // calculated_price на сервере (попытка подмены — не ошибка, но
      // цена остается серверной).
      const fake = await storeFetch<{ cart: Cart }>(
        `/store/carts/${cartId}/shipping-methods`,
        { method: "POST", body: { option_id: standard.id, amount: 1 } }
      )
      expect(fake.status).toBe(200)

      const cart = (await storeFetch<{ cart: Cart }>(`/store/carts/${cartId}`))
        .body!.cart
      expect(cart.shipping_total).toBe(500)
    },
    20_000
  )

  it(
    "переключение способа: метод один на профиль (самовывоз заменяет курьера)",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "TEE-BASIC-OS", 1)
      const options = await listOptions(cartId)
      const standard = options.find((o) => o.name === "Стандартная доставка")!
      const pickup = options.find((o) => o.name === "Самовывоз из магазина")!

      await selectOption(cartId, standard.id)
      const switched = await selectOption(cartId, pickup.id)

      expect(switched.status).toBe(200)
      expect(switched.body!.cart.shipping_methods?.length).toBe(1)
      expect(switched.body!.cart.shipping_total).toBe(0)
    },
    20_000
  )

  it(
    "потеря права на бесплатную доставку: изменение корзины пересчитывает сумму",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "STICKER-PACK", 9)
      await addItem(cartId, "TEE-MED-S-BLK", 1)
      const options = await listOptions(cartId)
      const standard = options.find((o) => o.name === "Стандартная доставка")!

      const selected = await selectOption(cartId, standard.id)
      expect(selected.body!.cart.shipping_total).toBe(0)

      // Уменьшаем корзину ниже порога: сервер пересчитывает сумму метода.
      const stickerLine = selected.body!.cart.items!.find(
        (i) => i.title === "Стикерпак «Море»"
      )!
      const updated = await storeFetch<{ cart: Cart }>(
        `/store/carts/${cartId}/line-items/${stickerLine.id}`,
        { method: "POST", body: { quantity: 1 } }
      )

      expect(updated.body!.cart.item_total).toBe(
        PRICE_STICKER + PRICE_MED_TEE_S
      )
      expect(updated.body!.cart.shipping_total).toBe(500)

      const amounts = amountsByName(await listOptions(cartId))
      expect(amounts["Стандартная доставка"]).toBe(500)
    },
    20_000
  )

  it(
    "смена адреса на другой город: самовывоз удаляется ядром, complete без доставки → 400",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "TEE-BASIC-OS", 1)
      const options = await listOptions(cartId)
      const pickup = options.find((o) => o.name === "Самовывоз из магазина")!
      await selectOption(cartId, pickup.id)

      const moved = await storeFetch<{ cart: Cart }>(`/store/carts/${cartId}`, {
        method: "POST",
        body: {
          shipping_address: {
            first_name: "Спека",
            last_name: "6.3",
            address_1: "ул. Тестовая, 2",
            city: "Казань",
            country_code: "ru",
            postal_code: "420000",
          },
        },
      })

      expect(moved.status).toBe(200)
      expect(moved.body!.cart.shipping_methods?.length).toBe(0)

      // complete проверяет платежи раньше доставки: создаем collection и
      // сессию, чтобы ошибкой стало именно отсутствие способа доставки.
      const collection = await storeFetch<{
        payment_collection: { id: string }
      }>("/store/payment-collections", { method: "POST", body: { cart_id: cartId } })
      await storeFetch(
        `/store/payment-collections/${collection.body!.payment_collection.id}/payment-sessions`,
        { method: "POST", body: { provider_id: "pp_cod_cash" } }
      )

      const complete = await storeFetch<{ type?: string }>(
        `/store/carts/${cartId}/complete`,
        { method: "POST", body: {} }
      )
      expect(complete.status).toBe(400)
      expect((complete.body as { message?: string })?.message).toContain(
        "No shipping method selected"
      )
    },
    20_000
  )

  it(
    "полный checkout COD: частичная отгрузка, трек-номер, отметка о доставке",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "STICKER-PACK", 3)
      await addItem(cartId, "TEE-BASIC-OS", 1)
      const options = await listOptions(cartId)
      await selectOption(
        cartId,
        options.find((o) => o.name === "Стандартная доставка")!.id
      )

      const collection = await storeFetch<{
        payment_collection: { id: string }
      }>("/store/payment-collections", { method: "POST", body: { cart_id: cartId } })
      await storeFetch(
        `/store/payment-collections/${collection.body!.payment_collection.id}/payment-sessions`,
        { method: "POST", body: { provider_id: "pp_cod_cash" } }
      )

      const done = await storeFetch<{ type: string; order: Order }>(
        `/store/carts/${cartId}/complete`,
        { method: "POST", body: {} }
      )
      const order = done.body!.order
      createdOrderIds.push(order.id)

      expect(done.status).toBe(200)
      expect(order.shipping_total).toBe(500)
      expect(order.total).toBe(3 * PRICE_STICKER + PRICE_BASIC_TEE + 500)

      // Частичная отгрузка: 1 единица из 3 стикерпаков.
      const adminOrder = (
        await adminFetch<{ order: { items: Array<{ id: string; title: string }> } }>(
          `/admin/orders/${order.id}?fields=*items`
        )
      ).body!.order
      const sticker = adminOrder.items.find((i) => i.title === "Стикерпак «Море»")!

      const fulfillment = await adminFetch(
        `/admin/orders/${order.id}/fulfillments`,
        {
          method: "POST",
          body: { location_id: locationId, items: [{ id: sticker.id, quantity: 1 }] },
        }
      )
      expect(fulfillment.status).toBe(200)

      let withFf = (
        await adminFetch<{ order: Order }>(
          `/admin/orders/${order.id}?fields=+fulfillment_status,*fulfillments,*fulfillments.items`
        )
      ).body!.order
      expect(withFf.fulfillment_status).toBe("partially_fulfilled")
      expect(withFf.fulfillments![0].packed_at).toBeTruthy()
      expect(withFf.fulfillments![0].shipped_at).toBeNull()
      expect(withFf.fulfillments![0].items![0].quantity).toBe(1)

      // Отгрузка с трек-номером (labels: tracking_number/url, label_url).
      const fid = withFf.fulfillments![0].id
      const shipment = await adminFetch(
        `/admin/orders/${order.id}/fulfillments/${fid}/shipments`,
        {
          method: "POST",
          body: {
            items: [{ id: sticker.id, quantity: 1 }],
            labels: [
              {
                tracking_number: `SPEC-63-${runId}`,
                tracking_url: "https://track.example.com/spec63",
                label_url: "https://label.example.com/spec63.pdf",
              },
            ],
          },
        }
      )
      expect(shipment.status).toBe(200)

      withFf = (
        await adminFetch<{ order: Order }>(
          `/admin/orders/${order.id}?fields=+fulfillment_status,*fulfillments`
        )
      ).body!.order
      expect(withFf.fulfillment_status).toBe("partially_shipped")
      expect(withFf.fulfillments![0].shipped_at).toBeTruthy()

      // Отметка о доставке.
      const delivered = await adminFetch(
        `/admin/orders/${order.id}/fulfillments/${fid}/mark-as-delivered`,
        { method: "POST", body: {} }
      )
      expect(delivered.status).toBe(200)

      const finalOrder = (
        await adminFetch<{ order: Order }>(
          `/admin/orders/${order.id}?fields=+fulfillment_status,*fulfillments`
        )
      ).body!.order
      expect(finalOrder.fulfillments![0].delivered_at).toBeTruthy()
      expect(finalOrder.fulfillment_status).toBe("partially_delivered")

      // Store API: покупатель видит статусы и fulfillments; трек-номера
      // в Store API 2.23 не раскрываются (labels отсутствуют — upstream).
      const storeOrder = (
        await storeFetch<{ order: Order }>(
          `/store/orders/${order.id}?fields=+fulfillments,+fulfillment_status`,
          { headers: { "x-cart-id": cartId } }
        )
      ).body!.order
      expect(storeOrder.fulfillment_status).toBe("partially_delivered")
      expect(storeOrder.fulfillments!.length).toBeGreaterThan(0)
      expect(storeOrder.fulfillments![0].labels).toBeUndefined()
    },
    60_000
  )

  it(
    "отмена fulfillment: заказ canceled (особенность 2.23), восстановление повторной отгрузкой",
    async () => {
      const cartId = await createCart("Москва")
      await addItem(cartId, "TEE-BASIC-OS", 1)
      const options = await listOptions(cartId)
      await selectOption(
        cartId,
        options.find((o) => o.name === "Экспресс-доставка")!.id
      )
      const collection = await storeFetch<{
        payment_collection: { id: string }
      }>("/store/payment-collections", { method: "POST", body: { cart_id: cartId } })
      await storeFetch(
        `/store/payment-collections/${collection.body!.payment_collection.id}/payment-sessions`,
        { method: "POST", body: { provider_id: "pp_demo_online" } }
      )
      const done = await storeFetch<{ order: Order }>(
        `/store/carts/${cartId}/complete`,
        { method: "POST", body: {} }
      )
      const order = done.body!.order
      createdOrderIds.push(order.id)
      expect(order.shipping_total).toBe(990)

      const adminOrder = (
        await adminFetch<{ order: { items: Array<{ id: string; quantity: number }> } }>(
          `/admin/orders/${order.id}?fields=*items`
        )
      ).body!.order

      const created = await adminFetch(`/admin/orders/${order.id}/fulfillments`, {
        method: "POST",
        body: {
          location_id: locationId,
          items: adminOrder.items.map((i) => ({ id: i.id, quantity: i.quantity })),
        },
      })
      expect(created.status).toBe(200)

      const fid = (
        await adminFetch<{ order: Order }>(
          `/admin/orders/${order.id}?fields=*fulfillments`
        )
      ).body!.order.fulfillments![0].id

      const canceled = await adminFetch(
        `/admin/orders/${order.id}/fulfillments/${fid}/cancel`,
        { method: "POST", body: {} }
      )
      expect(canceled.status).toBe(200)

      // Medusa 2.23: после отмены единственного fulfillment статус заказа
      // становится canceled (восстанавливается новыми отгрузками).
      const afterCancel = (
        await adminFetch<{ order: Order }>(
          `/admin/orders/${order.id}?fields=+fulfillment_status,*fulfillments`
        )
      ).body!.order
      expect(afterCancel.fulfillments![0].canceled_at).toBeTruthy()
      expect(afterCancel.fulfillment_status).toBe("canceled")

      const refulfilled = await adminFetch(
        `/admin/orders/${order.id}/fulfillments`,
        {
          method: "POST",
          body: {
            location_id: locationId,
            items: adminOrder.items.map((i) => ({ id: i.id, quantity: i.quantity })),
          },
        }
      )
      expect(refulfilled.status).toBe(200)

      const afterRefulfillment = (
        await adminFetch<{ order: Order }>(
          `/admin/orders/${order.id}?fields=+fulfillment_status,*fulfillments`
        )
      ).body!.order
      expect(afterRefulfillment.fulfillment_status).toBe("fulfilled")
      expect(
        afterRefulfillment.fulfillments!.some((f) => !f.canceled_at)
      ).toBe(true)
    },
    60_000
  )
})
