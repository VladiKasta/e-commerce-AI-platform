/**
 * Интеграционный тест MedusaContentSource на живой Medusa (этап 7.8).
 *
 * Полный приемочный сценарий этапа через реальный HTTP (адаптер → Store API
 * Content Module): черновик недоступен → публикация → DTO → безопасный
 * Markdown-рендер → правка отражается → снятие с публикации прекращает
 * выдачу → удаление не оставляет устаревшего ответа; пагинация, фильтр
 * рубрики, баннеры, меню, настройки, главная. Ошибки источника
 * (сеть/таймаут/некорректное тело) покрыты unit-тестами контракта.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createMedusaContentSource } from "../../server/utils/content/medusa-content-source"
import { renderMarkdown } from "../../server/utils/markdown/render-markdown"
import type { PaginatedContent } from "#shared/types/content"

const baseUrl = process.env.NUXT_MEDUSA_URL ?? "http://localhost:9000"
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? process.env.MEDUSA_PUBLISHABLE_KEY
const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

const run = `s78a${Date.now().toString(36)}`

async function rawFetch<T>(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as T | null }
}

let adminToken = ""
function adminFetch<T>(path: string, init?: { method?: string; body?: unknown }) {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

const content = createMedusaContentSource({
  baseUrl,
  publishableKey: publishableKey ?? "",
  timeoutMs: 15_000,
})

const createdPageIds: string[] = []
const createdNewsIds: string[] = []
const createdCategoryIds: string[] = []
const createdBannerIds: string[] = []
const createdFileIds: string[] = []

/** Баннеры кешируются (7.8): ждем инвалидации/границы расписания полингом. */
async function waitFor<T>(probe: () => Promise<T>, expectValue: (value: T) => boolean, deadlineMs = 12_000): Promise<T> {
  const startedAt = Date.now()
  for (;;) {
    const value = await probe()
    if (expectValue(value)) return value
    if (Date.now() - startedAt > deadlineMs) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

beforeAll(async () => {
  expect(publishableKey).toBeTruthy()
  expect(adminEmail).toBeTruthy()
  expect(adminPassword).toBeTruthy()
  const login = await rawFetch<{ token: string }>("/auth/user/emailpass", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword },
  })
  adminToken = login.body?.token ?? ""
  expect(adminToken).toBeTruthy()
})

afterAll(async () => {
  for (const id of createdPageIds) await adminFetch(`/admin/content/pages/${id}`, { method: "DELETE" })
  for (const id of createdNewsIds) await adminFetch(`/admin/content/news/${id}`, { method: "DELETE" })
  for (const id of createdBannerIds) await adminFetch(`/admin/content/banners/${id}`, { method: "DELETE" })
  for (const id of createdCategoryIds) await adminFetch(`/admin/content/news-categories/${id}`, { method: "DELETE" })
  for (const id of createdFileIds) await adminFetch(`/admin/uploads/${id}`, { method: "DELETE" })
})

describe("MedusaContentSource: приемочный сценарий страницы (§18)", () => {
  const slug = `${run}page`
  let pageId = ""

  it("черновик недоступен через публичный источник (null, не ошибка)", async () => {
    const created = await adminFetch<{ content_page: { id: string } }>("/admin/content/pages", {
      method: "POST",
      body: { slug, title: "Страница приемки 7.8", body: "## Первый раздел\n\nТекст **страницы**." },
    })
    pageId = created.body?.content_page.id ?? ""
    createdPageIds.push(pageId)
    expect(pageId).toBeTruthy()

    expect(await content.getPage(slug)).toBeNull()
  })

  it("после публикации адаптер возвращает DTO; Markdown безопасно рендерится", async () => {
    await adminFetch(`/admin/content/pages/${pageId}/publish`, { method: "POST" })

    const page = await waitFor(
      () => content.getPage(slug),
      (value) => value !== null
    )
    expect(page).not.toBeNull()
    expect(page?.slug).toBe(slug)
    expect(page?.title).toBe("Страница приемки 7.8")
    expect(page?.publishedAt).toBeTruthy()

    // Единый безопасный конвейер 7.6 (§14): контент Medusa рендерится тем же
    // renderer-ом, что и локальный; несанифицированный HTML не появляется.
    const html = renderMarkdown(page!.body)
    expect(html).toContain("<h2>Первый раздел</h2>")
    expect(html).toContain("<strong>страницы</strong>")
    expect(html).not.toContain("<script")
  })

  it("изменение страницы отражается в источнике", async () => {
    await adminFetch(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { title: "Страница приемки 7.8 (правка)" },
    })
    const page = await content.getPage(slug)
    expect(page?.title).toBe("Страница приемки 7.8 (правка)")
  })

  it("template в DTO через адаптер (7.9): default после создания, смена видна мгновенно", async () => {
    // Создание без template → default (адаптер материализует поле контракта).
    expect((await content.getPage(slug))?.template).toBe("default")

    await adminFetch(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { template: "landing" },
    })
    // Страницы не кешируются (7.8): без ожидания TTL.
    expect((await content.getPage(slug))?.template).toBe("landing")
  })

  it("снятие с публикации прекращает публичную выдачу (без устаревшего кеша)", async () => {
    await adminFetch(`/admin/content/pages/${pageId}/unpublish`, { method: "POST" })
    expect(await content.getPage(slug)).toBeNull()
  })

  it("удаление не оставляет устаревшего публичного ответа", async () => {
    await adminFetch(`/admin/content/pages/${pageId}`, { method: "DELETE" })
    expect(await content.getPage(slug)).toBeNull()
  })

  it("некорректный slug — null без обращения к источнику", async () => {
    expect(await content.getPage("НЕ-СУЩЕСТВУЕТ/../etc")).toBeNull()
  })
})

describe("MedusaContentSource: списки, новости и рубрики", () => {
  it("listPages: пагинация limit/offset и total согласованы", async () => {
    const first = await content.listPages({ limit: 2, offset: 0 })
    const second = await content.listPages({ limit: 2, offset: 2 })
    expect(first.items).toHaveLength(2)
    expect(first.limit).toBe(2)
    expect(first.offset).toBe(0)
    expect(first.total).toBeGreaterThanOrEqual(second.total > 0 ? 2 : 1)
    for (const page of [...first.items, ...(second.items ?? [])]) {
      expect(typeof page.slug).toBe("string")
    }
  })

  it("listNews с фильтром рубрики и listNewsCategories — контракт витрины", async () => {
    const category = await adminFetch<{ news_category: { id: string; slug: string } }>(
      "/admin/content/news-categories",
      { method: "POST", body: { slug: `${run}cat`, title: "Рубрика приемки 7.8" } }
    )
    const categoryId = category.body?.news_category.id ?? ""
    createdCategoryIds.push(categoryId)
    expect(categoryId).toBeTruthy()

    const news = await adminFetch<{ content_news: { id: string } }>("/admin/content/news", {
      method: "POST",
      body: {
        slug: `${run}news`,
        title: "Новость приемки 7.8",
        body: "Текст новости",
        category_id: categoryId,
        status: "published",
      },
    })
    const newsId = news.body?.content_news.id ?? ""
    createdNewsIds.push(newsId)
    expect(newsId).toBeTruthy()

    const inCategory = await content.listNews({ category: category.body!.news_category.slug })
    expect(inCategory.total).toBe(1)
    expect(inCategory.items[0]?.slug).toBe(`${run}news`)
    expect(inCategory.items[0]?.category?.slug).toBe(category.body!.news_category.slug)

    const categories = await content.listNewsCategories()
    expect(categories.some((c) => c.slug === category.body!.news_category.slug)).toBe(true)

    const direct = await content.getNewsArticle(`${run}news`)
    expect(direct?.title).toBe("Новость приемки 7.8")
  })

  it("несуществующая рубрика — пустой результат (total: 0)", async () => {
    const empty = await content.listNews({ category: "no-such-category-7-8" })
    expect(empty).toEqual({ items: [], total: 0, limit: 10, offset: 0 } satisfies PaginatedContent<never>)
  })
})

describe("MedusaContentSource: баннеры, меню, настройки, главная", () => {
  it("баннер по placement; DTO с мобильным изображением и подписью кнопки", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    )
    const form = new FormData()
    form.append("files", new Blob([png], { type: "image/png" }), "spec78.png")
    const upload = await fetch(`${baseUrl}/admin/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    })
    const uploaded = (await upload.json()) as { files: Array<{ id: string }> }
    createdFileIds.push(uploaded.files[0].id)

    const banner = await adminFetch<{ banner: { id: string } }>("/admin/content/banners", {
      method: "POST",
      body: {
        slug: `${run}banner`,
        image_file_id: uploaded.files[0].id,
        image_alt: "Баннер приемки 7.8",
        mobile_image_file_id: uploaded.files[0].id,
        mobile_image_alt: "Мобильный баннер приемки 7.8",
        link_url: "/catalog",
        link_label: "В каталог",
        placement: "home-top",
        sort_order: 500,
      },
    })
    const bannerId = banner.body?.banner.id ?? ""
    createdBannerIds.push(bannerId)
    expect(bannerId).toBeTruthy()

    // Баннеры кешируются (7.8): появление после создания — через инвалидацию.
    const banners = await waitFor(
      () => content.getBanners({ placement: "home-top" }),
      (list) => list.some((b) => b.slug === `${run}banner`)
    )
    const own = banners.find((b) => b.slug === `${run}banner`)
    expect(own?.image.alt).toBe("Баннер приемки 7.8")
    expect(own?.mobileImage?.alt).toBe("Мобильный баннер приемки 7.8")
    expect(own?.linkLabel).toBe("В каталог")
  })

  it("меню шапки и подвала — дерево без служебных полей", async () => {
    const header = await content.getNavigation("header")
    const footer = await content.getNavigation("footer")
    expect(header?.location).toBe("header")
    expect(footer?.location).toBe("footer")
    expect((header?.items.length ?? 0)).toBeGreaterThan(0)
    const serialized = JSON.stringify({ header, footer })
    expect(serialized).not.toContain("parent_id")
    expect(serialized).not.toContain("sort_order")
  })

  it("настройки сайта: только презентационные поля", async () => {
    const settings = await content.getSiteSettings()
    expect(settings).not.toBeNull()
    const serialized = JSON.stringify(settings).toLowerCase()
    for (const secret of ["secret", "password", "token", "api_key", "apikey"]) {
      expect(serialized).not.toContain(secret)
    }
  })

  it("контент главной: блоки закрытого набора типов", async () => {
    const home = await content.getHomeContent()
    expect(home).not.toBeNull()
    for (const block of home?.blocks ?? []) {
      expect(["text", "image", "link"]).toContain(block.type)
    }
  })
})
