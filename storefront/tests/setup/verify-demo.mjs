// Read-only preflight, before Vitest: assert that fresh seed/index and Nuxt are usable.
const key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
async function get(base, path) {
  const response = await fetch(`${base}${path}`, { headers: { "x-publishable-api-key": key }, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`Demo preflight ${path}: HTTP ${response.status}`)
  return response.json()
}
const medusa = process.env.NUXT_MEDUSA_URL
const products = await get(medusa, "/store/products?limit=100")
if (products.count !== 12 || products.products.length !== 12 || products.products.some(p => p.handle.startsWith("loadtest"))) throw new Error("Expected a fresh 12-product demo store; refusing integration tests")
const catalog = await get(medusa, "/store/catalog?limit=100")
if (catalog.pagination.total !== 12 || catalog.products.length !== 12) throw new Error("Demo search index has not converged to 12 products")
await get(process.env.TEST_STOREFRONT_URL, "/api/content/pages/about")
await get(process.env.TEST_STOREFRONT_URL, "/api/commerce-seo/product/hudi-polyarnoe")
console.log(`Demo preflight OK: PostgreSQL/API=12, catalog=12; Nuxt=${process.env.TEST_STOREFRONT_URL}, Medusa=${medusa}`)

// Warm actual SSR routes before the test clock starts (Nuxt dev compiles them lazily).
const news = await get(process.env.TEST_STOREFRONT_URL, "/api/content/news?limit=1")
for (const path of ["/about", "/news", ...(news.items[0] ? [`/news/${news.items[0].slug}`] : [])]) {
  const response = await fetch(`${process.env.TEST_STOREFRONT_URL}${path}`, { signal: AbortSignal.timeout(15000) })
  if (response.status !== 200) throw new Error(`SSR preflight ${path}: HTTP ${response.status}`)
}
