import { describe, expect, it } from "vitest"

/**
 * Unit-тесты серверного SEO-контракта коммерческих сущностей (этап 8.2,
 * решение №49): общая схема `commerceSeoSchema` (`metadata.seo`) и чистые
 * функции middleware валидации штатных Admin-маршрутов.
 *
 * Проверяется СОБСТВЕННАЯ логика (Test Our Code, Not Dependencies):
 * - контракт полей (переиспользованные правила contentSeoSchema 7.5 +
 *   аддитивные seoText/seoTextPosition);
 * - семантика значений ключа seo (undefined/""/null — пропуск; объект —
 *   строгая схема; прочее — ошибка) — middleware-уровень;
 * - сбор metadata из прямых тел и batch-массивов;
 * - совместимость контентной схемы (contentSeoSchema не принимает
 *   коммерческие поля — CMS API 7.5 не изменились).
 *
 * Внутренности zod/Medusa не тестируются. Интеграционное поведение
 * (живые маршруты, ogFileId, guard файлов) — integration/admin-commerce-seo.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface ZodResult {
  success: boolean
  data?: Record<string, unknown>
}

interface SeoSchemaModule {
  commerceSeoSchema: { safeParse: (input: unknown) => ZodResult }
  contentSeoSchema: { safeParse: (input: unknown) => ZodResult }
  SEO_TEXT_LIMIT: number
  SEO_TEXT_POSITIONS: readonly string[]
}

interface SeoMiddlewareModule {
  collectMetadataRecords: (body: unknown) => unknown[]
  seoValidationErrorMessage: (metadata: unknown) => string | null
  reconstructCategoryMetadata: (stored: unknown, payload: unknown) => Record<string, unknown>
}

const validSeo = {
  metaTitle: "Meta title",
  metaDescription: "Meta description",
  h1: "Пользовательский H1",
  canonicalUrl: "https://example.com/product",
  robotsIndex: false,
  robotsFollow: true,
  ogFileId: "file_01EXAMPLE",
  ogFileAlt: "Описание изображения",
  seoText: "## Заголовок\n\nАбзац со [ссылкой](https://example.com) и картинкой ![alt](/static/x.png).",
  seoTextPosition: "before",
}

describe("commerceSeoSchema: контракт metadata.seo (8.2)", () => {
  it("принимает полный валидный объект", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    const parsed = commerceSeoSchema.safeParse(validSeo)
    expect(parsed.success).toBe(true)
    expect(parsed.data?.robotsIndex).toBe(false)
  })

  it("принимает частичные объекты и пустой объект", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse({ metaTitle: "T" }).success).toBe(true)
    expect(commerceSeoSchema.safeParse({}).success).toBe(true)
  })

  it("undefined допустим схемой (не SEO-операция)", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse(undefined).success).toBe(true)
  })

  it("null НЕ проходит схему (null терпится middleware-уровнем ДО схемы)", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse(null).success).toBe(false)
  })

  it("неизвестные SEO-поля отвергаются (strict)", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(
      commerceSeoSchema.safeParse({ metaTitle: "T", keywords: "a, b" }).success
    ).toBe(false)
    expect(commerceSeoSchema.safeParse({ seoTextPosition2: "after" }).success).toBe(false)
  })

  it("типы полей: строка/число вместо boolean, число вместо строки", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse({ robotsIndex: "false" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ metaTitle: 123 }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ seoTextPosition: 0 }).success).toBe(false)
  })

  it("явный false сохраняется как значение (false ≠ отсутствие)", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    const parsed = commerceSeoSchema.safeParse({ robotsIndex: false, robotsFollow: false })
    expect(parsed.success).toBe(true)
    expect(parsed.data).toEqual({ robotsIndex: false, robotsFollow: false })
  })

  it("однострочные поля без управляющих символов и переносов", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse({ metaTitle: "две\nстроки" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ metaDescription: "символ\u0007" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ h1: "" }).success).toBe(false)
  })

  it("canonicalUrl: только http(s) и путь от корня", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse({ canonicalUrl: "javascript:alert(1)" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ canonicalUrl: "data:text/html,<b>" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ canonicalUrl: "//evil.example/x" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ canonicalUrl: "https://ok.example/x" }).success).toBe(true)
    expect(commerceSeoSchema.safeParse({ canonicalUrl: "/catalog" }).success).toBe(true)
    expect(commerceSeoSchema.safeParse({ canonicalUrl: "пробел в url" }).success).toBe(false)
  })

  it("seoText: Markdown без сырого HTML и опасных ссылок", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(
      commerceSeoSchema.safeParse({ seoText: "<div>сырой html</div>" }).success
    ).toBe(false)
    expect(
      commerceSeoSchema.safeParse({ seoText: "[x](javascript:alert(1))" }).success
    ).toBe(false)
    expect(
      commerceSeoSchema.safeParse({ seoText: "![x](data:text/html,<b>)" }).success
    ).toBe(false)
    expect(commerceSeoSchema.safeParse({ seoText: "[x](//evil.example)" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ seoText: "" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ seoText: "## Заг\n\nТекст" }).success).toBe(true)
  })

  it("seoText: серверный лимит длины (SEO_TEXT_LIMIT), ровно на лимите — валиден", async () => {
    const validation = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    const limit = validation.SEO_TEXT_LIMIT
    expect(limit).toBe(20_000)
    const atLimit = "x".repeat(limit)
    const overLimit = "x".repeat(limit + 1)
    expect(validation.commerceSeoSchema.safeParse({ seoText: atLimit }).success).toBe(true)
    expect(validation.commerceSeoSchema.safeParse({ seoText: overLimit }).success).toBe(false)
  })

  it("seoTextPosition: только before|after", async () => {
    const { commerceSeoSchema, SEO_TEXT_POSITIONS } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect([...SEO_TEXT_POSITIONS]).toEqual(["before", "after"])
    expect(commerceSeoSchema.safeParse({ seoTextPosition: "before" }).success).toBe(true)
    expect(commerceSeoSchema.safeParse({ seoTextPosition: "after" }).success).toBe(true)
    expect(commerceSeoSchema.safeParse({ seoTextPosition: "top" }).success).toBe(false)
  })

  it("ogFileId и ogFileAlt задаются вместе", async () => {
    const { commerceSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(commerceSeoSchema.safeParse({ ogFileId: "file_x" }).success).toBe(false)
    expect(commerceSeoSchema.safeParse({ ogFileAlt: "Описание" }).success).toBe(false)
    expect(
      commerceSeoSchema.safeParse({ ogFileId: "file_x", ogFileAlt: "Описание" }).success
    ).toBe(true)
  })

  it("contentSeoSchema не изменилась: коммерческих полей не принимает (совместимость CMS API 7.5)", async () => {
    const { contentSeoSchema } = (await importBackend(
      "modules/content/utils/validation"
    )) as unknown as SeoSchemaModule
    expect(contentSeoSchema.safeParse({ metaTitle: "T" }).success).toBe(true)
    expect(contentSeoSchema.safeParse({ seoText: "текст" }).success).toBe(false)
    expect(contentSeoSchema.safeParse({ seoTextPosition: "before" }).success).toBe(false)
    expect(contentSeoSchema.safeParse({ ogFileId: "f", ogFileAlt: "a" }).success).toBe(true)
  })
})

describe("seo-metadata middleware: чистые функции (8.2)", () => {
  it("seoValidationErrorMessage: допустимые формы seo проходят", async () => {
    const { seoValidationErrorMessage } = (await importBackend(
      "api/middlewares/seo-metadata"
    )) as unknown as SeoMiddlewareModule
    expect(seoValidationErrorMessage(undefined)).toBeNull()
    expect(seoValidationErrorMessage(null)).toBeNull()
    expect(seoValidationErrorMessage("строка metadata (штатная zod отвергнет раньше)")).toBeNull()
    expect(seoValidationErrorMessage({})).toBeNull()
    expect(seoValidationErrorMessage({ legacy: "чужой ключ" })).toBeNull()
    expect(seoValidationErrorMessage({ seo: undefined })).toBeNull()
    expect(seoValidationErrorMessage({ seo: "" })).toBeNull()
    expect(seoValidationErrorMessage({ seo: null })).toBeNull()
    expect(seoValidationErrorMessage({ seo: validSeo })).toBeNull()
  })

  it("seoValidationErrorMessage: невалидные формы дают диагностику", async () => {
    const { seoValidationErrorMessage } = (await importBackend(
      "api/middlewares/seo-metadata"
    )) as unknown as SeoMiddlewareModule
    const asObject = seoValidationErrorMessage({ seo: "not-an-object" })
    expect(asObject).toContain("metadata.seo")
    expect(seoValidationErrorMessage({ seo: 42 })).toContain("metadata.seo")
    expect(seoValidationErrorMessage({ seo: ["array"] })).toContain("metadata.seo")
    const invalidField = seoValidationErrorMessage({
      seo: { metaTitle: "T", unknownField: 1 },
    })
    expect(invalidField).toContain("metadata.seo")
    expect(invalidField).toContain("unknownField")
    const unsafeUrl = seoValidationErrorMessage({ seo: { canonicalUrl: "javascript:x" } })
    expect(unsafeUrl).toContain("canonicalUrl")
  })

  it("collectMetadataRecords: прямое тело и batch-массивы", async () => {
    const { collectMetadataRecords } = (await importBackend(
      "api/middlewares/seo-metadata"
    )) as unknown as SeoMiddlewareModule
    const direct = { metadata: { seo: { metaTitle: "a" } } }
    expect(collectMetadataRecords(direct)).toEqual([{ seo: { metaTitle: "a" } }])
    const batch = {
      create: [{ metadata: { seo: 1 } }, { title: "без metadata" }],
      update: [{ id: "p1", metadata: { seo: 2 } }],
    }
    expect(collectMetadataRecords(batch)).toEqual([{ seo: 1 }, { seo: 2 }])
    expect(collectMetadataRecords({})).toEqual([])
    expect(collectMetadataRecords({ create: "не массив" })).toEqual([])
    expect(collectMetadataRecords(null)).toEqual([])
    expect(collectMetadataRecords("string body")).toEqual([])
    expect(collectMetadataRecords([{ array: "body" }])).toEqual([])
  })

  it("reconstructCategoryMetadata: чужие ключи сохраняются, seo заменяется (8.3)", async () => {
    const { reconstructCategoryMetadata } = (await importBackend(
      "api/middlewares/seo-metadata"
    )) as unknown as SeoMiddlewareModule
    // SEO-запись виджета: payload содержит только seo.
    expect(
      reconstructCategoryMetadata(
        { internal_note: "keep-me", seo: { metaTitle: "старый" } },
        { seo: { metaTitle: "новый" } }
      )
    ).toEqual({ internal_note: "keep-me", seo: { metaTitle: "новый" } })
    // seo: "" удаляет ключ (merge-маркер), чужие ключи остаются.
    expect(
      reconstructCategoryMetadata(
        { internal_note: "keep-me", seo: { metaTitle: "старый" } },
        { seo: "" }
      )
    ).toEqual({ internal_note: "keep-me" })
    // seo: null — явная очистка сохраняется как null.
    expect(
      reconstructCategoryMetadata({ seo: { metaTitle: "старый" } }, { seo: null })
    ).toEqual({ seo: null })
    // Ключи payload (кроме seo) имеют приоритет над хранимыми.
    expect(
      reconstructCategoryMetadata({ a: 1, b: 2 }, { seo: { metaTitle: "x" }, b: 20, c: 3 })
    ).toEqual({ a: 1, b: 20, c: 3, seo: { metaTitle: "x" } })
    // Хранимый metadata отсутствует/некорректен — не падаем.
    expect(reconstructCategoryMetadata(null, { seo: { metaTitle: "y" } })).toEqual({
      seo: { metaTitle: "y" },
    })
    expect(reconstructCategoryMetadata("строка", { seo: { metaTitle: "y" } })).toEqual({
      seo: { metaTitle: "y" },
    })
  })
})
