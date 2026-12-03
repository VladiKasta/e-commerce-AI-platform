import ts from "typescript"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope, nextTick, reactive, ref, type ComputedRef, type Ref } from "vue"
import type { HttpTypes } from "@medusajs/types"
import type { CatalogQuery } from "#shared/types/catalog"
import { CommerceError } from "#shared/utils/commerce-error"
import { commerceQueryKey } from "~/utils/commerce-query"
import { catalogQueryFromUrl, catalogQueryToUrl, normalizeCatalogQuery } from "~/utils/catalog-query"
import { usePagination } from "~/composables/usePagination"
import { useFilters } from "~/composables/useFilters"
import { useProducts } from "~/composables/useProducts"
import { useProduct } from "~/composables/useProduct"
import { useProductVariants } from "~/composables/useProductVariants"
import { useCategories } from "~/composables/useCategories"
import { useCollections } from "~/composables/useCollections"
import { useCatalog } from "~/composables/useCatalog"
import { useSearch } from "~/composables/useSearch"
import { useSearchSuggestions } from "~/composables/useSearchSuggestions"

interface Registration { key: ComputedRef<string>; load: (app: unknown, context: { signal: AbortSignal }) => Promise<unknown> }
const registrations: Registration[] = []
let regionId: Ref<string | null>
let route: { query: Record<string, string | undefined> }
const commerce = {
  products: { list: vi.fn(), getByHandle: vi.fn() }, categories: { list: vi.fn() }, collections: { list: vi.fn() },
  catalog: { list: vi.fn() }, search: { list: vi.fn(), suggestions: vi.fn() },
}
vi.mock("~/composables/useCommerce", () => ({ useCommerce: () => commerce }))
vi.mock("~/composables/useStore", () => ({ useStore: () => ({ regionId }) }))
vi.mock("#app", () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: async ({ query }: { query: typeof route.query }) => { route.query = query } }),
  useAsyncData: (key: Registration["key"], load: Registration["load"]) => { const registration = { key, load }; registrations.push(registration); return registration },
  createError: (value: { message: string }) => Object.assign(new Error(value.message), value),
}))
let scope: ReturnType<typeof effectScope>
const latest = () => registrations[registrations.length - 1]!
const signal = () => AbortSignal.abort()
beforeEach(() => {
  registrations.length = 0
  regionId = ref("reg_one")
  route = reactive({ query: {} })
  scope = effectScope()
  vi.clearAllMocks()
})
afterEach(() => { scope.stop(); vi.useRealTimers() })

describe("Публичные контракты и URL", () => {
  it("frontend CatalogResponse совместим с реальным backend-контрактом", () => {
    const folder = mkdtempSync(join(tmpdir(), "catalog-contract-"))
    const path = join(folder, "contract.ts")
    const backend = `${process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"}/types/catalog.ts`
    const frontend = fileURLToPath(new URL("../../shared/types/catalog.ts", import.meta.url))
    writeFileSync(path, `import type * as B from ${JSON.stringify(backend)}; import type * as F from ${JSON.stringify(frontend)};
      type Assert<T extends true> = T;
      type Check = [Assert<B.CatalogResponse extends F.CatalogResponse ? true : false>, Assert<F.CatalogResponse extends B.CatalogResponse ? true : false>, Assert<B.CatalogQuery extends F.CatalogQuery ? true : false>, Assert<F.CatalogQuery extends B.CatalogQuery ? true : false>];`)
    try {
      const program = ts.createProgram([path], { strict: true, noEmit: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true })
      expect(ts.getPreEmitDiagnostics(program).map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"))).toEqual([])
    } finally { rmSync(folder, { recursive: true }) }
  })
  it("ключи детерминированы и разделяют контекст/операции", () => {
    expect(commerceQueryKey("catalog", { b: 2, a: 1 })).toBe(commerceQueryKey("catalog", { a: 1, b: 2 }))
    expect(commerceQueryKey("catalog", { region_id: "one" })).not.toBe(commerceQueryKey("catalog", { region_id: "two" }))
    expect(commerceQueryKey("product", "one")).not.toBe(commerceQueryKey("product", "two"))
  })
  it("URL round-trip сохраняет false, zero, фасеты и посторонний query", () => {
    const params: CatalogQuery = { limit: 6, offset: 12, price_min: 0, in_stock: false, filter: { brand: ["b", "a", "a"] }, sort: "price_asc" }
    const encoded = catalogQueryToUrl({ utm: "keep", "filter[old]": "old", page: "9" }, params)
    expect(encoded).toMatchObject({ utm: "keep", page: 3, limit: 6, price_min: "0", in_stock: "false", "filter[brand]": "a,b" })
    expect(encoded).not.toHaveProperty("filter[old]")
    const stringQuery = Object.fromEntries(Object.entries(encoded).map(([key, value]) => [key, String(value)]))
    expect(catalogQueryFromUrl(stringQuery)).toEqual(normalizeCatalogQuery(params))
  })
  it("невалидная пагинация и неизвестная сортировка не ломают URL-парсер", () => {
    expect(catalogQueryFromUrl({ page: "-2", limit: "0", sort: "unsupported", price_min: "oops" })).toEqual({ limit: 24, offset: 0, filter: undefined })
    expect(catalogQueryFromUrl({ limit: "1000", page: "2" }).offset).toBe(100)
  })
})

describe("usePagination/useFilters", () => {
  it("локальная пагинация реактивна, не меняет другой экземпляр и сбрасывает страницу при limit", async () => {
    const total = ref(100)
    const pager = usePagination(total, { limit: 10 })
    const other = usePagination(1)
    await pager.setPage(3)
    expect(pager.offset.value).toBe(20)
    expect(other.page.value).toBe(1)
    total.value = 25
    expect(pager.totalPages.value).toBe(3)
    expect(pager.hasNext.value).toBe(false)
    await pager.setLimit(5)
    expect(pager.page.value).toBe(1)
  })
  it("URL pagination реагирует на back/forward и сохраняет фильтры", async () => {
    route.query = { page: "3", "filter[brand]": "a" }
    const pager = scope.run(() => usePagination(100, { syncUrl: true, limit: 10 }))!
    expect(pager.offset.value).toBe(20)
    await pager.previous()
    expect(route.query).toMatchObject({ page: "2", "filter[brand]": "a" })
    route.query = { page: "5" }
    expect(pager.page.value).toBe(5)
  })
  it("фильтры сбрасывают page, не теряют соседние изменения и реагируют на регион", async () => {
    route.query = { page: "4", utm: "keep" }
    const filters = scope.run(() => useFilters())!
    await Promise.all([filters.setFilter("brand", ["a"]), filters.setFilter("size", ["M"])])
    expect(filters.query.value.filter).toEqual({ brand: ["a"], size: ["M"] })
    expect(route.query.utm).toBe("keep")
    expect(filters.query.value.offset).toBe(0)
    await filters.setPage(3)
    regionId.value = "reg_two"
    await nextTick()
    expect(filters.query.value.offset).toBe(0)
    await filters.reset()
    expect(filters.query.value.filter).toBeUndefined()
    expect(route.query.utm).toBe("keep")
  })
})

describe("Загрузки composables — собственная маршрутизация и реактивные ключи", () => {
  it("useProducts использует текущий/явный регион, передает signal и меняет ключ", async () => {
    const params = ref({ limit: 6, offset: 0 })
    scope.run(() => useProducts(params))
    const before = latest().key.value
    const controller = new AbortController()
    await latest().load(null, { signal: controller.signal })
    expect(commerce.products.list).toHaveBeenCalledWith({ limit: 6, offset: 0, region_id: "reg_one", signal: controller.signal })
    params.value.offset = 6
    expect(latest().key.value).not.toBe(before)
    const pageKey = latest().key.value
    regionId.value = "reg_two"
    expect(latest().key.value).not.toBe(pageKey)
    scope.run(() => useProducts({ region_id: "explicit" }))
    await latest().load(null, { signal: signal() })
    expect(commerce.products.list.mock.lastCall?.[0].region_id).toBe("explicit")
  })
  it("useProduct оборачивает null, запрашивает рассчитанную доступность, handle меняет ключ", async () => {
    commerce.products.getByHandle.mockResolvedValue(null)
    const handle = ref("first")
    scope.run(() => useProduct(handle))
    const first = latest().key.value
    expect(await latest().load(null, { signal: signal() })).toEqual({ product: null })
    expect(commerce.products.getByHandle.mock.lastCall?.[1].fields).toContain("inventory_quantity")
    handle.value = "second"
    expect(latest().key.value).not.toBe(first)
  })
  it("useCategories/useCollections направляются в существующие группы и различают параметры", async () => {
    for (const [hook, method] of [[useCategories, commerce.categories.list], [useCollections, commerce.collections.list]] as const) {
      scope.run(() => hook({ limit: 2 }))
      await latest().load(null, { signal: signal() })
      expect(method).toHaveBeenCalledWith({ limit: 2, signal: expect.any(AbortSignal) })
    }
    expect(registrations[0]!.key.value).not.toBe(registrations[1]!.key.value)
  })
  it("useCatalog нормализует значения-множества для ключа, без пересчета фасетов", async () => {
    const params = ref<CatalogQuery>({ filter: { brand: ["b", "a"] }, in_stock: false })
    scope.run(() => useCatalog(params))
    const before = latest().key.value
    params.value.filter = { brand: ["a", "b", "a"] }
    expect(latest().key.value).toBe(before)
    await latest().load(null, { signal: signal() })
    expect(commerce.catalog.list.mock.lastCall?.[0]).toMatchObject({ filter: { brand: ["a", "b"] }, in_stock: false, region_id: "reg_one" })
  })
  it("useSearch не запрашивает пустую строку, отправляет trimmed q и сохраняет server error code", async () => {
    const q = ref(" ")
    scope.run(() => useSearch(q))
    expect(await latest().load(null, { signal: signal() })).toMatchObject({ products: [] })
    expect(commerce.search.list).not.toHaveBeenCalled()
    q.value = " shirt "
    commerce.search.list.mockRejectedValue(new CommerceError("Unavailable", { statusCode: 503, code: "search_unavailable" }))
    await expect(latest().load(null, { signal: signal() })).rejects.toMatchObject({ data: { statusCode: 503, code: "search_unavailable" } })
  })
  it("подсказки немедленно инвалидируют старый ключ и отправляют только последний текст после debounce", async () => {
    vi.useFakeTimers()
    const q = ref("a")
    scope.run(() => useSearchSuggestions(q, { debounceMs: 200 }))
    const before = latest().key.value
    q.value = "ab"
    expect(latest().key.value).not.toBe(before)
    await latest().load(null, { signal: signal() })
    expect(commerce.search.suggestions).not.toHaveBeenCalled()
    q.value = "abc"
    await vi.advanceTimersByTimeAsync(200)
    await latest().load(null, { signal: signal() })
    expect(commerce.search.suggestions).toHaveBeenCalledExactlyOnceWith({ q: "abc", region_id: "reg_one", signal: expect.any(AbortSignal) })
  })
})

function product(id = "p1"): HttpTypes.StoreProduct {
  // Deliberately minimal Store API fixture; unrelated mandatory DTO fields are not exercised.
  return { id, options: [{ id: "size", values: [{ value: "M" }, { value: "L" }] }], variants: [
    { id: "m", options: [{ option_id: "size", value: "M" }], manage_inventory: true, inventory_quantity: 2, calculated_price: { calculated_amount: 10, currency_code: "rub" } },
    { id: "l", options: [{ option_id: "size", value: "L" }], manage_inventory: true, inventory_quantity: 0 },
  ] } as HttpTypes.StoreProduct
}
describe("useProductVariants", () => {
  it("выбирает точный вариант, серверную цену и наличие; несовместимые значения не подставляет", () => {
    const selection = scope.run(() => useProductVariants(product()))!
    expect(selection.selectedVariant.value).toBeNull()
    selection.selectOption("size", "M")
    expect(selection.selectedVariant.value?.id).toBe("m")
    expect(selection.price.value?.calculated_amount).toBe(10)
    expect(selection.inStock.value).toBe(true)
    selection.selectOption("size", "L")
    expect(selection.inStock.value).toBe(false)
    selection.selectOption("size", "invalid")
    expect(selection.selectedVariant.value?.id).toBe("l")
  })
  it("смена товара очищает выбор; два экземпляра не делят состояние; неизвестные остатки не считаются нулем", async () => {
    const source = ref(product())
    const one = scope.run(() => useProductVariants(source))!
    const two = scope.run(() => useProductVariants(source))!
    one.selectOption("size", "M")
    expect(two.selectedVariant.value).toBeNull()
    source.value = product("p2")
    await nextTick()
    expect(one.selectedVariant.value).toBeNull()
    source.value.variants![0]!.inventory_quantity = undefined
    one.selectOption("size", "M")
    expect(one.inStock.value).toBeNull()
  })
})

it('pagination can cap a URL limit for content listings without changing its default contract', () => {
  route.query = { page: '2', limit: '1000' }
  const pagination = scope.run(() => usePagination(500, { syncUrl: true, limit: 10, maxLimit: 100 }))!
  expect(pagination.limit.value).toBe(100)
  expect(pagination.offset.value).toBe(100)
  expect(pagination.totalPages.value).toBe(5)
})
