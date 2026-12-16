import { createCommerceClient } from "#shared/utils/commerce-client"
import type { FormSubmissionResult } from "#shared/types/forms"
import type { ProductReviewSubmissionResult } from "#shared/types/product-reviews"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { CartResult, CustomerSession, OrderResult, OrdersResult, OrderTracking } from "#shared/types/private-commerce"
import type { HttpTypes } from "@medusajs/types"

const isolated = process.env.SDK_TEST_ENV === "isolated"
const base = process.env.TEST_STOREFRONT_URL!
const medusa = "http://medusa:9000"
const stamp = `sdk9-${Date.now()}`
let sdkFormId = "", sdkReviewId = ""
let adminToken = "", productId = "", variantId = "", regionId = "", addressId = "", orderId = ""
const key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
class BrowserSession {
  cookies = new Map<string, string>()
  async page(path: string) {
    return fetch(base + path, { redirect: "manual", headers: { Cookie: [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; ") } })
  }
  async call<T>(path: string, method = "GET", body?: unknown, origin = base): Promise<{ status: number; body: T; cookies: string[]; cache: string | null }> {
    const response = await fetch(`${base}/api/commerce/${path}`, { method,
      headers: { Cookie: [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "), Origin: origin, "Content-Type": "application/json" },
      ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }) })
    const cookies = response.headers.getSetCookie()
    for (const cookie of cookies) {
      const [pair] = cookie.split(";")
      const split = pair!.indexOf("=")
      this.cookies.set(pair!.slice(0, split), pair!.slice(split + 1))
    }
    return { status: response.status, body: await response.json() as T, cookies, cache: response.headers.get("cache-control") }
  }
}
const owner = new BrowserSession(), outsider = new BrowserSession()
async function admin<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`${medusa}${path}`, { method, headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const value = await response.json()
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${JSON.stringify(value)}`)
  return value as T
}
function noProof(value: unknown): void {
  const text = JSON.stringify(value)
  expect(text).not.toMatch(/cart_[A-Za-z0-9]+|pay_col_[A-Za-z0-9]+|payses_[A-Za-z0-9]+|"token"|"password"|"cart_id"|"client_secret"/)
}
// Skip by default; the only supported launcher is make test-sdk in its own compose project.
describe.skipIf(!isolated)("Isolated Nitro BFF: real Medusa, session isolation and critical purchase", () => {
  beforeAll(async () => {
    if (process.env.NODE_ENV === "production" || process.env.NUXT_PUBLIC_SITE_URL !== base) throw new Error("Refusing non-isolated SDK target")
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !key) throw new Error("Missing isolated bootstrap credentials")
    const auth = await fetch(`${medusa}/auth/user/emailpass`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }) })
    adminToken = ((await auth.json()) as { token: string }).token
    const keys = await admin<{ api_keys: Array<{ token: string; sales_channels: Array<{ id: string }> }> }>("/admin/api-keys?type=publishable")
    const channelId = keys.api_keys.find(row => row.token === key)?.sales_channels[0]?.id
    expect(channelId).toBeTruthy()
    const regions = await fetch(`${medusa}/store/regions`, { headers: { "x-publishable-api-key": key } })
    regionId = ((await regions.json()) as { regions: Array<{ id: string }> }).regions[0]!.id
    const product = await admin<{ product: HttpTypes.StoreProduct }>("/admin/products", "POST", { title: stamp, handle: stamp, status: "published", sales_channels: [{ id: channelId! }], options: [{ title: "Size", values: ["One"] }], variants: [{ title: "One", options: { Size: "One" }, manage_inventory: false, prices: [{ currency_code: "rub", amount: 1000 }] }] })
    productId = product.product.id; variantId = product.product.variants![0]!.id
  })
  afterAll(async () => {
    if (sdkReviewId) await admin(`/admin/product-reviews/${sdkReviewId}`, "DELETE")
    if (sdkFormId) {
      const rows = await admin<{ submissions: Array<{ id: string }> }>(`/admin/forms/${sdkFormId}/submissions`)
      for (const row of rows.submissions) await admin(`/admin/form-submissions/${row.id}`, "DELETE")
      await admin(`/admin/forms/${sdkFormId}`, "DELETE")
    }
    if (productId) await admin(`/admin/products/${productId}`, "DELETE")
  })
  it("GET не создает корзину, cookie HttpOnly/sealed, session header не является credentials", async () => {
    const response = await owner.call<CartResult>("cart")
    expect(response.status).toBe(200)
    expect(response.body.cart).toBeNull()
    expect(response.cache).toContain("no-store")
    expect(response.cookies.join(";")).toMatch(/HttpOnly/i)
    expect(response.cookies.join(";")).toMatch(/SameSite=Lax/i)
    noProof(response.body)
  })
  it("cross-origin и подстановка private ID отвергаются до мутации", async () => {
    expect((await owner.call("cart/create", "POST", { region_id: regionId }, "https://untrusted.example")).status).toBe(403)
    expect((await owner.call("cart/create", "POST", { region_id: regionId, cart_id: "cart_forged" })).status).toBe(400)
  })
  it("guest cart и две сессии изолированы; позиции обновляются серверно", async () => {
    const created = await owner.call<CartResult>("cart/create", "POST", { region_id: regionId })
    expect(created.status).toBe(200); noProof(created.body)
    const added = await owner.call<CartResult>("cart/items", "POST", { variant_id: variantId, quantity: 2 })
    expect(added.status).toBe(200)
    expect(added.body.cart?.items[0]?.quantity).toBe(2)
    expect(added.body.cart?.item_total).toBe(2000)
    noProof(added.body)
    expect((await outsider.call<CartResult>("cart")).body.cart).toBeNull()
    const lineId = added.body.cart!.items[0]!.id
    const updated = await owner.call<CartResult>(`cart/items/${lineId}`, "POST", { quantity: 1 })
    expect(updated.body.cart?.item_total).toBe(1000)
  })
  it("доставка и платежные сессии работают без передачи cart/payment IDs браузеру", async () => {
    expect((await owner.call("checkout/complete", "POST", {})).status).toBe(400)
    const updated = await owner.call<CartResult>("cart", "POST", { email: `${stamp}@example.test`, shipping_address: { first_name: "SDK", last_name: "Test", address_1: "Test street 1", city: "Москва", postal_code: "101000", country_code: "ru" } })
    expect(updated.status).toBe(200)
    const shipping = await owner.call<HttpTypes.StoreShippingOptionListResponse>("shipping")
    expect(shipping.status).toBe(200)
    expect(shipping.body.shipping_options.length).toBeGreaterThan(0)
    const selected = await owner.call<CartResult>("shipping/select", "POST", { option_id: shipping.body.shipping_options[0]!.id })
    expect(selected.status).toBe(200)
    const providers = await owner.call<HttpTypes.StorePaymentProviderListResponse>(`payment/providers?region_id=${regionId}`)
    const cod = providers.body.payment_providers.find(item => item.id === "pp_cod_cash")
    expect(cod).toBeTruthy()
    const paid = await owner.call<CartResult>("payment/select", "POST", { provider_id: cod!.id })
    expect(paid.status).toBe(200); noProof(paid.body)
  })
  it("complete и повтор возвращают один заказ, guest proof хранится только в сессии", async () => {
    const complete = await owner.call<OrderResult>("checkout/complete", "POST", {})
    expect(complete.status).toBe(200)
    orderId = complete.body.order.id
    noProof(complete.body)
    expect((await owner.call<OrderResult>("checkout/complete", "POST", {})).body.order.id).toBe(orderId)
    expect((await owner.call<CartResult>("cart")).body.cart).toBeNull()
    expect((await owner.call<OrderTracking>(`orders/${orderId}/tracking`)).status).toBe(200)
    expect((await outsider.call(`orders/${orderId}`)).status).toBe(404)
  })
  it("регистрация, профиль, refresh и адреса не раскрывают JWT", async () => {
    const result = await owner.call<CustomerSession>("auth/register", "POST", { email: `${stamp}@example.test`, password: "Private-SDK-pass-99", first_name: "SDK" })
    expect(result.status).toBe(200); noProof(result.body)
    expect(result.body.customer?.email).toBe(`${stamp}@example.test`)
    expect((await owner.call("auth/refresh", "POST", {})).status).toBe(200)
    const updated = await owner.call<CustomerSession>("customer", "POST", { first_name: "Updated" })
    expect(updated.body.customer?.first_name).toBe("Updated")
    const created = await owner.call<CustomerSession>("customer/addresses", "POST", { first_name: "SDK", address_1: "Test 1", city: "Москва", country_code: "ru", is_default_shipping: true })
    expect(created.status).toBe(200)
    addressId = created.body.customer!.addresses[0]!.id
    expect((await owner.call(`customer/addresses/${addressId}`, "POST", { city: "Казань" })).status).toBe(200)
    expect((await owner.call(`customer/addresses/${addressId}`, "DELETE", {})).status).toBe(200)
  })
  it("transfer гостевого заказа идет штатно, без раскрытия токена в ответе BFF", async () => {
    const before = await owner.call<OrdersResult>("orders")
    expect(before.status).toBe(200)
    expect(before.body.orders.some(order => order.id === orderId)).toBe(false)
    expect((await owner.call(`orders/${orderId}/transfer/request`, "POST", {})).status).toBe(200)
    const changes = await admin<{ order_changes: Array<{ actions: Array<{ details: { token?: string } | null }> }> }>(`/admin/orders/${orderId}/changes`)
    const token = changes.order_changes.flatMap(change => change.actions ?? []).map(action => action.details?.token).find(Boolean)
    expect(token).toBeTruthy()
    expect((await owner.call(`orders/${orderId}/transfer/accept`, "POST", { token })).status).toBe(200)
    const orders = await owner.call<OrdersResult>("orders")
    expect(orders.body.orders.some(order => order.id === orderId)).toBe(true)
  })
  it("авторизованная история изолирована; logout очищает доступ", async () => {
    const orders = await owner.call<OrdersResult>("orders")
    expect(orders.status).toBe(200)
    expect(orders.body.orders.some(order => order.id === orderId)).toBe(true)
    const history = await owner.page("/account/orders")
    expect(history.headers.get("cache-control")).toContain("no-store")
    expect((await history.text()).split("</main>")[0]).toContain(`/account/orders/${orderId}`)
    const detailPath = `/account/orders/${orderId}`
    const detail = await owner.page(detailPath)
    expect(detail.headers.get("cache-control")).toContain("no-store")
    const markup = (await detail.text()).split("</main>")[0]!
    expect(markup).toContain("Состав заказа")
    expect(markup).toContain("Адрес доставки")
    expect(markup).toContain("Отслеживание доставки")
    expect((await outsider.call("auth/register", "POST", { email: `other-${stamp}@example.test`, password: "Private-SDK-pass-99" })).status).toBe(200)
    expect((await outsider.call(`orders/${orderId}`)).status).toBe(404)
    expect((await outsider.call(`orders/${orderId}/tracking`)).status).toBe(404)
    const denied = await (await outsider.page(detailPath)).text()
    expect(denied).not.toContain("Состав заказа")
    expect(denied).not.toContain(`"${stamp}@example.test"`)
    expect((await owner.call("auth/logout", "POST", {})).status).toBe(200)
    expect((await owner.call<CustomerSession>("session")).body.customer).toBeNull()
    expect((await owner.page(`/account/orders/${orderId}`)).status).toBe(302)
    expect((await owner.call("orders")).status).toBe(401)
    expect((await owner.call(`orders/${orderId}`)).status).toBe(404)
    const loggedIn = await owner.call<CustomerSession>("auth/login", "POST", { email: `${stamp}@example.test`, password: "Private-SDK-pass-99" })
    expect(loggedIn.status).toBe(200); noProof(loggedIn.body)
  })
  it("Forms SDK/BFF keeps public reads and guest submissions separate, with idempotent retry", async () => {
    const slug = `${stamp}-form`
    const created = await admin<{ form: { id: string } }>("/admin/forms", "POST", { slug, title: "SDK form", active: true, fields: [{ key: "message", label: "Message", type: "text", required: true }] })
    sdkFormId = created.form.id
    const commerce = createCommerceClient({ baseUrl: medusa, publishableKey: key })
    expect((await commerce.forms.get(slug)).form.slug).toBe(slug)
    const guest = new BrowserSession()
    await guest.call("session")
    const body = { values: { message: "Saved via BFF" }, idempotency_key: crypto.randomUUID() }
    const first = await guest.call<FormSubmissionResult>(`forms/${slug}/submissions`, "POST", body)
    expect(first.status).toBe(200); expect(first.body.success).toBe(true)
    expect((await guest.call<FormSubmissionResult>(`forms/${slug}/submissions`, "POST", body)).body).toEqual(first.body)
    expect((await admin<{ count: number }>(`/admin/forms/${sdkFormId}/submissions`)).count).toBe(1)
    expect((await guest.call(`forms/${slug}/submissions`, "POST", { ...body, customer_id: "cus_forged" })).status).toBe(400)
    expect((await guest.call(`reviews/${productId}`, "POST", { rating: 5, title: "Guest", body: "No auth" })).status).toBe(401)
    expect(JSON.stringify(first.body)).not.toMatch(/Saved via BFF|fsub_|email|token|customer_id/)
  })
  it("Reviews SDK/BFF authenticates from HttpOnly session and verifies the transferred paid order", async () => {
    const order = await admin<{ order: { payment_collections: Array<{ payments: Array<{ id: string }> }> } }>(`/admin/orders/${orderId}?fields=*payment_collections.payments`)
    const paymentId = order.order.payment_collections[0].payments[0].id
    await admin(`/admin/payments/${paymentId}/capture`, "POST", {})
    const input = { rating: 5, title: "SDK review", body: "Submitted through the secure BFF" }
    const first = await owner.call<ProductReviewSubmissionResult>(`reviews/${productId}`, "POST", input)
    expect(first.status).toBe(200); expect(first.body.review.status).toBe("pending")
    sdkReviewId = first.body.review.id
    expect((await owner.call<ProductReviewSubmissionResult>(`reviews/${productId}`, "POST", input)).body).toEqual(first.body)
    expect((await owner.call(`reviews/${productId}`, "POST", { ...input, customer_id: "cus_forged" })).status).toBe(400)
    const commerce = createCommerceClient({ baseUrl: medusa, publishableKey: key })
    expect((await commerce.reviews.list(productId)).count).toBe(0)
    await admin(`/admin/product-reviews/${sdkReviewId}`, "POST", { status: "published" })
    const published = await commerce.reviews.list(productId, { limit: 1, offset: 0 })
    expect(published.count).toBe(1); expect(published.stats.average).toBe(5)
    expect(JSON.stringify(published)).not.toMatch(/customer_id|verified_order_id|cus_|order_|email|token/)
    const page = await fetch(`${base}/product/${stamp}`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('Submitted through the secure BFF')
    expect(html).toContain('Подтверждённая покупка')
  })

})
