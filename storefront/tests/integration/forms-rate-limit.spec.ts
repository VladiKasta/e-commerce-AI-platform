import { afterAll, beforeAll, expect, it } from "vitest"
const base = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!
const stamp = `forms-abuse-${Date.now()}`
let token = "", id = ""
beforeAll(async () => {
  const auth = await fetch(`${base}/auth/user/emailpass`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }) })
  token = ((await auth.json()) as { token: string }).token
  const response = await fetch(`${base}/admin/forms`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ slug: stamp, title: stamp, active: true, fields: [{ key: "message", label: "Message", type: "text" }] }) })
  expect(response.status).toBe(201); id = ((await response.json()) as { form: { id: string } }).form.id
})
afterAll(async () => { if (id) await fetch(`${base}/admin/forms/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }) })
it("limits abuse via the existing distributed limiter; honeypot does not persist rows", async () => {
  let limited = false
  for (let i = 0; i < 11; i++) {
    const response = await fetch(`${base}/store/forms/${stamp}/submissions`, { method: "POST", headers: { "Content-Type": "application/json", "x-publishable-api-key": key, "Idempotency-Key": `${stamp}-${i}` }, body: JSON.stringify({ values: {}, honeypot: "bot" }) })
    if (response.status === 429) { expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0); limited = true; break }
    expect(response.status).toBe(202)
  }
  expect(limited).toBe(true)
  const list = await fetch(`${base}/admin/forms/${id}/submissions`, { headers: { Authorization: `Bearer ${token}` } })
  expect(((await list.json()) as { count: number }).count).toBe(0)
})
