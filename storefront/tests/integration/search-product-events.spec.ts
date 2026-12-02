import { afterAll, beforeAll, describe, expect, it } from "vitest"

const base = process.env.NUXT_MEDUSA_URL ?? "http://localhost:9000"
const meili = process.env.MEILISEARCH_HOST ?? "http://meilisearch:7700"
const key = process.env.MEILISEARCH_MASTER_KEY
const stamp = `search-events-${Date.now()}`
let token = "", index = "", productId = "", variantId = "", removedVariant = "", itemId = "", locationId = "", categoryId = ""
type Doc = Record<string, unknown>
type Product = { id: string; title: string; variants: Array<{ id: string; inventory_items?: Array<{ inventory_item_id: string }> }> }
async function api<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const res = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const data = await res.json()
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${JSON.stringify(data)}`)
  return data as T
}
async function docs(): Promise<Doc[]> {
  const res = await fetch(`${meili}/indexes/${index}/documents/fetch`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ filter: `product_id = "${productId}"`, limit: 100 }) })
  if (!res.ok) throw new Error(await res.text())
  return ((await res.json()) as { results: Doc[] }).results
}
async function eventually(predicate: (rows: Doc[]) => boolean): Promise<Doc[]> {
  const deadline = Date.now() + 4000
  let rows: Doc[]
  do {
    rows = await docs()
    if (predicate(rows)) return rows
    await new Promise(resolve => setTimeout(resolve, 100))
  } while (Date.now() < deadline)
  throw new Error(`Projection did not converge: ${JSON.stringify(rows)}`)
}
beforeAll(async () => {
  if (!key || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) throw new Error("Requires make test environment")
  token = (await api<{ token: string }>("/auth/user/emailpass", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).token
  // Discover the database-confirmed active index BEFORE creating the fixture.
  const baseline = await api<{ summary: { physicalName: string } }>("/admin/search/reconcile", {})
  index = baseline.summary.physicalName
  const channels = await api<{ sales_channels: Array<{ id: string }> }>("/admin/sales-channels")
  const locations = await api<{ stock_locations: Array<{ id: string }> }>("/admin/stock-locations")
  locationId = locations.stock_locations[0].id
  const created = await api<{ product: Product }>("/admin/products", {
    title: stamp, handle: stamp, status: "published", sales_channels: [{ id: channels.sales_channels[0].id }],
    options: [{ title: "Size", values: ["One", "Two"] }],
    variants: ["One", "Two"].map(size => ({ title: size, sku: `${stamp}-${size}`, options: { Size: size }, manage_inventory: true, prices: [{ currency_code: "rub", amount: 100 }, { currency_code: "usd", amount: 2 }] })),
  })
  productId = created.product.id
  variantId = created.product.variants[0].id
  removedVariant = created.product.variants[1].id
  const expanded = await api<{ product: Product }>(`/admin/products/${productId}?fields=id,title,variants.id,variants.inventory_items.inventory_item_id`)
  itemId = expanded.product.variants.find(row => row.id === variantId)?.inventory_items?.[0]?.inventory_item_id ?? ""
  expect(itemId).toBeTruthy()
})
afterAll(async () => {
  if (productId) await api(`/admin/products/${productId}`, undefined, "DELETE")
  if (categoryId) await api(`/admin/product-categories/${categoryId}`, undefined, "DELETE")
})
describe("Штатная автоматическая индексация опубликованного товара без reconcile", () => {
  it("создание: все варианты и валюты появляются по событию", async () => {
    await eventually(rows => rows.length === 4 && rows.every(row => row.title === stamp))
  })
  it("одновременные изменения: индекс соответствует окончательному состоянию PostgreSQL", async () => {
    await Promise.all([api(`/admin/products/${productId}`, { title: `${stamp}-a` }), api(`/admin/products/${productId}`, { title: `${stamp}-b` })])
    const actual = await api<{ product: Product }>(`/admin/products/${productId}?fields=id,title`)
    await eventually(rows => rows.length === 4 && rows.every(row => row.title === actual.product.title))
  })
  it("изменение цены и удаление валюты: старый документ исчезает", async () => {
    await api(`/admin/products/${productId}/variants/${variantId}`, { prices: [{ currency_code: "rub", amount: 456 }] })
    await eventually(rows => rows.length === 3 && rows.filter(row => row.variant_id === variantId).every(row => row.currency_code === "rub" && row.price === 456))
  })
  it("изменение остатков: наличие обновляется автоматически", async () => {
    await api(`/admin/inventory-items/${itemId}/location-levels`, { location_id: locationId, stocked_quantity: 5 })
    await eventually(rows => rows.filter(row => row.variant_id === variantId).every(row => row.in_stock === true))
    await api(`/admin/inventory-items/${itemId}/location-levels/${locationId}`, { stocked_quantity: 0 })
    await eventually(rows => rows.filter(row => row.variant_id === variantId).every(row => row.in_stock === false))
  })
  it("изменение категории: обработчик использует штатный relation-фильтр", async () => {
    const created = await api<{ product_category: { id: string } }>("/admin/product-categories", { name: stamp, handle: stamp, is_active: true })
    categoryId = created.product_category.id
    await api(`/admin/products/${productId}`, { categories: [{ id: categoryId }] })
    const stored = await api<{ product: { categories: Array<{ id: string }> } }>(`/admin/products/${productId}?fields=id,*categories`)
    expect(stored.product.categories.map(category => category.id)).toContain(categoryId)
    await eventually(rows => rows.length === 3 && rows.every(row => (row.category_handles as string[]).includes(stamp)))
    await api(`/admin/product-categories/${categoryId}`, { handle: `${stamp}-changed` })
    await eventually(rows => rows.length === 3 && rows.every(row => (row.category_handles as string[]).includes(`${stamp}-changed`)))
  })
  it("удаление варианта: его документы удаляются без потери оставшегося варианта", async () => {
    await api(`/admin/products/${productId}/variants/${removedVariant}`, undefined, "DELETE")
    await eventually(rows => rows.length === 1 && rows[0].variant_id === variantId)
  })
  it("снятие с публикации, повторная публикация и удаление", async () => {
    await api(`/admin/products/${productId}`, { status: "draft" })
    await eventually(rows => rows.length === 0)
    await api(`/admin/products/${productId}`, { status: "published" })
    await eventually(rows => rows.length === 1)
    await api(`/admin/products/${productId}`, undefined, "DELETE")
    await eventually(rows => rows.length === 0)
  })
})
