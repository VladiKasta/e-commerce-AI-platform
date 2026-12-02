import { beforeAll, describe, expect, it } from "vitest"
import { createCommerceClient } from "#shared/utils/commerce-client"
import type { CommerceClient } from "#shared/types/commerce"

/** Read-only: never creates customers, carts, orders or changes stock. */
let commerce: CommerceClient
let regionId: string
beforeAll(async () => {
  commerce = createCommerceClient({
    baseUrl: process.env.NUXT_MEDUSA_URL ?? "http://localhost:9000",
    publishableKey: process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? process.env.MEDUSA_PUBLISHABLE_KEY,
  })
  const regions = await commerce.regions.list()
  regionId = (regions.regions.find(region => region.currency_code === "rub") ?? regions.regions[0])!.id
})
describe("Public SDK against running Medusa — GET only", () => {
  it("штатные товары и handle lookup возвращают региональные calculated prices и inventory_quantity", async () => {
    const { products } = await commerce.products.list({ region_id: regionId, limit: 1 })
    expect(products.length).toBe(1)
    const product = await commerce.products.getByHandle(products[0]!.handle!, { region_id: regionId, fields: "+variants.inventory_quantity" })
    expect(product?.id).toBe(products[0]!.id)
    expect(product?.variants?.some(variant => variant.calculated_price?.currency_code)).toBe(true)
    expect(await commerce.products.getByHandle("stage9-missing-product-read-only", { region_id: regionId })).toBeNull()
  })
  it("категории и коллекции читаются штатными методами", async () => {
    expect(Array.isArray((await commerce.categories.list({ limit: 2 })).product_categories)).toBe(true)
    expect(Array.isArray((await commerce.collections.list({ limit: 2 })).collections)).toBe(true)
  })
  it("каталог, поиск, подсказки и точные фасеты проходят через клиент", async () => {
    const catalog = await commerce.catalog.list({ region_id: regionId, limit: 2, price_min: 0, in_stock: true })
    expect(catalog.products.length).toBeLessThanOrEqual(2)
    expect(catalog.pagination.limit).toBe(2)
    expect(catalog.facets.length).toBeGreaterThan(0)
    const search = await commerce.search.list({ q: "футболка", region_id: regionId, limit: 2 })
    expect(search.pagination.total).toBeGreaterThan(0)
    const suggestions = await commerce.search.suggestions({ q: "фут", region_id: regionId })
    expect(Array.isArray(suggestions.suggestions)).toBe(true)
  })
})
