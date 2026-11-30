import { describe, expect, it } from "vitest"

/**
 * Unit-тесты реестра шаблонов информационных страниц (этап 7.9, решение №48).
 *
 * Проверяется СОБСТВЕННАЯ логика (принцип Test Our Code, Not Dependencies):
 * - инварианты реестра (уникальные id kebab-case, обязательный default,
 *   непустые label/description) и проверка конфигурации при запуске;
 * - серверная валидация template при записи (создание/обновление
 *   страницы): зарегистрированный идентификатор принят, неизвестный,
 *   null, пустая строка, произвольные пути и URL — отвергнуты;
 * - контракт публичной проекции Store API: значение из БД передается
 *   как есть (включая удаленный из реестра шаблон — без перезаписи),
 *   отсутствующее значение заменяется на default.
 *
 * Внутренности Medusa/zod не тестируются.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface PageTemplateEntry {
  id: string
  label: string
  description: string
}

interface PageTemplatesModule {
  PAGE_TEMPLATES: readonly PageTemplateEntry[]
  DEFAULT_PAGE_TEMPLATE_ID: string
  PAGE_TEMPLATE_IDS: ReadonlySet<string>
  pageTemplateRegistryProblems: (templates: readonly PageTemplateEntry[]) => string[]
  pageTemplateSchema: { safeParse: (input: unknown) => { success: boolean } }
  createContentPageSchema: { safeParse: (input: unknown) => { success: boolean } }
  updateContentPageSchema: { safeParse: (input: unknown) => { success: boolean } }
}

let templatesModule: PageTemplatesModule
async function loadTemplates(): Promise<PageTemplatesModule> {
  if (templatesModule === undefined) {
    const registry = (await importBackend("modules/content/page-templates.ts")) as unknown as PageTemplatesModule
    const schemas = (await importBackend("modules/content/utils/validation.ts")) as unknown as PageTemplatesModule
    templatesModule = { ...registry, ...schemas }
  }
  return templatesModule
}

interface StoreUtilsModule {
  projectPage: (
    fileModule: { retrieveFile: (id: string) => Promise<{ id: string; url: string }> },
    row: Record<string, unknown>
  ) => Promise<{ template: string }>
}

let storeUtils: StoreUtilsModule
async function loadStoreUtils(): Promise<StoreUtilsModule> {
  storeUtils ??= (await importBackend("api/store/content/utils.ts")) as unknown as StoreUtilsModule
  return storeUtils
}

const validPage = {
  slug: "o-kompanii",
  title: "О компании",
  body: "## Заголовок\n\nТекст.",
  status: "published",
  published_at: "2026-11-01T00:00:00.000Z",
}

describe("Реестр шаблонов: инварианты конфигурации", () => {
  it("стартовые идентификаторы V1: default, sidebar, full-width, landing", async () => {
    const m = await loadTemplates()
    expect(m.PAGE_TEMPLATES.map((t) => t.id)).toEqual(["default", "sidebar", "full-width", "landing"])
    expect(m.DEFAULT_PAGE_TEMPLATE_ID).toBe("default")
  })

  it("каждая запись: kebab-case id, непустые label и description; дублей нет", async () => {
    const m = await loadTemplates()
    for (const template of m.PAGE_TEMPLATES) {
      expect(template.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(template.label.trim().length).toBeGreaterThan(0)
      expect(template.description.trim().length).toBeGreaterThan(0)
    }
    expect(new Set(m.PAGE_TEMPLATES.map((t) => t.id)).size).toBe(m.PAGE_TEMPLATES.length)
  })

  it("текущая конфигурация проходит проверку запуска без замечаний", async () => {
    const m = await loadTemplates()
    expect(m.pageTemplateRegistryProblems(m.PAGE_TEMPLATES)).toEqual([])
  })

  it("проверка конфигурации обнаруживает: дубликат, отсутствие default, пустые поля, мусорный id", async () => {
    const m = await loadTemplates()
    const base = { id: "x", label: "L", description: "D" }

    // Пустой реестр: две проблемы — пуст и нет обязательного default.
    expect(m.pageTemplateRegistryProblems([])).toEqual([
      "реестр шаблонов пуст",
      'обязательный шаблон "default" отсутствует',
    ])

    expect(
      m.pageTemplateRegistryProblems([{ ...base, id: "default" }, { ...base, id: "default" }])
    ).toEqual(['дубликат id шаблона "default"'])

    expect(m.pageTemplateRegistryProblems([{ ...base, id: "sidebar" }])).toEqual([
      'обязательный шаблон "default" отсутствует',
    ])

    expect(
      m.pageTemplateRegistryProblems([{ id: "Bad_Id", label: "L", description: "D" }])
    ).toEqual([
      'id шаблона "Bad_Id" должен быть строкой kebab-case',
      'обязательный шаблон "default" отсутствует',
    ])

    expect(
      m.pageTemplateRegistryProblems([{ id: "default", label: "  ", description: "D" }])
    ).toEqual(['шаблон "default": label обязателен и непуст'])

    expect(
      m.pageTemplateRegistryProblems([{ id: "default", label: "L", description: "" }])
    ).toEqual(['шаблон "default": description обязателен и непуст'])
  })
})

describe("Валидация template при записи страницы", () => {
  it("зарегистрированный идентификатор принимается при создании и обновлении", async () => {
    const m = await loadTemplates()
    for (const id of ["default", "sidebar", "full-width", "landing"]) {
      expect(m.createContentPageSchema.safeParse({ ...validPage, template: id }).success).toBe(true)
      expect(m.updateContentPageSchema.safeParse({ template: id }).success).toBe(true)
    }
  })

  it("отсутствие template допустимо: создание = default (DML), обновление = «не менять»", async () => {
    const m = await loadTemplates()
    expect(m.createContentPageSchema.safeParse(validPage).success).toBe(true)
    expect(m.updateContentPageSchema.safeParse({ title: "Новое название" }).success).toBe(true)
  })

  it("неизвестный идентификатор отвергается (создание и обновление)", async () => {
    const m = await loadTemplates()
    for (const id of ["showrooms", "custom-template", "Default", "DEFAULT"]) {
      expect(m.createContentPageSchema.safeParse({ ...validPage, template: id }).success).toBe(false)
      expect(m.updateContentPageSchema.safeParse({ template: id }).success).toBe(false)
    }
  })

  it("null, пустая строка, произвольный путь и URL отвергаются", async () => {
    const m = await loadTemplates()
    for (const value of [null, "", "   ", "./components/Page.vue", "/app/pages/x.vue", "http://localhost/x", "C:\\x", "<script>"]) {
      expect(m.createContentPageSchema.safeParse({ ...validPage, template: value }).success).toBe(false)
      expect(m.updateContentPageSchema.safeParse({ template: value }).success).toBe(false)
    }
  })

  it("schema template — только строка: число и объект отвергаются", async () => {
    const m = await loadTemplates()
    for (const value of [42, { id: "default" }, ["default"]]) {
      expect(m.pageTemplateSchema.safeParse(value).success).toBe(false)
    }
  })
})

describe("Публичная проекция Store API: template из БД передается как есть", () => {
  it("значение сохраняется, включая удаленный из реестра шаблон (без перезаписи)", async () => {
    const utils = await loadStoreUtils()
    const fileModule = {
      retrieveFile: () => {
        throw new Error("файл не нужен для этого теста")
      },
    }
    const row = {
      slug: "showrooms",
      title: "Шоурумы",
      body: "## Текст",
      template: "showrooms",
      published_at: "2026-11-30T00:00:00.000Z",
      updated_at: "2026-11-30T00:00:00.000Z",
      seo: null,
    }
    const page = await utils.projectPage(fileModule, row)
    expect(page.template).toBe("showrooms")
  })

  it("защитный default при отсутствующем значении (до миграции/legacy)", async () => {
    const utils = await loadStoreUtils()
    const fileModule = {
      retrieveFile: () => {
        throw new Error("файл не нужен для этого теста")
      },
    }
    const page = await utils.projectPage(fileModule, {
      slug: "x",
      title: "X",
      body: "Текст",
      template: null,
      published_at: "2026-11-30T00:00:00.000Z",
      updated_at: "2026-11-30T00:00:00.000Z",
    })
    expect(page.template).toBe("default")
  })
})
