import { describe, expect, it } from "vitest"

/**
 * Unit-тесты чистой функции productsSeoValidation — серверная валидация
 * `metadata.seo` на всех путях записи через штатные workflow hooks
 * productsCreated/productsUpdated (этап 8.7.2, решение №53, закрытие
 * обхода 8.2 через CSV-импорт — находка №5 аудита 8.7.1).
 *
 * Проверяется СОБСТВЕННАЯ логика: переиспользование контракта
 * commerceSeoSchema без второй схемы, семантика undefined/""/null,
 * сохранение сторонних ключей metadata, корректная диагностика с
 * идентификацией товара. Внутренности zod и компенсации workflow-движка
 * не тестируются (последняя доказана живой пробой —
 * docs/catalog-import-export.md §5.1); интеграционное поведение —
 * tests/integration/admin-import-export.spec.ts.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface SeoHookModule {
  productsSeoValidation: (products: unknown) => {
    errorMessage: string | null
    ogFileIds: string[]
  }
}

async function loadModule(): Promise<SeoHookModule> {
  return (await importBackend(
    "workflows/hooks/products-seo-validation"
  )) as unknown as SeoHookModule
}

interface ProductLike {
  id?: string
  title?: string
  metadata?: unknown
}

const validSeo = {
  metaTitle: "Проба 872",
  metaDescription: "Корректный SEO",
  canonicalUrl: "https://example.com/probe-872",
  robotsIndex: true,
  robotsFollow: false,
}

const product = (metadata: unknown, title = "Товар пробы"): ProductLike => ({
  id: "prod_probe",
  title,
  metadata,
})

describe("productsSeoValidation: hook-валидация metadata.seo (8.7.2)", () => {
  it("пропускает товары без metadata и с metadata без seo", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(productsSeoValidation([]).errorMessage).toBeNull()
    expect(
      productsSeoValidation([product(undefined), product(null), product({})])
    ).toMatchObject({ errorMessage: null, ogFileIds: [] })
    expect(
      productsSeoValidation([product({ internalNote: "чужой ключ" })])
    ).toMatchObject({ errorMessage: null, ogFileIds: [] })
  })

  it("пропускает валидный seo и собирает ogFileId для проверки File Module", async () => {
    const { productsSeoValidation } = await loadModule()
    const result = productsSeoValidation([
      product({ seo: validSeo }),
      product({ seo: { ...validSeo, ogFileId: "file_ok", ogFileAlt: "alt" } }),
    ])
    expect(result.errorMessage).toBeNull()
    expect(result.ogFileIds).toEqual(["file_ok"])
  })

  it("семантика 8.2 сохранена: seo: null и seo: \"\" — не ошибка", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(productsSeoValidation([product({ seo: null })]).errorMessage).toBeNull()
    expect(productsSeoValidation([product({ seo: "" })]).errorMessage).toBeNull()
  })

  it("отвергает javascript:-URL в canonicalUrl (канал CSV обхода 8.2)", async () => {
    const { productsSeoValidation } = await loadModule()
    const result = productsSeoValidation([
      product({ seo: { canonicalUrl: "javascript:alert(1)" } }),
    ])
    expect(result.errorMessage).toMatch(/Товар «Товар пробы»/)
    expect(result.errorMessage).toMatch(/canonicalUrl/)
  })

  it("отвергает строковые robotsIndex/robotsFollow (типы)", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(
      productsSeoValidation([product({ seo: { robotsIndex: "true" } })])
        .errorMessage
    ).toMatch(/robotsIndex/)
    expect(
      productsSeoValidation([product({ seo: { robotsFollow: "no" } })]).errorMessage
    ).toMatch(/robotsFollow/)
  })

  it("отвергает неизвестные поля seo (strict-контракт 8.2)", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(
      productsSeoValidation([product({ seo: { evilField: 1 } })]).errorMessage
    ).toMatch(/evilField/)
  })

  it("отвергает не-объектный seo (строка/число/массив)", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(productsSeoValidation([product({ seo: "текст" })]).errorMessage).toMatch(
      /должен быть объектом/
    )
    expect(productsSeoValidation([product({ seo: 42 })]).errorMessage).toMatch(
      /должен быть объектом/
    )
    expect(productsSeoValidation([product({ seo: [1] })]).errorMessage).toMatch(
      /должен быть объектом/
    )
  })

  it("отвергает нарушение пары ogFileId/ogFileAlt", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(
      productsSeoValidation([product({ seo: { ogFileId: "file_x" } })]).errorMessage
    ).toMatch(/вместе/)
    expect(
      productsSeoValidation([product({ seo: { ogFileAlt: "alt без файла" } })])
        .errorMessage
    ).toMatch(/вместе/)
  })

  it("сохраняет сторонние ключи metadata рядом с валидным seo", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(
      productsSeoValidation([
        product({ seo: validSeo, internalNote: "остается", supplier: "acme" }),
      ]).errorMessage
    ).toBeNull()
  })

  it("идентифицирует первый проблемный товар (id — если нет title)", async () => {
    const { productsSeoValidation } = await loadModule()
    const result = productsSeoValidation([
      product({ seo: validSeo }),
      product({ seo: { robotsIndex: "x" } }, ""),
      product({ seo: { canonicalUrl: "javascript:x" } }),
    ])
    expect(result.errorMessage).toMatch(/Товар «prod_probe»/)
  })

  it("толерантен к не-массиву products (защита контракта hook)", async () => {
    const { productsSeoValidation } = await loadModule()
    expect(productsSeoValidation(undefined)).toMatchObject({
      errorMessage: null,
      ogFileIds: [],
    })
  })
})
