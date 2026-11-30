import { beforeAll, describe, expect, it } from "vitest"

/**
 * Unit-тесты чистых преобразований коммерческого SEO-виджета (этап 8.3):
 * lib/commerce-seo.ts — разбор metadata.seo в состояние формы (включая
 * некорректные legacy-данные), формирование payload сохранения, три
 * состояния robots, очистка полей/блока, seoTextPosition, канонические
 * снимки для конкурентной проверки.
 *
 * Тестируется СОБСТВЕННАЯ логика (Test Our Code, Not Dependencies):
 * merge-семантика ядра Medusa и серверная схема commerceSeoSchema (8.2)
 * покрыты собственными тестами (unit/commerce-seo,
 * integration/admin-commerce-seo) и здесь не дублируются; React-компоненты
 * и @medusajs/ui не тестируются. Живое поведение виджетов — браузерная
 * приемка 8.3 (docs/seo.md).
 *
 * Модуль импортируется из исходников backend (read-only mount), как в
 * content-admin-form.spec.ts (паттерн 7.7).
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface CommerceSeoFormValue {
  metaTitle: string
  metaDescription: string
  h1: string
  canonicalUrl: string
  robotsIndex: boolean | undefined
  robotsFollow: boolean | undefined
  og: { fileId: string; url: string; alt: string } | null
  seoText: string
  seoTextPosition: "before" | "after"
}

interface ParseResult {
  form: CommerceSeoFormValue
  hasOgFile: boolean
  warnings: string[]
}

interface CommerceSeoModule extends BackendExports {
  SEO_TEXT_LIMIT: number
  EMPTY_COMMERCE_SEO_FORM: CommerceSeoFormValue
  commerceSeoToForm: (metadata: unknown, ogMedia?: unknown) => ParseResult
  commerceSeoOgPair: (metadata: unknown) => { fileId: string | null; alt: string | null }
  commerceSeoObject: (form: CommerceSeoFormValue) => Record<string, unknown>
  isCommerceSeoEmpty: (form: CommerceSeoFormValue) => boolean
  commerceSeoMetadataPatch: (
    form: CommerceSeoFormValue
  ) => { metadata: { seo: Record<string, unknown> | "" } }
  commerceSeoSnapshot: (metadata: unknown) => string
  isCommerceSeoDirty: (initial: CommerceSeoFormValue, current: CommerceSeoFormValue) => boolean
}

interface ContentFormUtilsModule extends BackendExports {
  EMPTY_SEO_FORM: CommerceSeoFormValue
  seoFromForm: (value: Record<string, unknown>) => Record<string, unknown>
}

let mod: CommerceSeoModule
let contentUtils: ContentFormUtilsModule

beforeAll(async () => {
  mod = (await importBackend("admin/lib/commerce-seo")) as unknown as CommerceSeoModule
  contentUtils = (await importBackend(
    "admin/lib/content-form-utils"
  )) as unknown as ContentFormUtilsModule
})

const fullSeo = {
  metaTitle: "Мета-заголовок товара",
  metaDescription: "Мета-описание для сниппета",
  h1: "Индивидуальный H1",
  canonicalUrl: "https://example.com/product",
  robotsIndex: false,
  robotsFollow: true,
  ogFileId: "file_01EXAMPLE",
  ogFileAlt: "Описание OG-картинки",
  seoText: "## Заголовок\n\nАбзац со [ссылкой](https://example.com).",
  seoTextPosition: "before",
}

const ogMedia = { fileId: "file_01EXAMPLE", url: "http://localhost:9000/static/og.png", alt: "Описание OG-картинки" }

const formOf = (patch: Partial<CommerceSeoFormValue>): CommerceSeoFormValue => ({
  ...mod.EMPTY_COMMERCE_SEO_FORM,
  ...patch,
})

describe("commerceSeoToForm: разбор metadata.seo (включая legacy)", () => {
  it("отсутствие metadata / ключа seo / null — пустая форма без предупреждений", () => {
    for (const metadata of [undefined, null, {}, { other: "ключ" }, { seo: null }]) {
      const result = mod.commerceSeoToForm(metadata)
      expect(result.form.metaTitle).toBe("")
      expect(result.form.seoText).toBe("")
      expect(result.form.robotsIndex).toBeUndefined()
      expect(result.form.og).toBeNull()
      expect(result.warnings).toEqual([])
      expect(result.hasOgFile).toBe(false)
    }
  })

  it("полный валидный объект — все поля формы, явный false сохраняется", () => {
    const result = mod.commerceSeoToForm({ seo: fullSeo }, ogMedia)
    expect(result.form.metaTitle).toBe(fullSeo.metaTitle)
    expect(result.form.metaDescription).toBe(fullSeo.metaDescription)
    expect(result.form.h1).toBe(fullSeo.h1)
    expect(result.form.canonicalUrl).toBe(fullSeo.canonicalUrl)
    expect(result.form.robotsIndex).toBe(false)
    expect(result.form.robotsFollow).toBe(true)
    expect(result.form.og).toEqual(ogMedia)
    expect(result.form.seoText).toBe(fullSeo.seoText)
    expect(result.form.seoTextPosition).toBe("before")
    expect(result.warnings).toEqual([])
    expect(result.hasOgFile).toBe(true)
  })

  it("robots: отсутствие ≠ false — undefined наследуется, true и false читаются", () => {
    expect(mod.commerceSeoToForm({ seo: {} }).form.robotsIndex).toBeUndefined()
    expect(mod.commerceSeoToForm({ seo: { robotsIndex: true } }).form.robotsIndex).toBe(true)
    expect(mod.commerceSeoToForm({ seo: { robotsIndex: false } }).form.robotsIndex).toBe(false)
  })

  it("seoTextPosition отсутствует → after (семантика контракта 8.2)", () => {
    expect(mod.commerceSeoToForm({ seo: { seoText: "текст" } }).form.seoTextPosition).toBe("after")
  })

  it("seo в виде строки (legacy до 8.2) — форма пустая, понятное предупреждение", () => {
    const result = mod.commerceSeoToForm({ seo: "просто строка" })
    expect(result.form.metaTitle).toBe("")
    expect(result.warnings.length).toBe(1)
    expect(result.warnings[0]).toContain("некорректный тип")
  })

  it("неизвестные SEO-поля — предупреждение об удалении при сохранении", () => {
    const result = mod.commerceSeoToForm({ seo: { metaTitle: "T", keywords: "a, b" } })
    expect(result.form.metaTitle).toBe("T")
    expect(result.warnings.join(" ")).toContain("keywords")
  })

  it("неверные типы полей пропускаются с предупреждением, форма не падает", () => {
    const result = mod.commerceSeoToForm({
      seo: {
        metaTitle: 123,
        robotsIndex: "да",
        seoText: 42,
        seoTextPosition: "side",
      },
    })
    expect(result.form.metaTitle).toBe("")
    expect(result.form.robotsIndex).toBeUndefined()
    expect(result.form.seoText).toBe("")
    expect(result.form.seoTextPosition).toBe("after")
    expect(result.warnings.length).toBe(4)
  })

  it("OG-файл недоступен (удален мимо админки) — предупреждение, og = null", () => {
    const result = mod.commerceSeoToForm({ seo: fullSeo }, null)
    expect(result.form.og).toBeNull()
    expect(result.hasOgFile).toBe(true)
    expect(result.warnings.join(" ")).toContain("не найден в File Module")
  })

  it("неполная OG-пара — предупреждение, og = null", () => {
    const result = mod.commerceSeoToForm({ seo: { ogFileId: "file_01EXAMPLE" } })
    expect(result.form.og).toBeNull()
    expect(result.hasOgFile).toBe(true)
    expect(result.warnings.join(" ")).toContain("вместе")
  })

  it("commerceSeoOgPair извлекает пару для резолва URL", () => {
    expect(mod.commerceSeoOgPair({ seo: fullSeo })).toEqual({
      fileId: "file_01EXAMPLE",
      alt: "Описание OG-картинки",
    })
    expect(mod.commerceSeoOgPair(undefined)).toEqual({ fileId: null, alt: null })
    expect(mod.commerceSeoOgPair({ seo: { ogFileId: 5 } })).toEqual({ fileId: null, alt: null })
  })
})

describe("commerceSeoObject / commerceSeoMetadataPatch: формирование payload", () => {
  it("все поля — полный объект seo", () => {
    const form = mod.commerceSeoToForm({ seo: fullSeo }, ogMedia).form
    expect(mod.commerceSeoObject(form)).toEqual(fullSeo)
  })

  it("robots: undefined не пишется, true пишется явно, false не превращается в отсутствие", () => {
    expect(mod.commerceSeoObject(formOf({})).robotsIndex).toBeUndefined()
    expect(mod.commerceSeoObject(formOf({ robotsIndex: true })).robotsIndex).toBe(true)
    expect(mod.commerceSeoObject(formOf({ robotsIndex: false })).robotsIndex).toBe(false)
    expect(mod.commerceSeoObject(formOf({ robotsFollow: false })).robotsFollow).toBe(false)
    expect(mod.commerceSeoObject(formOf({ robotsFollow: true })).robotsFollow).toBe(true)
  })

  it("очищенные поля исключаются из объекта (а не пишутся пустыми)", () => {
    const cleared = formOf({ metaTitle: "  ", h1: "", seoText: "   " })
    const seo = mod.commerceSeoObject(cleared)
    expect(seo).toEqual({})
    expect("metaTitle" in seo).toBe(false)
    expect("seoText" in seo).toBe(false)
  })

  it("строки тримятся, seoText пишется с обрезкой краёв", () => {
    const seo = mod.commerceSeoObject(formOf({ metaTitle: "  Заголовок  ", seoText: "\n## Текст\n" }))
    expect(seo.metaTitle).toBe("Заголовок")
    expect(seo.seoText).toBe("## Текст")
  })

  it("seoTextPosition: after не пишется (отсутствие = after), before пишется", () => {
    expect(mod.commerceSeoObject(formOf({ seoText: "текст", seoTextPosition: "after" }))).toEqual({
      seoText: "текст",
    })
    expect(
      mod.commerceSeoObject(formOf({ seoText: "текст", seoTextPosition: "before" }))
    ).toEqual({ seoText: "текст", seoTextPosition: "before" })
  })

  it("OG-пара пишется вместе с alt (тримится)", () => {
    const seo = mod.commerceSeoObject(
      formOf({ og: { fileId: "file_01EXAMPLE", url: "http://x/y.png", alt: "  Описание  " } })
    )
    expect(seo.ogFileId).toBe("file_01EXAMPLE")
    expect(seo.ogFileAlt).toBe("Описание")
  })

  it("патч — только ключ seo внутри metadata; пустая форма → seo: \"\" (полная очистка)", () => {
    const patch = mod.commerceSeoMetadataPatch(formOf({ metaTitle: "T" }))
    expect(patch).toEqual({ metadata: { seo: { metaTitle: "T" } } })
    expect(Object.keys(patch.metadata)).toEqual(["seo"])

    const clear = mod.commerceSeoMetadataPatch(formOf({}))
    expect(clear).toEqual({ metadata: { seo: "" } })
    expect(mod.isCommerceSeoEmpty(formOf({}))).toBe(true)
    expect(mod.isCommerceSeoEmpty(formOf({ metaTitle: "T" }))).toBe(false)
  })

  it("патч никогда не содержит metadata: null / metadata: {} (риск Р1 seo.md §14)", () => {
    const clear = mod.commerceSeoMetadataPatch(formOf({}))
    expect(JSON.stringify(clear)).not.toContain("null")
    expect(clear.metadata).not.toEqual({})
  })

  it("контентная сериализация seoFromForm не изменилась (CMS не отправляет коммерческие поля)", () => {
    // Полная контентная форма: robots true не пишется, false пишется.
    expect(
      contentUtils.seoFromForm({ ...contentUtils.EMPTY_SEO_FORM })
    ).toEqual({})
    expect(
      contentUtils.seoFromForm({ ...contentUtils.EMPTY_SEO_FORM, robotsIndex: false })
    ).toEqual({ robotsIndex: false })
  })
})

describe("конкурентное редактирование: снимки и dirty", () => {
  it("commerceSeoSnapshot каноничен: порядок ключей не влияет, undefined = null", () => {
    const a = mod.commerceSeoSnapshot({ seo: { metaTitle: "T", robotsIndex: false } })
    const b = mod.commerceSeoSnapshot({ seo: { robotsIndex: false, metaTitle: "T" } })
    expect(a).toBe(b)
    expect(mod.commerceSeoSnapshot(undefined)).toBe(mod.commerceSeoSnapshot({ seo: null }))
    expect(mod.commerceSeoSnapshot({})).toBe(mod.commerceSeoSnapshot({ seo: null }))
  })

  it("снимок обнаруживает изменение seo другим администратором", () => {
    const opened = mod.commerceSeoSnapshot({ seo: { metaTitle: "T" } })
    const changed = mod.commerceSeoSnapshot({ seo: { metaTitle: "T", metaDescription: "D" } })
    const cleared = mod.commerceSeoSnapshot({})
    expect(opened === changed).toBe(false)
    expect(opened === cleared).toBe(false)
  })

  it("isCommerceSeoDirty: без изменений false, правка поля true", () => {
    const initial = mod.commerceSeoToForm({ seo: fullSeo }, ogMedia).form
    expect(mod.isCommerceSeoDirty(initial, { ...initial })).toBe(false)
    expect(mod.isCommerceSeoDirty(initial, { ...initial, metaTitle: "Другой" })).toBe(true)
    expect(
      mod.isCommerceSeoDirty(initial, { ...initial, seoText: initial.seoText + " ещё" })
    ).toBe(true)
  })

  it("isCommerceSeoDirty различает «наследуется» и явное true/false", () => {
    const inherit = formOf({})
    const allowed = formOf({ robotsIndex: true })
    const forbidden = formOf({ robotsIndex: false })
    expect(mod.isCommerceSeoDirty(inherit, allowed)).toBe(true)
    expect(mod.isCommerceSeoDirty(allowed, forbidden)).toBe(true)
    // Возврат к наследованию — тоже изменение (поле будет удалено).
    expect(mod.isCommerceSeoDirty(forbidden, inherit)).toBe(true)
  })

  it("isCommerceSeoDirty: кругосменное значение (true → false → true) — не изменение", () => {
    const initial = formOf({ robotsIndex: true, metaTitle: "T" })
    expect(mod.isCommerceSeoDirty(initial, { ...initial, robotsIndex: false })).toBe(true)
    expect(mod.isCommerceSeoDirty(initial, { ...initial, robotsIndex: true })).toBe(false)
  })
})
