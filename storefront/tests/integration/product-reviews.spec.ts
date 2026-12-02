import { afterAll, beforeAll, describe, expect, it } from "vitest"
const base = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!
const stamp = `reviews-${Date.now()}`
let adminToken = "", productId = "", variantId = "", regionId = "", channelId = "", secondChannel = "", firstReview = "", secondReview = ""
type Customer = { token: string; id: string; email: string }
let owner: Customer, second: Customer, outsider: Customer
const review = { rating: 5, title: "Проверенная покупка", body: "Товар получен, все хорошо" }
type PublicReview = { id: string; rating: number; title: string; body: string; store_reply: string | null; verified_purchase: boolean }
type List = { reviews: PublicReview[]; count: number; stats: { count: number; average: number; distribution: Record<string, number> } }
async function request<T = unknown>(path: string, method = "GET", body?: unknown, token?: string) {
  const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", "x-publishable-api-key": key, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: response.status, body: await response.json() as T }
}
async function admin<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const result = await request<T>(path, method, body, adminToken)
  expect(result.status, path).toBeLessThan(300)
  return result.body
}
async function customer(suffix: string): Promise<Customer> {
  const email = `${stamp}-${suffix}@example.test`, password = "Review-Test-Password-123!"
  const identity = await request<{ token: string }>("/auth/customer/emailpass/register", "POST", { email, password })
  expect(identity.status).toBe(200)
  const created = await request<{ customer: { id: string } }>("/store/customers", "POST", { email, first_name: "Test" }, identity.body.token)
  expect(created.status).toBe(200)
  const login = await request<{ token: string }>("/auth/customer/emailpass", "POST", { email, password })
  expect(login.status).toBe(200)
  return { token: login.body.token, id: created.body.customer.id, email }
}
async function buy(buyer: Customer, paid: boolean) {
  const cart = await request<{ cart: { id: string } }>("/store/carts", "POST", { region_id: regionId, email: buyer.email, shipping_address: { first_name: "Test", last_name: "Buyer", address_1: "Test 1", city: "Москва", postal_code: "101000", country_code: "ru" } }, buyer.token)
  expect(cart.status).toBe(200)
  const cartId = cart.body.cart.id
  expect((await request(`/store/carts/${cartId}/line-items`, "POST", { variant_id: variantId, quantity: 1 }, buyer.token)).status).toBe(200)
  const options = await request<{ shipping_options: Array<{ id: string }> }>(`/store/shipping-options?cart_id=${cartId}`, "GET", undefined, buyer.token)
  expect(options.body.shipping_options.length).toBeGreaterThan(0)
  expect((await request(`/store/carts/${cartId}/shipping-methods`, "POST", { option_id: options.body.shipping_options[0].id }, buyer.token)).status).toBe(200)
  const collection = await request<{ payment_collection: { id: string } }>("/store/payment-collections", "POST", { cart_id: cartId }, buyer.token)
  expect(collection.status).toBe(200)
  expect((await request(`/store/payment-collections/${collection.body.payment_collection.id}/payment-sessions`, "POST", { provider_id: "pp_cod_cash" }, buyer.token)).status).toBe(200)
  const completed = await request<{ type: string; order: { id: string } }>(`/store/carts/${cartId}/complete`, "POST", {}, buyer.token)
  expect(completed.status).toBe(200); expect(completed.body.type).toBe("order")
  const orderId = completed.body.order.id
  if (paid) {
    const order = await admin<{ order: { payment_collections: Array<{ payments: Array<{ id: string }> }> } }>(`/admin/orders/${orderId}?fields=*payment_collections.payments`)
    const paymentId = order.order.payment_collections[0].payments[0].id
    await admin(`/admin/payments/${paymentId}/capture`, "POST", {})
  }
  return orderId
}
beforeAll(async () => {
  const auth = await request<{ token: string }>("/auth/user/emailpass", "POST", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
  expect(auth.status).toBe(200); adminToken = auth.body.token
  const keys = await admin<{ api_keys: Array<{ token: string; sales_channels: Array<{ id: string }> }> }>("/admin/api-keys?type=publishable")
  channelId = keys.api_keys.find(row => row.token === key)?.sales_channels[0]?.id ?? ""
  expect(channelId).toBeTruthy()
  regionId = (await request<{ regions: Array<{ id: string }> }>("/store/regions")).body.regions[0].id
  const product = await admin<{ product: { id: string; variants: Array<{ id: string }> } }>("/admin/products", "POST", { title: stamp, handle: stamp, status: "published", sales_channels: [{ id: channelId }], options: [{ title: "Size", values: ["One"] }], variants: [{ title: "One", options: { Size: "One" }, manage_inventory: false, prices: [{ currency_code: "rub", amount: 100 }] }] })
  productId = product.product.id; variantId = product.product.variants[0].id
  const visible = await request(`/store/products/${productId}`)
  expect(visible.status, JSON.stringify(visible.body)).toBe(200)
  owner = await customer("owner"); second = await customer("second"); outsider = await customer("outsider")
  await buy(owner, true); await buy(second, true)
})
afterAll(async () => {
  if (firstReview) await admin(`/admin/product-reviews/${firstReview}`, "DELETE")
  if (secondReview) await admin(`/admin/product-reviews/${secondReview}`, "DELETE")
  if (productId) await admin(`/admin/products/${productId}`, "DELETE")
  if (secondChannel) await admin(`/admin/sales-channels/${secondChannel}`, "DELETE")
})
const list = (query = "") => request<List>(`/store/products/${productId}/reviews${query}`)
const post = (body: unknown, token = owner.token) => request<{ review: { id: string; status: string } }>(`/store/products/${productId}/reviews`, "POST", body, token)
describe("Product Reviews — verified orders, moderation, privacy and consistency", () => {
  it("requires customer authentication and an actual paid/delivered purchase", async () => {
    expect((await request(`/store/products/${productId}/reviews`, "POST", review)).status).toBe(401)
    const denied = await post(review, outsider.token)
    expect(denied.status, JSON.stringify(denied.body)).toBe(403)
    const orderId = await buy(outsider, false)
    expect((await post(review, outsider.token)).status).toBe(403)
    await admin(`/admin/orders/${orderId}/cancel`, "POST", {})
    expect((await post(review, outsider.token)).status).toBe(403)
    expect((await request("/admin/product-reviews")).status).toBe(401)
  })
  it("rejects forged identity, forged publication and invalid ratings", async () => {
    expect((await post({ ...review, customer_id: second.id, order_id: "order_forged", status: "published" })).status).toBe(400)
    expect((await post({ ...review, rating: 6 })).status).toBe(400)
  })
  it("concurrent repeats persist one pending review; pending never affects public rating", async () => {
    const results = await Promise.all([post(review), post(review)])
    expect(results.map(r => r.status), JSON.stringify(results)).toEqual([202, 202])
    expect(results[0].body.review).toEqual(results[1].body.review)
    firstReview = results[0].body.review.id
    expect(results[0].body.review.status).toBe("pending")
    expect((await post({ ...review, body: "Different" })).status).toBe(409)
    const publicRows = await list()
    expect(publicRows.body.count).toBe(0); expect(publicRows.body.stats).toMatchObject({ count: 0, average: 0 })
    const rows = await admin<{ count: number }>(`/admin/product-reviews?product_id=${productId}&status=pending&rating=5&q=покупка`)
    expect(rows.count).toBe(1)
    const stats = await admin<{ stats: { pending_count: number; total_count: number; count: number } }>(`/admin/products/${productId}/review-stats`)
    expect(stats.stats).toMatchObject({ pending_count: 1, total_count: 1, count: 0 })
  })
  it("publishes via Admin only and exposes an explicit public projection without PII", async () => {
    await admin(`/admin/product-reviews/${firstReview}`, "POST", { status: "published", store_reply: "Спасибо за отзыв" })
    const result = await list()
    expect(result.status).toBe(200); expect(result.body.count).toBe(1)
    expect(result.body.stats).toMatchObject({ count: 1, average: 5, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 1 } })
    expect(result.body.reviews[0]).toMatchObject({ id: firstReview, verified_purchase: true, store_reply: "Спасибо за отзыв" })
    expect(JSON.stringify(result.body)).not.toMatch(/customer_id|verified_order_id|cus_|order_|email|pending_count|metadata/)
    expect((await list("?status=pending")).status).toBe(400)
  })
  it("second verified buyer, pagination and concurrent moderation yield coherent published statistics", async () => {
    const created = await post({ rating: 3, title: "Второй отзыв", body: "Другая проверенная покупка" }, second.token)
    expect(created.status).toBe(202); secondReview = created.body.review.id
    expect((await list()).body.stats.average).toBe(5)
    await Promise.all([admin(`/admin/product-reviews/${secondReview}`, "POST", { status: "published" }), admin(`/admin/product-reviews/${firstReview}`, "POST", { store_reply: "Обновленный ответ" })])
    const page1 = await list("?limit=1&offset=0"), page2 = await list("?limit=1&offset=1")
    expect(page1.body.count).toBe(2); expect(page2.body.count).toBe(2)
    expect(new Set([page1.body.reviews[0].id, page2.body.reviews[0].id]).size).toBe(2)
    expect(page1.body.stats).toMatchObject({ count: 2, average: 4, distribution: { "3": 1, "5": 1 } })
  })
  it("withdrawal/rejection/delete exclude reviews from rating and preserve moderation boundaries", async () => {
    await admin(`/admin/product-reviews/${firstReview}`, "POST", { status: "unpublished" })
    expect((await list()).body.stats).toMatchObject({ count: 1, average: 3 })
    await admin(`/admin/product-reviews/${firstReview}`, "POST", { status: "rejected" })
    expect((await post(review)).body.review).toMatchObject({ id: firstReview, status: "rejected" })
    await admin(`/admin/product-reviews/${secondReview}`, "DELETE"); secondReview = ""
    expect((await list()).body.stats).toMatchObject({ count: 0, average: 0 })
  })
  it("draft and outside-channel products are indistinguishable from missing products", async () => {
    await admin(`/admin/products/${productId}`, "POST", { status: "draft" })
    expect((await list()).status).toBe(404)
    expect((await post(review)).status).toBe(404)
    await admin(`/admin/products/${productId}`, "POST", { status: "published" })
    const channel = await admin<{ sales_channel: { id: string } }>("/admin/sales-channels", "POST", { name: `${stamp}-private` }); secondChannel = channel.sales_channel.id
    await admin(`/admin/products/${productId}`, "POST", { sales_channels: [{ id: secondChannel }] })
    expect((await list()).status).toBe(404)
    expect((await request("/store/products/prod_missing_review/reviews")).status).toBe(404)
    await admin(`/admin/products/${productId}`, "POST", { sales_channels: [{ id: channelId }] })
  })
})
