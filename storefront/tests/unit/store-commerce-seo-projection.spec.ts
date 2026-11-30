import { describe, expect, it } from "vitest"

/**
 * Unit-тесты публичной проекции `metadata.seo` коммерческих сущностей —
 * этап 8.4 (маршруты GET /store/{products|product-categories|collections}/
 * :handle/seo).
 *
 * Проверяется СОБСТВЕННАЯ логика allowlist-проекции (Test Our Code, Not
 * Dependencies): состав выданных полей, вырезание небезопасных legacy-URL,
 * три состояния robots (отсутствие ≠ false), материализация
 * seoTextPosition ("after" по умолчанию), деградация OG-изображения,
 * невозможность утечки посторонних ключей metadata. Видимость сущностей
 * (publication/sales channel) и HTTP-поведение — integration/
 * store-commerce-seo.spec.ts.
 *
 * File Module подменяется фейком: единица — проекция, а не штатный
 * retrieveFile (Medusa не тестируется).
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface FileModuleFake {
  retrieveFile: (id: string) => Promise<{ id: string; url: string }>
}

/** Фейк File Module: известные файлы резолвятся, «удаленные» — ошибка. */
function fakeFileModule(urlById: Record<string, string>): FileModuleFake {
  return {
    async retrieveFile(id: string) {
      const url = urlById[id]
      if (url === undefined) {
        throw new Error("File not found")
      }
      return { id, url }
    },
  }
}

const files = fakeFileModule({ "file_og": "http://localhost:9000/static/og.png" })

async function project(metadata: unknown, fileModule: FileModuleFake = files) {
  const { projectCommerceSeo } = await importBackend(
    "api/store/content/utils"
  )
  const projectFn = projectCommerceSeo as (
    fileModule: FileModuleFake,
    metadata: unknown
  ) => Promise<Record<string, unknown> | null>
  return projectFn(fileModule, metadata)
}

describe("projectCommerceSeo: allowlist-проекция metadata.seo (8.4)", () => {
  it("проецирует полный валидный SEO-блок", async () => {
    const seo = await project({
      foreignNote: "внутренний ключ — не выдавать",
      seo: {
        metaTitle: "Мета-заголовок",
        metaDescription: "Мета-описание",
        h1: "Пользовательский H1",
        canonicalUrl: "https://example.com/product",
        robotsIndex: false,
        robotsFollow: true,
        ogFileId: "file_og",
        ogFileAlt: "OG-изображение товара",
        seoText: "## О товаре\n\nMarkdown со [ссылкой](https://example.com).",
        seoTextPosition: "before",
      },
    })
    expect(seo).toEqual({
      metaTitle: "Мета-заголовок",
      metaDescription: "Мета-описание",
      h1: "Пользовательский H1",
      canonicalUrl: "https://example.com/product",
      robotsIndex: false,
      robotsFollow: true,
      ogImage: { url: "http://localhost:9000/static/og.png", alt: "OG-изображение товара" },
      seoText: "## О товаре\n\nMarkdown со [ссылкой](https://example.com).",
      seoTextPosition: "before",
    })
  })

  it("отсутствие seo, null (явная очистка) и metadata:null → seo:null", async () => {
    expect(await project(null)).toBeNull()
    expect(await project({})).toBeNull()
    expect(await project({ other: "ключ без seo" })).toBeNull()
    expect(await project({ seo: null })).toBeNull()
  })

  it("частично заполненный SEO: только фактически заданные поля", async () => {
    expect(await project({ seo: { metaTitle: "Только заголовок" } })).toEqual({
      metaTitle: "Только заголовок",
    })
  })

  it("пустой seo-объект и пустые значения полей → seo:null", async () => {
    expect(await project({ seo: {} })).toBeNull()
    expect(await project({ seo: { metaTitle: "", metaDescription: " " } })).toEqual({
      metaDescription: " ",
    })
  })

  it("robots: явный false сохраняется, строковое legacy-значение вырезается", async () => {
    const explicitFalse = await project({
      seo: { robotsIndex: false, robotsFollow: false },
    })
    expect(explicitFalse).toEqual({ robotsIndex: false, robotsFollow: false })

    // legacy до 8.2: строка вместо boolean → поле игнорируется (наследование)
    const legacyString = await project({
      seo: { robotsIndex: "false", robotsFollow: 1 },
    })
    expect(legacyString).toBeNull()
  })

  it("seoTextPosition материализуется: отсутствие означает after", async () => {
    const withoutPosition = await project({
      seo: { seoText: "Текст без позиции" },
    })
    expect(withoutPosition).toEqual({ seoText: "Текст без позиции", seoTextPosition: "after" })

    const explicitBefore = await project({
      seo: { seoText: "Текст", seoTextPosition: "before" },
    })
    expect(explicitBefore).toEqual({ seoText: "Текст", seoTextPosition: "before" })

    // legacy-мусор в позиции → after
    const legacyPosition = await project({
      seo: { seoText: "Текст", seoTextPosition: "middle" },
    })
    expect(legacyPosition).toEqual({ seoText: "Текст", seoTextPosition: "after" })
  })

  it("seoText без содержимого не проецируется; позиция без текста не выдается", async () => {
    expect(await project({ seo: { seoTextPosition: "before" } })).toBeNull()
  })

  it("canonicalUrl: безопасные формы проходят, опасные legacy вырезаются", async () => {
    expect(await project({ seo: { canonicalUrl: "/catalog/vnos" } })).toEqual({
      canonicalUrl: "/catalog/vnos",
    })
    expect(
      await project({ seo: { canonicalUrl: "javascript:alert(1)" } })
    ).toBeNull()
    expect(await project({ seo: { canonicalUrl: "//evil.example" } })).toBeNull()
    expect(await project({ seo: { canonicalUrl: "javascript:alert(1)", metaTitle: "T" } })).toEqual({
      metaTitle: "T",
    })
  })

  it("OG-изображение: пара id+alt резолвится; без пары и с удаленным файлом — вырезается", async () => {
    expect(
      await project({ seo: { ogFileId: "file_og", ogFileAlt: "alt" } })
    ).toEqual({ ogImage: { url: "http://localhost:9000/static/og.png", alt: "alt" } })

    // только id или только alt (невозможны после 8.2, legacy) → вырезается
    expect(await project({ seo: { ogFileId: "file_og" } })).toBeNull()
    expect(await project({ seo: { ogFileAlt: "alt" } })).toBeNull()

    // файл удален из File Module мимо guard → деградация без падения API
    expect(
      await project({ seo: { ogFileId: "file_deleted", ogFileAlt: "alt" } })
    ).toBeNull()
  })

  it("неизвестные поля seo не выдаются (legacy без падения API)", async () => {
    const projected = await project({
      seo: {
        metaTitle: "Заголовок",
        keywords: "spam,legacy",
        internalNote: "внутренняя пометка",
        bigPadding: "x".repeat(100),
      },
    })
    expect(projected).toEqual({ metaTitle: "Заголовок" })
  })

  it("seo не-объект (строка/число/массив — legacy до 8.2) → seo:null", async () => {
    expect(await project({ seo: "строка" })).toBeNull()
    expect(await project({ seo: 123 })).toBeNull()
    expect(await project({ seo: ["array"] })).toBeNull()
    expect(await project("not-even-metadata")).toBeNull()
  })

  it("metadata целиком не возвращается: только ключи контракта", async () => {
    const projected = await project({
      internal_note: "служебная информация",
      legacy: { deep: "value" },
      seo: { metaTitle: "T" },
    })
    expect(Object.keys(projected ?? {})).toEqual(["metaTitle"])
    const serialized = JSON.stringify(projected)
    expect(serialized).not.toContain("internal_note")
    expect(serialized).not.toContain("legacy")
  })
})
