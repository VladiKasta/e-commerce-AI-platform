import { describe, expect, it } from "vitest"

/**
 * Unit-тесты серверной валидации Content Module (этап 7.4).
 *
 * Проверяются собственные бизнес-правила (принцип Test Our Code, Not
 * Dependencies): маски slug и зарезервированные имена, безопасные URL,
 * Markdown без сырого HTML, расписание баннеров, типизированные JSON-контракты
 * (SEO, блоки главной, настройки сайта), правила вложенности навигации.
 * Внутренности Medusa/zod не тестируются.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

type ValidationModule = {
  RESERVED_SLUGS: readonly string[]
  createContentPageSchema: { safeParse: (input: unknown) => { success: boolean; error?: { issues: Array<{ message: string }> } } }
  createBannerSchema: { safeParse: (input: unknown) => { success: boolean; error?: { issues: Array<{ message: string }> } } }
  createContentNewsSchema: { safeParse: (input: unknown) => { success: boolean } }
  navigationItemSchema: { safeParse: (input: unknown) => { success: boolean } }
  contentHomeSchema: { safeParse: (input: unknown) => { success: boolean } }
  siteSettingsSchema: { safeParse: (input: unknown) => { success: boolean } }
  contentSeoSchema: { safeParse: (input: unknown) => { success: boolean } }
  assertNavigationParent: (parent: { location: string; parent_id: string | null } | null, location: string) => string | null
}

let validation: ValidationModule
async function loadValidation(): Promise<ValidationModule> {
  validation ??= (await importBackend(
    "modules/content/utils/validation.ts"
  )) as unknown as ValidationModule
  return validation
}

const validPage = {
  slug: "o-kompanii",
  title: "О компании",
  body: "## Заголовок\n\nТекст с **жирным** и [ссылкой](/catalog).",
  status: "published",
  published_at: "2026-11-01T00:00:00.000Z",
}

describe("Content Module: slug", () => {
  it("принимает kebab-case и отвергает недопустимые формы", async () => {
    const v = await loadValidation()
    expect(v.createContentPageSchema.safeParse(validPage).success).toBe(true)
    for (const slug of ["About", "about_us", "-about", "about-", "о-компании", "a".repeat(129)]) {
      expect(v.createContentPageSchema.safeParse({ ...validPage, slug }).success).toBe(false)
    }
  })

  it("отвергает зарезервированные slug системных маршрутов витрины", async () => {
    const v = await loadValidation()
    expect(v.RESERVED_SLUGS).toContain("catalog")
    expect(v.RESERVED_SLUGS).toContain("checkout")
    for (const slug of ["catalog", "cart", "account", "search"]) {
      const result = v.createContentPageSchema.safeParse({ ...validPage, slug })
      expect(result.success).toBe(false)
    }
  })
})

describe("Content Module: Markdown без сырого HTML", () => {
  it("принимает чистый Markdown и отвергает HTML-теги", async () => {
    const v = await loadValidation()
    expect(v.createContentPageSchema.safeParse(validPage).success).toBe(true)
    const withHtml = { ...validPage, body: "Текст <script>alert(1)</script> и <b>жирный</b>" }
    expect(v.createContentPageSchema.safeParse(withHtml).success).toBe(false)
  })
})

describe("Content Module: безопасные URL", () => {
  it("принимает http(s) и путь от корня; отвергает опасные схемы", async () => {
    const v = await loadValidation()
    expect(v.createBannerSchema.safeParse({}).success).toBe(false)
    const base = {
      slug: "promo",
      image_file_id: "file_1",
      image_alt: "Баннер",
      link_url: "/catalog",
    }
    expect(v.createBannerSchema.safeParse(base).success).toBe(true)
    expect(v.createBannerSchema.safeParse({ ...base, link_url: "https://example.com" }).success).toBe(true)
    for (const url of ["javascript:alert(1)", "data:text/html;base64,x", "vbscript:x", "ftp://x", "javascript:/x"]) {
      expect(v.createBannerSchema.safeParse({ ...base, link_url: url }).success).toBe(false)
    }
  })
})

describe("Content Module: расписание баннеров", () => {
  it("требует starts_at <= ends_at и корректные даты", async () => {
    const v = await loadValidation()
    const base = { slug: "promo", image_file_id: "f", image_alt: "a" }
    expect(
      v.createBannerSchema.safeParse({
        ...base,
        starts_at: "2026-11-24T00:00:00.000Z",
        ends_at: "2026-12-01T00:00:00.000Z",
      }).success
    ).toBe(true)
    expect(
      v.createBannerSchema.safeParse({
        ...base,
        starts_at: "2026-12-01T00:00:00.000Z",
        ends_at: "2026-11-24T00:00:00.000Z",
      }).success
    ).toBe(false)
    expect(v.createBannerSchema.safeParse({ ...base, starts_at: "завтра" }).success).toBe(false)
  })
})

describe("Content Module: SEO-контракт", () => {
  it("принимает согласованные поля и отвергает опасные canonical/неизвестные ключи", async () => {
    const v = await loadValidation()
    expect(
      v.contentSeoSchema.safeParse({
        metaTitle: "T",
        metaDescription: "D",
        h1: "H",
        canonicalUrl: "/delivery",
        robotsIndex: true,
        robotsFollow: false,
        ogFileId: "file_1",
        ogFileAlt: "OG-изображение",
      }).success
    ).toBe(true)
    expect(v.contentSeoSchema.safeParse({ canonicalUrl: "javascript:x" }).success).toBe(false)
    expect(v.contentSeoSchema.safeParse({ unknownKey: "x" }).success).toBe(false)
    // Этап 7.5: OG-изображение — пара file_id + alt (как обложка новости)
    expect(v.contentSeoSchema.safeParse({ ogFileId: "f" }).success).toBe(false)
    expect(v.contentSeoSchema.safeParse({ ogFileAlt: "alt" }).success).toBe(false)
  })
})

describe("Content Module: блоки главной (закрытый набор)", () => {
  it("принимает text/image/link и отвергает неизвестный тип", async () => {
    const v = await loadValidation()
    expect(
      v.contentHomeSchema.safeParse({
        hero: { title: "T", ctaUrl: "/catalog" },
        blocks: [
          { type: "text", heading: "H", text: "Markdown" },
          { type: "image", imageFileId: "f", imageAlt: "alt" },
          { type: "link", label: "Каталог", url: "/catalog" },
        ],
      }).success
    ).toBe(true)
    expect(v.contentHomeSchema.safeParse({ blocks: [{ type: "video" }] }).success).toBe(false)
    expect(v.contentHomeSchema.safeParse({ blocks: [{ type: "image", imageFileId: "f" }] }).success).toBe(false)
  })
})

describe("Content Module: навигация (один уровень вложенности)", () => {
  it("правило родителя: того же меню, без родителя у родителя, существует", async () => {
    const v = await loadValidation()
    expect(v.assertNavigationParent(null, "header")).not.toBe(null)
    expect(v.assertNavigationParent({ location: "footer", parent_id: null }, "header")).not.toBe(null)
    expect(
      v.assertNavigationParent({ location: "header", parent_id: "papa" }, "header")
    ).not.toBe(null)
    expect(v.assertNavigationParent({ location: "header", parent_id: null }, "header")).toBe(null)
  })

  it("схема пункта: безопасный URL обязателен", async () => {
    const v = await loadValidation()
    expect(
      v.navigationItemSchema.safeParse({ location: "header", label: "Каталог", url: "/catalog" }).success
    ).toBe(true)
    expect(
      v.navigationItemSchema.safeParse({ location: "header", label: "X", url: "javascript:x" }).success
    ).toBe(false)
    expect(
      v.navigationItemSchema.safeParse({ location: "sidemenu", label: "X", url: "/" }).success
    ).toBe(false)
  })
})

describe("Content Module: настройки сайта (публичный контракт)", () => {
  it("принимает презентационные поля и отвергает неизвестные", async () => {
    const v = await loadValidation()
    expect(
      v.siteSettingsSchema.safeParse({
        logo_file_id: "f",
        logo_alt: "Логотип",
        contacts: { phone: "+7", email: "info@example.com", address: "Адрес" },
        hours: "10:00–20:00",
        socials: [{ platform: "telegram", url: "https://t.me/example" }],
        legal: { legalName: "ООО «Ромашка» (демо)" },
        seo: { metaTitleTemplate: "%s — Demo Store" },
      }).success
    ).toBe(true)
    expect(v.siteSettingsSchema.safeParse({ secret_password: "x" }).success).toBe(false)
    expect(v.siteSettingsSchema.safeParse({ contacts: { email: "не-email" } }).success).toBe(false)
  })
})

describe("Content Module: обложка новости", () => {
  it("file_id и alt обложки задаются вместе", async () => {
    const v = await loadValidation()
    const base = {
      slug: "n1",
      title: "Новость",
      body: "Текст",
      category_id: "cat_1",
    }
    expect(v.createContentNewsSchema.safeParse(base).success).toBe(true)
    expect(v.createContentNewsSchema.safeParse({ ...base, cover_file_id: "f" }).success).toBe(false)
    expect(
      v.createContentNewsSchema.safeParse({ ...base, cover_file_id: "f", cover_alt: "alt" }).success
    ).toBe(true)
  })
})

describe("Content Module: безопасность контента (этап 7.5)", () => {
  it("отвергает protocol-relative URL и пробелы/управляющие символы в URL", async () => {
    const v = await loadValidation()
    expect(v.safeUrlSchema.safeParse("//evil.example/x").success).toBe(false)
    expect(v.safeUrlSchema.safeParse("/ката лог?x=1").success).toBe(false)
    expect(v.safeUrlSchema.safeParse("https://example.com/путь с пробелом").success).toBe(false)
    expect(v.safeUrlSchema.safeParse("jav\tascript:alert(1)").success).toBe(false)
    expect(v.safeUrlSchema.safeParse(" javascript:alert(1)").success).toBe(false)
    expect(v.safeUrlSchema.safeParse("/delivery").success).toBe(true)
    expect(v.safeUrlSchema.safeParse("https://example.com/a?b=1&c=2").success).toBe(true)
  })

  it("проверяет адреса ссылок и изображений ВНУТРИ Markdown", async () => {
    const v = await loadValidation()
    const base = { slug: "m1", title: "T", body: "Текст" }
    expect(
      v.createContentPageSchema.safeParse({
        ...base,
        body: "Ссылка [каталог](/catalog) и [внешняя](https://example.com).",
      }).success
    ).toBe(true)
    expect(
      v.createContentPageSchema.safeParse({ ...base, body: "[x](javascript:alert(1))" }).success
    ).toBe(false)
    expect(
      v.createContentPageSchema.safeParse({
        ...base,
        body: "![img](data:text/html;base64,PHNjcmlwdD4=",
      }).success
    ).toBe(false)
    expect(
      v.createContentPageSchema.safeParse({ ...base, body: "[x](//evil.example)" }).success
    ).toBe(false)
    expect(
      v.createContentPageSchema.safeParse({ ...base, body: "[ref]\n\n[ref]: javascript:alert(1)" })
        .success
    ).toBe(false)
    expect(
      v.createContentPageSchema.safeParse({ ...base, body: "[ref]\n\n[ref]: https://example.com" })
        .success
    ).toBe(true)
  })

  it("отвергает управляющие символы в однострочных текстовых полях", async () => {
    const v = await loadValidation()
    expect(
      v.createContentPageSchema.safeParse({ slug: "c1", title: "за\u0007головок", body: "Т" }).success
    ).toBe(false)
    expect(
      v.createContentPageSchema.safeParse({ slug: "c1", title: "п\nперенос", body: "Т" }).success
    ).toBe(false)
    expect(
      v.createContentPageSchema.safeParse({ slug: "c1", title: "Нормальный", body: "Т\nс переносом\tи табом" })
        .success
    ).toBe(true)
  })

  it("медиа-пары настроек сайта: logo/favicon задаются с alt", async () => {
    const v = await loadValidation()
    expect(v.siteSettingsSchema.safeParse({ logo_file_id: "f" }).success).toBe(false)
    expect(
      v.siteSettingsSchema.safeParse({ logo_file_id: "f", logo_alt: "Логотип" }).success
    ).toBe(true)
    expect(v.siteSettingsSchema.safeParse({ favicon_file_id: "f" }).success).toBe(false)
    expect(
      v.siteSettingsSchema.safeParse({ favicon_file_id: "f", favicon_alt: "Favicon" }).success
    ).toBe(true)
  })

  it("обновление пункта навигации — частичное, parent_id снимается null", async () => {
    const v = await loadValidation()
    expect(v.updateNavigationItemSchema.safeParse({ label: "Только подпись" }).success).toBe(true)
    expect(v.updateNavigationItemSchema.safeParse({ parent_id: null }).success).toBe(true)
    expect(
      v.updateNavigationItemSchema.safeParse({ location: "sidemenu" }).success
    ).toBe(false)
  })
})
