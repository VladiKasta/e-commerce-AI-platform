import { beforeAll, afterAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты транзакционных email-уведомлений заказа (этап 6.4,
 * решение №43 в docs/PROGRESS.md): письма создаются штатными подписчиками
 * на события ядра (order.placed, payment.captured, payment.refunded,
 * order.canceled, shipment.created, delivery.created) через Notification
 * Module + SMTP-провайдер 5.2.3; получатель — email заказа; идемпотентность
 * — idempotency_key по конкретной бизнес-операции (заказ/capture/refund/
 * fulfillment).
 *
 * Живое окружение: Medusa Store/Admin API + Mailpit. Проверяется ФАКТИЧЕСКОЕ
 * содержимое писем (тема, текст, HTML), а не только наличие строки
 * notification.
 *
 * Сознательно НЕ покрыто автотестами (зафиксировано в PROGRESS.md):
 * недоступность SMTP + работа job-а повторной доставки (нельзя управлять
 * контейнером Mailpit из теста — проверено живой пробой 29.11.2026),
 * расширенная приемка жизненного цикла — этап 6.5 (частично закрыта
 * тестами ниже: потеря уведомлений при быстрых частичных операциях —
 * дефект 6.4, воспроизведен и исправлен 6.5).
 *
 * Побочный эффект: тестовые заказы и строки notification не удаляются
 * (API удаления нет); резервирования инвентаря удаляются в afterAll;
 * отгружаемый остаток STICKER-PACK восстанавливается в afterAll
 * (shipment необратимо списывает stocked_quantity — фиксация 6.4/6.5).
 */

const mailpitUrl = process.env.MAILPIT_HOST ?? process.env.MAILPIT_URL ?? ""
const baseUrl = process.env.NUXT_MEDUSA_URL ?? process.env.MEDUSA_URL ?? "http://localhost:9000"
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? process.env.MEDUSA_PUBLISHABLE_KEY
const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD
const webhookSecret = process.env.PAYMENT_DEMO_WEBHOOK_SECRET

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
  init?: { method?: string; body?: unknown; bearer?: string | null }
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { "x-publishable-api-key": publishableKey }
  if (init?.bearer) headers.authorization = `Bearer ${init.bearer}`
  return rawFetch<T>(path, { method: init?.method, body: init?.body, headers })
}

let adminToken = ""
function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: {
      "x-publishable-api-key": publishableKey,
      Authorization: `Bearer ${adminToken}`,
    },
  })
}

// ── Mailpit ────────────────────────────────────────────────────────────────

type MailpitMessage = { ID: string; Subject: string; To: Array<{ Address: string }> }

async function mailpitJson<T>(path: string): Promise<T | null> {
  const res = await fetch(`${mailpitUrl}${path}`)
  if (!res.ok) return null
  return (await res.json()) as T
}

async function lettersTo(address: string): Promise<MailpitMessage[]> {
  const data = await mailpitJson<{ messages: MailpitMessage[] }>(
    "/api/v1/messages?limit=100"
  )
  return (data?.messages ?? []).filter((message) =>
    message.To.some((to) => to.Address === address)
  )
}

async function waitForLetters(
  address: string,
  minimumCount: number,
  timeoutMs = 20_000
): Promise<MailpitMessage[]> {
  const deadline = Date.now() + timeoutMs
  let letters: MailpitMessage[] = []
  while (Date.now() < deadline) {
    letters = await lettersTo(address)
    if (letters.length >= minimumCount) return letters
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  return letters
}

async function letterText(id: string): Promise<{ Subject: string; Text: string; HTML: string }> {
  const letter = await mailpitJson<{ Subject: string; Text: string; HTML: string }>(
    `/api/v1/message/${id}`
  )
  expect(letter, "Письмо должно читаться из Mailpit").toBeTruthy()
  return letter!
}

// ── Типы и helpers checkout ────────────────────────────────────────────────

type Order = {
  id: string
  display_id?: number
  payment_status?: string
  total: number
  items?: Array<{ id: string }>
}

type PaymentCollection = {
  id: string
  payment_sessions?: Array<{ id: string; provider_id: string; status: string }>
}

const runStamp = `${Date.now()}-${Math.floor(Math.random() * 1e4)}`
const storeName = "Demo Store"

let regionId = ""
let variantId = ""
let shippingOptionId = ""
let initialStocked = 0
const createdOrderIds: string[] = []

/** Формат суммы как в письмах (Intl ru-RU, базовые единицы). */
function money(amount: number): string {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "rub",
    currencyDisplay: "narrowSymbol",
  }).format(amount)
}

async function guestCheckout(options: {
  provider: "pp_cod_cash" | "pp_demo_online"
  outcome?: "success" | "decline" | "pending"
  quantity?: number
  email: string
  bearer?: string | null
}): Promise<{
  cartId: string
  sessionId: string
  complete: ApiResult<{ type?: string; order?: Order }>
}> {
  const cart = await storeFetch<{ cart: { id: string } }>("/store/carts", {
    method: "POST",
    body: { region_id: regionId },
    bearer: options.bearer ?? null,
  })
  const cartId = cart.body!.cart.id
  await storeFetch(`/store/carts/${cartId}`, {
    method: "POST",
    body: {
      email: options.email,
      shipping_address: {
        first_name: "Спек",
        last_name: "6-4",
        address_1: "ул. Тестовая, 5",
        city: "Москва",
        country_code: "ru",
      },
    },
    bearer: options.bearer ?? null,
  })
  await storeFetch(`/store/carts/${cartId}/line-items`, {
    method: "POST",
    body: { variant_id: variantId, quantity: options.quantity ?? 1 },
    bearer: options.bearer ?? null,
  })
  await storeFetch(`/store/carts/${cartId}/shipping-methods`, {
    method: "POST",
    body: { option_id: shippingOptionId },
    bearer: options.bearer ?? null,
  })
  const pc = await storeFetch<{ payment_collection: PaymentCollection }>(
    "/store/payment-collections",
    { method: "POST", body: { cart_id: cartId }, bearer: options.bearer ?? null }
  )
  const session = await storeFetch<{ payment_collection: PaymentCollection }>(
    `/store/payment-collections/${pc.body!.payment_collection.id}/payment-sessions`,
    {
      method: "POST",
      body: {
        provider_id: options.provider,
        ...(options.provider === "pp_demo_online" && options.outcome
          ? { data: { outcome: options.outcome } }
          : {}),
      },
      bearer: options.bearer ?? null,
    }
  )
  expect(session.status, "сессия создана").toBe(200)
  const complete = await storeFetch<{ type?: string; order?: Order }>(
    `/store/carts/${cartId}/complete`,
    { method: "POST", body: {}, bearer: options.bearer ?? null }
  )
  if (complete.status === 200 && complete.body?.order?.id) {
    createdOrderIds.push(complete.body.order.id)
  }
  return {
    cartId,
    sessionId: session.body!.payment_collection.payment_sessions![0].id,
    complete,
  }
}

async function orderPaymentId(orderId: string): Promise<string> {
  const res = await adminFetch<{
    order: { payment_collections: Array<{ payments: Array<{ id: string }> }> }
  }>(`/admin/orders/${orderId}?fields=*payment_collections.payments`, {})
  return res.body!.order.payment_collections[0].payments[0].id
}

async function orderLineItemId(orderId: string): Promise<string> {
  const res = await adminFetch<{ order: { items: Array<{ id: string }> } }>(
    `/admin/orders/${orderId}`,
    {}
  )
  return res.body!.order.items[0].id
}

async function stockLocationId(): Promise<string> {
  const res = await adminFetch<{ stock_locations: Array<{ id: string }> }>(
    "/admin/stock-locations",
    {}
  )
  return res.body!.stock_locations[0].id
}

/**
 * Id только что созданной отгрузки: ответ POST /fulfillments не включает
 * массив fulfillments (проверено) — чтение отдельным GET с fields.
 */
async function latestFulfillmentId(orderId: string): Promise<string> {
  const res = await adminFetch<{
    order: { fulfillments: Array<{ id: string; shipped_at: string | null }> }
  }>(`/admin/orders/${orderId}?fields=*fulfillments`, {})
  const fulfillments = res.body!.order.fulfillments
  expect(fulfillments.length, "отгрузка должна быть создана").toBeGreaterThan(0)
  return fulfillments[fulfillments.length - 1].id
}

async function signedWebhook(payload: Record<string, unknown>): Promise<number> {
  const { createHmac } = await import("node:crypto")
  const body = JSON.stringify(payload)
  const signature = createHmac("sha256", webhookSecret).update(body, "utf8").digest("hex")
  const res = await fetch(`${baseUrl}/hooks/payment/pp_demo_online`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-demo-signature": signature },
    body,
  })
  return res.status
}

// ── Сценарий ────────────────────────────────────────────────────────────────

describe.skipIf(!mailpitUrl || !webhookSecret)(
  "6.4: транзакционные email-уведомления заказа",
  () => {
    beforeAll(async () => {
      expect(publishableKey, "MEDUSA_PUBLISHABLE_KEY обязателен").toBeTruthy()
      const login = await rawFetch<{ token?: string }>("/auth/user/emailpass", {
        method: "POST",
        body: { email: adminEmail, password: adminPassword },
      })
      if (login.status !== 200 || !login.body?.token) {
        throw new Error(`Вход администратора: HTTP ${login.status}`)
      }
      adminToken = login.body.token

      const regions = await storeFetch<{ regions: Array<{ id: string }> }>("/store/regions")
      regionId = regions.body?.regions[0]?.id ?? ""
      if (!regionId) throw new Error("В магазине нет регионов")

      const products = await storeFetch<{
        products: Array<{ variants: Array<{ id: string; sku: string | null }> }>
      }>(`/store/products?handle=stikerpak-more&region_id=${regionId}&fields=${encodeURIComponent("+variants.sku")}`)
      const sticker = products.body?.products[0]?.variants.find(
        (variant) => variant.sku === "STICKER-PACK"
      )
      if (!sticker?.id) throw new Error("Демо-вариант STICKER-PACK не найден")
      variantId = sticker.id

      const probeCart = await storeFetch<{ cart: { id: string } }>("/store/carts", {
        method: "POST",
        body: { region_id: regionId },
      })
      const options = await storeFetch<{ shipping_options: Array<{ id: string }> }>(
        `/store/shipping-options?cart_id=${probeCart.body?.cart.id}`
      )
      shippingOptionId = options.body?.shipping_options[0]?.id ?? ""
      if (!shippingOptionId) throw new Error("Seed-опции доставки не найдены")

      // Фиксация остатка STICKER-PACK: тесты отгружают единицы (shipment
      // необратимо списывает stocked_quantity) — afterAll восстановит
      // значение (тот же механизм, что store-order-tracking.spec.ts).
      const inv = await adminFetch<{
        inventory_items: Array<{ id: string }>
      }>("/admin/inventory-items?q=STICKER-PACK", {})
      const invItemId = inv.body?.inventory_items[0]?.id
      if (invItemId) {
        const levels = await adminFetch<{
          inventory_levels: Array<{ stocked_quantity: number }>
        }>(`/admin/inventory-items/${invItemId}/location-levels`, {})
        initialStocked = levels.body?.inventory_levels[0]?.stocked_quantity ?? 0
      }
    })

    afterAll(async () => {
      for (const orderId of createdOrderIds) {
        try {
          const detail = await adminFetch<{
            order: { items: Array<{ id: string }> | null }
          }>(`/admin/orders/${orderId}`, {})
          for (const item of detail.body?.order.items ?? []) {
            const found = await adminFetch<{
              reservations: Array<{ id: string }>
            }>(`/admin/reservations?line_item_id=${item.id}`, {})
            for (const reservation of found.body?.reservations ?? []) {
              await adminFetch(`/admin/reservations/${reservation.id}`, {
                method: "DELETE",
              })
            }
          }
        } catch {
          // Очистка best-effort — эффект задокументирован
        }
      }
      // Восстановление остатка STICKER-PACK (штатный Admin API): тесты
      // прогона отгрузили 3 единицы — возвращаем зафиксированное значение.
      if (initialStocked > 0) {
        try {
          const inv = await adminFetch<{
            inventory_items: Array<{ id: string }>
          }>("/admin/inventory-items?q=STICKER-PACK", {})
          const invItemId = inv.body?.inventory_items[0]?.id
          const levels = await adminFetch<{
            inventory_levels: Array<{ location_id: string }>
          }>(`/admin/inventory-items/${invItemId}/location-levels`, {})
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

    it("гостевой COD-заказ: письмо «оформлен» с составом, итогом, способами и честным статусом оплаты", async () => {
      const email = `spec-64-cod-${runStamp}@example.com`
      const { cartId, complete } = await guestCheckout({
        provider: "pp_cod_cash",
        quantity: 2,
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const displayId = complete.body!.order!.display_id

      const letters = await waitForLetters(email, 1)
      expect(letters.length).toBe(1)
      expect(letters[0].Subject).toContain(`${displayId}`)
      expect(letters[0].Subject).toContain(storeName)

      const letter = await letterText(letters[0].ID)
      expect(letter.Text).toContain("Заказ")
      expect(letter.Text).toContain("Стикерпак «Море» × 2")
      // Intl.NumberFormat("ru-RU") использует неразрывные пробелы (U+00A0).
      expect(letter.Text).toMatch(/Итого: [\d\u00A0\s,]+₽/)
      expect(letter.Text).toContain("Способ доставки:")
      expect(letter.Text).toContain("Способ оплаты: Оплата при получении (наличными)")
      // Техническая авторизация COD ≠ деньги: письмо обязано говорить правду.
      expect(letter.Text).toContain("оплата будет принята при вручении заказа")
      expect(letter.Text).not.toContain("оплачен полностью")
      expect(letter.HTML).toContain(`${displayId}`)
      expect(letter.HTML).not.toContain("cart_")

      // Повторный complete идемпотентен — дубликата письма нет.
      const again = await storeFetch<{ order?: { id: string } }>(
        `/store/carts/${cartId}/complete`,
        { method: "POST", body: {} }
      )
      expect(again.status).toBe(200)
      expect(again.body?.order?.id).toBe(orderId)
      const finalLetters = await waitForLetters(email, 1)
      expect(finalLetters.length).toBe(1)
    }, 45_000)

    it("авторизованный заказ: письмо приходит на email заказа", async () => {
      const email = `spec-64-auth-${runStamp}@example.com`
      const password = `Spec-64-auth-${runStamp}`
      const register = await rawFetch<{ token?: string }>(
        "/auth/customer/emailpass/register",
        { method: "POST", body: { email, password } }
      )
      expect(register.status).toBe(200)
      await storeFetch("/store/customers", {
        method: "POST",
        body: { email, first_name: "Спек" },
        bearer: register.body?.token,
      })
      const login = await rawFetch<{ token?: string }>("/auth/customer/emailpass", {
        method: "POST",
        body: { email, password },
      })
      const bearer = login.body?.token ?? ""

      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        email,
        bearer,
      })
      expect(complete.status).toBe(200)

      const letters = await waitForLetters(email, 1)
      expect(letters.length).toBe(1)
      const letter = await letterText(letters[0].ID)
      expect(letter.Subject).toContain(storeName)
      expect(letter.Text).toContain("Спасибо за заказ")
      expect(letter.HTML).not.toContain("cart_")
    }, 45_000)

    it("demo-online success: письмо об авторизации БЕЗ ложного подтверждения оплаты", async () => {
      const email = `spec-64-online-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_demo_online",
        outcome: "success",
        email,
      })
      expect(complete.status).toBe(200)

      const letters = await waitForLetters(email, 1)
      expect(letters.length).toBe(1)
      const letter = await letterText(letters[0].ID)
      expect(letter.Text).toContain("Платеж авторизован")
      expect(letter.Text).not.toContain("оплата получена")
      expect(letter.Text).not.toContain("оплачен полностью")
    }, 45_000)

    it("demo-online decline: заказа нет — писем нет", async () => {
      const email = `spec-64-decl-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_demo_online",
        outcome: "decline",
        email,
      })
      expect(complete.status).toBe(400)

      const letters = await waitForLetters(email, 0, 8_000)
      expect(letters.length).toBe(0)
    }, 30_000)

    it("demo-online pending → подписанный webhook captured: письмо об оплате только после подтвержденного capture", async () => {
      const email = `spec-64-pend-${runStamp}@example.com`
      const { cartId, sessionId, complete } = await guestCheckout({
        provider: "pp_demo_online",
        outcome: "pending",
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id

      const first = await waitForLetters(email, 1)
      expect(first.length).toBe(1)
      const placed = await letterText(first[0].ID)
      expect(placed.Text).toContain("ожидает подтверждения оплаты")

      const status = await signedWebhook({
        event_type: "captured",
        session_id: sessionId,
        amount: complete.body!.order!.total,
      })
      expect(status).toBe(200)

      const both = await waitForLetters(email, 2)
      expect(both.length).toBe(2)
      const payment = await letterText(both[0].ID)
      expect(payment.Subject).toContain("Оплата")
      expect(payment.Text).toContain("оплачен полностью")
      expect(payment.Text).not.toContain("частичная")

      // Состояние заказа подтверждается Store API (proof гостя).
      const read = await rawFetch<{ order: Order }>(`/store/orders/${orderId}`, {
        headers: {
          "x-publishable-api-key": publishableKey,
          "x-cart-id": cartId,
        },
      })
      expect(read.body?.order.payment_status).toBe("captured")
    }, 60_000)

    it("COD: частичный и полный capture — отдельные письма, no-op capture дубля не создает", async () => {
      const email = `spec-64-capture-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        quantity: 2,
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const total = complete.body!.order!.total
      const paymentId = await orderPaymentId(orderId)

      // Частичный capture (половина).
      const partial = await adminFetch(`/admin/payments/${paymentId}/capture`, {
        method: "POST",
        body: { amount: Math.floor(total / 2) },
      })
      expect(partial.status).toBe(200)
      await waitForLetters(email, 2)
      const letters = await lettersTo(email)
      const partialLetter = await letterText(letters[0].ID)
      expect(partialLetter.Subject).toContain("Оплата")
      expect(partialLetter.Text).toContain("Получена частичная оплата")
      expect(partialLetter.Text).toContain("остаток")

      // Полный capture остатка.
      const rest = await adminFetch(`/admin/payments/${paymentId}/capture`, {
        method: "POST",
        body: { amount: total - Math.floor(total / 2) },
      })
      expect(rest.status).toBe(200)
      await waitForLetters(email, 3)
      const fullLetters = await lettersTo(email)
      const fullLetter = await letterText(fullLetters[0].ID)
      expect(fullLetter.Text).toContain("оплачен полностью")

      // No-op повторный capture: событие эмитируется, но письмо — дубль
      // быть обязан (idempotency_key по id capture).
      const noop = await adminFetch(`/admin/payments/${paymentId}/capture`, {
        method: "POST",
        body: {},
      })
      expect(noop.status).toBe(200)
      await new Promise((resolve) => setTimeout(resolve, 4_000))
      const afterNoop = await lettersTo(email)
      expect(afterNoop.length).toBe(3)
    }, 60_000)

    it("COD: частичный и полный возврат — письма различают объем возврата", async () => {
      const email = `spec-64-refund-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const total = complete.body!.order!.total
      const paymentId = await orderPaymentId(orderId)
      await adminFetch(`/admin/payments/${paymentId}/capture`, {
        method: "POST",
        body: {},
      })
      await waitForLetters(email, 2)

      // Частичный возврат (треть).
      const partial = await adminFetch(`/admin/payments/${paymentId}/refund`, {
        method: "POST",
        body: { amount: Math.floor(total / 3) },
      })
      expect(partial.status).toBe(200)
      await waitForLetters(email, 3)
      const partialLetter = await letterText((await lettersTo(email))[0].ID)
      expect(partialLetter.Subject).toContain("Возврат")
      expect(partialLetter.Text).toContain("частичный возврат")
      // COD: возврат — ручная операция, письмо не утверждает автоперевод денег.
      expect(partialLetter.Text).toContain("возврат средств оформляется вручную")

      // Полный возврат остатка.
      const rest = await adminFetch(`/admin/payments/${paymentId}/refund`, {
        method: "POST",
        body: { amount: total - Math.floor(total / 3) },
      })
      expect(rest.status).toBe(200)
      await waitForLetters(email, 4)
      const fullLetter = await letterText((await lettersTo(email))[0].ID)
      expect(fullLetter.Text).toContain("на всю полученную оплату")
    }, 60_000)

    it("COD: два частичных capture ПОДРЯД — письмо на каждую операцию (регрессия потери уведомлений 6.5)", async () => {
      // Дефект 6.4 (воспроизведен живой пробой 29.11.2026): событие
      // payment.captured несет только id платежа; подписчик выбирал
      // «новейший» capture на момент обработки — при двух capture до
      // обработки первого события письмо о первом capture ПОТЕРЯНО
      // (probe: 460+920 ₽ подряд → 1 письмо о 920). Исправление 6.5:
      // уведомление на КАЖДЫЙ capture с idempotency_key по его id.
      const email = `spec-65-race-cap-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        quantity: 2,
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const total = complete.body!.order!.total
      const paymentId = await orderPaymentId(orderId)

      // Два capture «спина к спине» — оба коммитятся до обработки
      // первого события (живая проба: ~50 мс).
      const partA = Math.floor(total / 3)
      const partB = total - partA
      const both = await Promise.allSettled([
        adminFetch(`/admin/payments/${paymentId}/capture`, {
          method: "POST",
          body: { amount: partA },
        }),
        adminFetch(`/admin/payments/${paymentId}/capture`, {
          method: "POST",
          body: { amount: partB },
        }),
      ])
      for (const capture of both) {
        expect(capture.status).toBe("fulfilled")
        expect(capture.value.status).toBe(200)
      }

      // Размещенный заказ + ПОСЛЕДОВАТЕЛЬНОЕ письмо на каждый capture.
      const letters = await waitForLetters(email, 3, 25_000)
      expect(letters.length).toBe(3)
      const paymentLetters = [] as Array<{ Subject: string; Text: string }>
      for (const letter of letters) {
        const detail = await letterText(letter.ID)
        if (detail.Subject.includes("Оплата")) paymentLetters.push(detail)
      }
      expect(paymentLetters.length).toBe(2)

      const texts = paymentLetters.map((letter) => letter.Text).sort()
      // Письмо первого capture: его сумма и частичная оплата на момент операции.
      expect(texts.some((text) => text.includes(`оплату ${money(partA)}`))).toBe(true)
      // Письмо второго capture: его сумма; к его моменту оплачено все.
      expect(texts.some((text) => text.includes(`оплату ${money(partB)}`))).toBe(true)
      expect(texts.some((text) => text.includes("оплачен полностью"))).toBe(true)
      expect(texts.some((text) => text.includes("Получена частичная оплата"))).toBe(true)

      // No-op повторный capture после полного: событие эмитируется,
      // дубля быть не обязано (idempotency_key по id capture).
      const noop = await adminFetch(`/admin/payments/${paymentId}/capture`, {
        method: "POST",
        body: {},
      })
      expect(noop.status).toBe(200)
      await new Promise((resolve) => setTimeout(resolve, 4_000))
      expect((await lettersTo(email)).length).toBe(3)
    }, 60_000)

    it("COD: два частичных возврата ПОДРЯД — письмо на каждый возврат с его суммой", async () => {
      // Возвраты выполняются строго последовательно: конкурентные refund
      // запросы ядро 2.23 отвергает 400 «already has an existing active
      // order change» (refund идет через order change; один активный
      // change на заказ — upstream-семантика, зафиксирована 6.5). Окно
      // потери уведомлений все равно закрывается: оба события могут быть
      // обработаны после коммита обоих возвратов — подписчик 6.5 создает
      // письмо на каждый refund независимо от порядка обработки.
      const email = `spec-65-race-ref-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        quantity: 2,
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const total = complete.body!.order!.total
      const paymentId = await orderPaymentId(orderId)
      await adminFetch(`/admin/payments/${paymentId}/capture`, {
        method: "POST",
        body: {},
      })
      await waitForLetters(email, 2)

      const refundA = Math.floor(total / 3)
      const refundB = total - refundA
      const first = await adminFetch(`/admin/payments/${paymentId}/refund`, {
        method: "POST",
        body: { amount: refundA },
      })
      expect(first.status).toBe(200)
      const second = await adminFetch(`/admin/payments/${paymentId}/refund`, {
        method: "POST",
        body: { amount: refundB },
      })
      expect(second.status).toBe(200)

      const letters = await waitForLetters(email, 4, 25_000)
      expect(letters.length).toBe(4)
      const refundLetters = [] as Array<{ Subject: string; Text: string }>
      for (const letter of letters) {
        const detail = await letterText(letter.ID)
        if (detail.Subject.includes("Возврат")) refundLetters.push(detail)
      }
      expect(refundLetters.length).toBe(2)
      const texts = refundLetters.map((letter) => letter.Text)
      expect(
        texts.some((text) => text.includes(`возврат ${money(refundA)}`))
      ).toBe(true)
      expect(
        texts.some((text) => text.includes(`возврат ${money(refundB)}`))
      ).toBe(true)
      // Семантика: первый — частичный, второй — на всю полученную оплату.
      expect(texts.some((text) => text.includes("частичный возврат"))).toBe(true)
      expect(texts.some((text) => text.includes("на всю полученную оплату"))).toBe(true)
    }, 60_000)

    it("отмена неоплаченного заказа: письмо «отменен» без обещаний возврата", async () => {
      const email = `spec-64-cancel-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id

      const cancel = await adminFetch(`/admin/orders/${orderId}/cancel`, {
        method: "POST",
        body: {},
      })
      expect(cancel.status).toBe(200)
      await waitForLetters(email, 2)
      const letter = await letterText((await lettersTo(email))[0].ID)
      expect(letter.Subject).toContain("отменен")
      expect(letter.Text).toContain("Оплата по заказу не была получена")
    }, 45_000)

    it("частичная отправка с трек-номером: письмо о части заказа; no_notification не отправляет письмо", async () => {
      const email = `spec-64-ship-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        quantity: 2,
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const lineItemId = await orderLineItemId(orderId)
      const locationId = await stockLocationId()

      const first = await adminFetch(
        `/admin/orders/${orderId}/fulfillments`,
        { method: "POST", body: { location_id: locationId, items: [{ id: lineItemId, quantity: 1 }] } }
      )
      expect(first.status).toBe(200)
      const fulfillmentId = await latestFulfillmentId(orderId)

      const shipment = await adminFetch(
        `/admin/orders/${orderId}/fulfillments/${fulfillmentId}/shipments`,
        {
          method: "POST",
          body: {
            items: [{ id: lineItemId, quantity: 1 }],
            labels: [
              {
                tracking_number: `SPEC-64-${runStamp}`,
                tracking_url: "https://track.example.com/spec64",
                label_url: "https://label.example.com/spec64.pdf",
              },
            ],
          },
        }
      )
      expect(shipment.status).toBe(200)
      await waitForLetters(email, 2)
      const shipped = await letterText((await lettersTo(email))[0].ID)
      expect(shipped.Subject).toContain("отправлен")
      expect(shipped.Text).toContain("Стикерпак «Море» × 1")
      expect(shipped.Text).toContain(`SPEC-64-${runStamp}`)
      expect(shipped.Text).toContain("частичная отправка")

      // Вторая отгрузка с no_notification: письма быть не должно.
      const second = await adminFetch(
        `/admin/orders/${orderId}/fulfillments`,
        { method: "POST", body: { location_id: locationId, items: [{ id: lineItemId, quantity: 1 }] } }
      )
      expect(second.status).toBe(200)
      const secondFulfillmentId = await latestFulfillmentId(orderId)
      const quietShipment = await adminFetch(
        `/admin/orders/${orderId}/fulfillments/${secondFulfillmentId}/shipments`,
        {
          method: "POST",
          body: { items: [{ id: lineItemId, quantity: 1 }], no_notification: true },
        }
      )
      expect(quietShipment.status).toBe(200)
      await new Promise((resolve) => setTimeout(resolve, 4_000))
      expect((await lettersTo(email)).length).toBe(2)
    }, 60_000)

    it("отметка о доставке: письмо о доставленной части заказа", async () => {
      const email = `spec-64-deliver-${runStamp}@example.com`
      const { complete } = await guestCheckout({
        provider: "pp_cod_cash",
        quantity: 2,
        email,
      })
      expect(complete.status).toBe(200)
      const orderId = complete.body!.order!.id
      const lineItemId = await orderLineItemId(orderId)
      const locationId = await stockLocationId()

      const fulfillment = await adminFetch(
        `/admin/orders/${orderId}/fulfillments`,
        { method: "POST", body: { location_id: locationId, items: [{ id: lineItemId, quantity: 1 }] } }
      )
      expect(fulfillment.status).toBe(200)
      const fulfillmentId = await latestFulfillmentId(orderId)

      const delivered = await adminFetch(
        `/admin/orders/${orderId}/fulfillments/${fulfillmentId}/mark-as-delivered`,
        { method: "POST", body: {} }
      )
      expect(delivered.status).toBe(200)
      await waitForLetters(email, 2)
      const letter = await letterText((await lettersTo(email))[0].ID)
      expect(letter.Subject).toContain("доставлен")
      expect(letter.Text).toContain("Стикерпак «Море» × 1")
      expect(letter.Text).toContain("часть заказа")
      expect(letter.Text).toContain("остальные позиции")
    }, 45_000)
  }
)
