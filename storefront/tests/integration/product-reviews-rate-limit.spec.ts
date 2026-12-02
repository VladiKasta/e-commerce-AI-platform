import { beforeAll, expect, it } from "vitest"
const base = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!
let token = "", productId = ""
beforeAll(async () => {
  const email = `review-abuse-${Date.now()}@example.test`, password = "Review-Abuse-Test-123!"
  const headers = { "Content-Type": "application/json", "x-publishable-api-key": key }
  const register = await fetch(`${base}/auth/customer/emailpass/register`, { method: "POST", headers, body: JSON.stringify({ email, password }) })
  expect(register.status).toBe(200)
  const identity = await register.json() as { token: string }
  const customer = await fetch(`${base}/store/customers`, { method: "POST", headers: { ...headers, Authorization: `Bearer ${identity.token}` }, body: JSON.stringify({ email }) })
  expect(customer.status).toBe(200)
  const login = await fetch(`${base}/auth/customer/emailpass`, { method: "POST", headers, body: JSON.stringify({ email, password }) })
  token = ((await login.json()) as { token: string }).token
  const products = await fetch(`${base}/store/products?limit=1`, { headers })
  productId = ((await products.json()) as { products: Array<{ id: string }> }).products[0].id
})
it("limits repeated authenticated abuse without creating reviews for an unverified buyer", async () => {
  for (let i = 0; i < 11; i++) {
    const response = await fetch(`${base}/store/products/${productId}/reviews`, { method: "POST", headers: { "Content-Type": "application/json", "x-publishable-api-key": key, Authorization: `Bearer ${token}` }, body: JSON.stringify({ rating: 5, title: "Spam", body: "No purchase" }) })
    if (i < 10) expect(response.status).toBe(403)
    else { expect(response.status).toBe(429); expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0) }
  }
  const response = await fetch(`${base}/store/products/${productId}/reviews`, { headers: { "x-publishable-api-key": key } })
  const data = await response.json() as { count: number }
  expect(data.count).toBe(0)
})
