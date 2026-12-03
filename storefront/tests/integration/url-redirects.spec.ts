import { afterAll, beforeAll, describe, expect, it } from "vitest"
const base = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!, stamp = `redirect-${Date.now()}`
let token = ""
const cleanup: string[] = []
type Result = { status: number; body: Record<string, unknown> }
async function request(path: string, method = "GET", body?: unknown, auth = true): Promise<Result> {
  const res = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${token}` } : { "x-publishable-api-key": key }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: res.status, body: await res.json() }
}
function record(result: Result, field: string): { id: string; [key: string]: unknown } { return result.body[field] as { id: string; [key: string]: unknown } }
async function resolve(path: string) { return await request(`/store/url-redirects/resolve?${new URLSearchParams({ path })}`, "GET", undefined, false) }
beforeAll(async () => {
  const auth = await request("/auth/user/emailpass", "POST", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }, false)
  expect(auth.status).toBe(200); token = auth.body.token as string
})
afterAll(async () => { for (const path of cleanup.reverse()) expect((await request(path, "DELETE")).status).toBe(200) })
describe("URL Redirects: native workflows and CMS, isolated store", () => {
  it("requires Admin authentication and rejects external destinations", async () => {
    expect((await request("/admin/url-redirects", "GET", undefined, false)).status).toBe(401)
    expect((await request("/admin/url-redirects", "POST", { from_path: "//evil.test", target_type: "page", target_id: "missing" })).status).toBe(400)
    expect((await resolve("/%2f%2fevil.test")).status).toBe(400)
  })
  for (const type of ["product", "category", "collection", "page", "news"] as const) {
    it(`${type}: captures successive native URL changes, resolves one hop and consumes self aliases`, async () => {
      const a = `${stamp}-${type}-a`, b = `${stamp}-${type}-b`, c = `${stamp}-${type}-c`
      const endpoint = { product: "/admin/products", category: "/admin/product-categories", collection: "/admin/collections", page: "/admin/content/pages", news: "/admin/content/news" }[type]
      const field = { product: "product", category: "product_category", collection: "collection", page: "content_page", news: "content_news" }[type]
      let channels: string[] = []
      if (type === "product") { const sales = await request("/admin/sales-channels"); channels = (sales.body.sales_channels as Array<{ id: string }>).map(row => row.id) }
      const initial = type === "product" ? { title: a, handle: a, status: "published", sales_channels: channels.map(id => ({ id })), options: [{ title: "Size", values: ["M"] }] } : type === "category" ? { name: a, handle: a, is_active: true, is_internal: false } : type === "collection" ? { title: a, handle: a } : { title: a, slug: a, body: "Example", status: "published" }
      const created = await request(endpoint, "POST", initial)
      expect(created.status, JSON.stringify(created.body)).toBe(type === "page" || type === "news" ? 201 : 200)
      const id = record(created, field).id, path = `${endpoint}/${id}`; cleanup.push(path)
      const url = (slug: string) => type === "product" ? `/product/${slug}` : type === "category" ? `/catalog?category=${slug}` : type === "collection" ? `/catalog?collection=${slug}` : type === "news" ? `/news/${slug}` : `/${slug}`
      for (const slug of [b, c]) expect((await request(path, "POST", { [type === "page" || type === "news" ? "slug" : "handle"]: slug })).status).toBe(200)
      for (const old of [a, b]) expect((await resolve(url(old))).body).toEqual({ redirect: { from_path: url(old), location: url(c), status_code: 301 } })
      expect((await resolve(url(c))).body).toEqual({ redirect: null })
      const duplicate = await request("/admin/url-redirects", "POST", { from_path: url(a), target_type: type, target_id: id }); expect(duplicate.status).toBe(409)
      const live = await request("/admin/url-redirects", "POST", { from_path: url(c), target_type: type, target_id: id }); expect(live.status).toBe(409)
      const alias = await request("/admin/url-redirects", "POST", { from_path: `/${a}-manual`, target_type: type, target_id: id, comment: stamp })
      expect(alias.status).toBe(201); const aliasId = record(alias, "redirect").id; cleanup.push(`/admin/url-redirects/${aliasId}`)
      expect((await request(`/admin/url-redirects?q=${a}-manual&origin=manual&active=true&target_type=${type}`)).body.count).toBe(1)
      expect((await request(`/admin/url-redirects/${aliasId}`, "POST", { active: false })).status).toBe(200)
      expect((await resolve(`/${a}-manual`)).body).toEqual({ redirect: null })
      expect((await request(`/admin/url-redirects/${aliasId}`, "POST", { active: true })).status).toBe(200)
      expect((await request(path, "POST", { [type === "page" || type === "news" ? "slug" : "handle"]: a })).status).toBe(200)
      expect((await resolve(url(a))).body).toEqual({ redirect: null })
      expect((await resolve(url(b))).body).toEqual({ redirect: { from_path: url(b), location: url(a), status_code: 301 } })
      expect(JSON.stringify((await resolve(`/${a}-manual`)).body)).not.toContain(id)
      const renameKey = type === "page" || type === "news" ? "slug" : "handle"
      const concurrent = await Promise.all([b, c].map(value => request(path, "POST", { [renameKey]: value })))
      expect(concurrent.map(r => r.status)).toEqual([200, 200])
      const current = record(await request(path), field)[renameKey] as string
      expect((await request(path, "POST", { [renameKey]: current })).status).toBe(200)
      for (const previous of [a, b, c]) expect((await resolve(url(previous))).body).toEqual({ redirect: previous === current ? null : { from_path: url(previous), location: url(current), status_code: 301 } })
      if (type === "category") {
        expect((await request(path, "POST", { is_internal: true })).status).toBe(200)
        expect((await resolve(`/${a}-manual`)).body).toEqual({ redirect: null })
      }
      if (type === "product") {
        expect((await request(path, "POST", { sales_channels: [] })).status).toBe(200)
        expect((await resolve(`/${a}-manual`)).body).toEqual({ redirect: null })
      }
      if (type === "product" || type === "page" || type === "news") {
        expect((await request(path, "POST", { status: "draft" })).status).toBe(200)
        expect((await resolve(`/${a}-manual`)).body).toEqual({ redirect: null })
      }
    })
  }
  it("serializes conflicting CMS URLs and concurrent partial alias edits", async () => {
    const ids: string[] = []
    for (const suffix of ["left", "right"]) {
      const created = await request("/admin/content/pages", "POST", { slug: `${stamp}-${suffix}`, title: suffix, body: "Text", status: "published" })
      expect(created.status).toBe(201)
      const id = record(created, "content_page").id; ids.push(id); cleanup.push(`/admin/content/pages/${id}`)
    }
    const race = await Promise.all(ids.map(id => request(`/admin/content/pages/${id}`, "POST", { slug: `${stamp}-shared` })))
    expect(race.map(r => r.status).sort()).toEqual([200, 400])
    const loser = ids[race.findIndex(r => r.status === 400)]
    const original = record(await request(`/admin/content/pages/${loser}`), "content_page").slug as string
    const alias = await request("/admin/url-redirects", "POST", { from_path: `/${stamp}-parallel`, target_type: "page", target_id: loser })
    expect(alias.status).toBe(201)
    const aliasId = record(alias, "redirect").id; cleanup.push(`/admin/url-redirects/${aliasId}`)
    const updates = await Promise.all([request(`/admin/url-redirects/${aliasId}`, "POST", { active: false }), request(`/admin/url-redirects/${aliasId}`, "POST", { comment: "concurrent edit" })])
    expect(updates.map(r => r.status)).toEqual([200, 200])
    expect(record(await request(`/admin/url-redirects/${aliasId}`), "redirect")).toMatchObject({ active: false, comment: "concurrent edit" })
    expect((await request(`/admin/content/pages/${loser}`, "POST", { slug: `${original}-new` })).status).toBe(200)
    const stolen = await request("/admin/content/pages", "POST", { slug: original, title: "Cannot steal history", body: "Text" })
    expect(stolen.status).toBe(409)
    expect((await request(`/admin/url-redirects/${aliasId}`, "POST", { active: true })).status).toBe(200)
    expect((await request(`/admin/content/pages/${loser}`, "DELETE")).status).toBe(200)
    cleanup.splice(cleanup.indexOf(`/admin/content/pages/${loser}`), 1)
    expect((await resolve(`/${stamp}-parallel`)).body).toEqual({ redirect: null })
  })

})
