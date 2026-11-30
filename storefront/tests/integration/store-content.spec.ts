import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты Store API контента (этап 7.5) на РЕАЛЬНОЙ Medusa:
 * публикация (только опубликованное), единообразный 404, скрытые рубрики,
 * расписание баннеров, DTO-проекция (медиа по URL, без file_id и служебных
 * полей), обязательность publishable API key. Данные прогона уникальны и
 * удаляются сами; seed-контент не затрагивается.
 */

const baseUrl =
  process.env.NUXT_MEDUSA_URL ??
  process.env.MEDUSA_PUBLIC_URL ??
  "http://localhost:9000"

const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ??
  process.env.MEDUSA_PUBLISHABLE_KEY

type ApiResult<T> = { status: number; body: T | null }

async function rawFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<ApiResult<T>> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  const body = (await res.json().catch(() => null)) as T | null
  return { status: res.status, body }
}

function storeFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; key?: string | null }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: {
      ...(init?.key === null ? {} : { "x-publishable-api-key": init?.key ?? publishableKey! }),
    },
  })
}

let adminToken = ""
function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

interface PageDto {
  slug: string
  title: string
  body: string
  template: string
  seo?: Record<string, unknown>
  publishedAt: string
  updatedAt: string
  [key: string]: unknown
}
interface NewsDto {
  slug: string
  title: string
  body: string
  cover?: { url: string; alt: string }
  category?: { slug: string; title: string }
  publishedAt: string
  [key: string]: unknown
}
interface BannerDto {
  slug: string
  image: { url: string; alt: string }
  placement: string
  [key: string]: unknown
}
interface Paginated<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

const run = `spec75s-${Date.now()}-`
const createdPages: string[] = []
const createdNews: string[] = []
const createdCategories: string[] = []
const createdBanners: string[] = []
const createdFiles: string[] = []

const INTERNAL_FIELDS = ["id", "status", "created_at", "updated_at", "deleted_at"]

async function uploadBannerImage(): Promise<string> {
  // Этап 7.6: серверная защита POST /admin/uploads принимает только
  // JPEG/PNG/WebP (SVG запрещен) — фикстура заменена с SVG на PNG,
  // сценарии расписания баннеров не изменились.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  )
  const form = new FormData()
  form.append("files", new Blob([png], { type: "image/png" }), "spec76s.png")
  const upload = await fetch(`${baseUrl}/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form,
  })
  const uploaded = (await upload.json()) as { files: Array<{ id: string }> }
  createdFiles.push(uploaded.files[0].id)
  return uploaded.files[0].id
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
  for (const id of createdPages) await adminFetch(`/admin/content/pages/${id}`, { method: "DELETE" })
  for (const id of createdNews) await adminFetch(`/admin/content/news/${id}`, { method: "DELETE" })
  for (const id of createdCategories)
    await adminFetch(`/admin/content/news-categories/${id}`, { method: "DELETE" })
  for (const id of createdBanners) await adminFetch(`/admin/content/banners/${id}`, { method: "DELETE" })
  for (const id of createdFiles) await adminFetch(`/admin/uploads/${id}`, { method: "DELETE" })
})

// ── Публикация ───────────────────────────────────────────────────────────────

describe("Store API контента: публикация", () => {
  const slug = `${run}pub`
  const draftSlug = `${run}draft`
  let pageId = ""
  let draftPageId = ""

  beforeAll(async () => {
    const created = await adminFetch<{ content_page: { id: string } }>("/admin/content/pages", {
      method: "POST",
      body: { slug, title: "Публичная страница прогона", body: "Markdown текст" },
    })
    pageId = created.body?.content_page.id ?? ""
    createdPages.push(pageId)
    await adminFetch(`/admin/content/pages/${pageId}/publish`, { method: "POST" })

    const draft = await adminFetch<{ content_page: { id: string } }>("/admin/content/pages", {
      method: "POST",
      body: { slug: draftSlug, title: "Черновик прогона", body: "Markdown текст" },
    })
    draftPageId = draft.body?.content_page.id ?? ""
    createdPages.push(draftPageId)
  })

  it("опубликованная страница доступна; DTO без служебных полей", async () => {
    const res = await storeFetch<PageDto>(`/store/content/pages/${slug}`)
    expect(res.status).toBe(200)
    expect(res.body?.publishedAt).toBeTruthy()
    for (const field of INTERNAL_FIELDS) {
      expect(res.body).not.toHaveProperty(field)
    }
  })

  it("DTO страницы содержит template (7.9); смена шаблона видна без ожидания TTL", async () => {
    // Страницы не кешируются (решение 7.8): правка template отражается
    // в Store API немедленно — негативного/позитивного кеша нет.
    const initial = await storeFetch<PageDto>(`/store/content/pages/${slug}`)
    expect(initial.body?.template).toBe("default")

    await adminFetch(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { template: "sidebar" },
    })
    const changed = await storeFetch<PageDto>(`/store/content/pages/${slug}`)
    expect(changed.status).toBe(200)
    expect(changed.body?.template).toBe("sidebar")

    const list = await storeFetch<Paginated<PageDto>>("/store/content/pages?limit=100")
    const inList = list.body?.items.find((page) => page.slug === slug)
    expect(inList?.template).toBe("sidebar")
  })

  it("черновик, снятая с публикации и удаленная — одинаковый 404 (тот же slug)", async () => {
    // Для ОДНОГО slug все три недоступных состояния неотличимы: тело 404
    // байт-в-байт совпадает (в сообщении только сам slug от клиента).
    const asDraft = await storeFetch<unknown>(`/store/content/pages/${draftSlug}`)
    expect(asDraft.status).toBe(404)
    await adminFetch(`/admin/content/pages/${draftPageId}/publish`, { method: "POST" })
    await adminFetch(`/admin/content/pages/${draftPageId}/unpublish`, { method: "POST" })
    const asUnpublished = await storeFetch<unknown>(`/store/content/pages/${draftSlug}`)
    expect(asUnpublished.status).toBe(404)
    expect(JSON.stringify(asUnpublished.body)).toBe(JSON.stringify(asDraft.body))
    await adminFetch(`/admin/content/pages/${draftPageId}`, { method: "DELETE" })
    createdPages.splice(createdPages.indexOf(draftPageId), 1)
    const asDeleted = await storeFetch<unknown>(`/store/content/pages/${draftSlug}`)
    expect(asDeleted.status).toBe(404)
    expect(JSON.stringify(asDeleted.body)).toBe(JSON.stringify(asDraft.body))
  })

  it("список содержит только опубликованные; total по фильтру", async () => {
    const res = await storeFetch<Paginated<PageDto>>("/store/content/pages?limit=100")
    expect(res.status).toBe(200)
    expect(res.body?.items.every((page) => page.publishedAt)).toBe(true)
    expect(res.body?.items.some((page) => page.slug === slug)).toBe(true)
    expect(res.body?.total).toBe(res.body?.items.length)
  })

  it("публичный клиент не может изменить фильтр публикации (?status=draft → 400)", async () => {
    const res = await storeFetch("/store/content/pages?status=draft")
    expect(res.status).toBe(400)
  })

  it("publishable API key обязателен (без ключа → 400)", async () => {
    const res = await storeFetch("/store/content/pages", { key: null })
    expect(res.status).toBe(400)
  })

  it("некорректный publishable key → 400", async () => {
    const res = await storeFetch("/store/content/pages", { key: "pk_invalid" })
    expect(res.status).toBe(400)
  })
})

// ── Рубрики и скрытая категория ─────────────────────────────────────────────

describe("Store API контента: рубрики новостей и скрытая категория", () => {
  const hiddenSlug = `${run}hidden`
  const newsSlug = `${run}hidden-news`
  let hiddenCategoryId = ""

  beforeAll(async () => {
    const cat = await adminFetch<{ news_category: { id: string } }>(
      "/admin/content/news-categories",
      { method: "POST", body: { slug: hiddenSlug, title: "Скрытая рубрика", is_visible: false } }
    )
    hiddenCategoryId = cat.body?.news_category.id ?? ""
    createdCategories.push(hiddenCategoryId)
    const news = await adminFetch<{ content_news: { id: string } }>("/admin/content/news", {
      method: "POST",
      body: {
        slug: newsSlug,
        title: "Новость скрытой рубрики",
        body: "Текст",
        category_id: hiddenCategoryId,
        status: "published",
      },
    })
    createdNews.push(news.body?.content_news.id ?? "")
  })

  it("скрытая рубрика не выводится в публичном рубрикаторе", async () => {
    const res = await storeFetch<Array<{ slug: string }>>("/store/content/news-categories")
    expect(res.status).toBe(200)
    expect(res.body?.some((c) => c.slug === hiddenSlug)).toBe(false)
    for (const category of res.body ?? []) {
      expect(Object.keys(category).sort()).toEqual(["slug", "title"])
    }
  })

  it("новость скрытой рубрики доступна по slug, но не раскрывает рубрику", async () => {
    const res = await storeFetch<NewsDto>(`/store/content/news/${newsSlug}`)
    expect(res.status).toBe(200)
    expect(res.body?.category).toBeUndefined()
  })

  it("фильтр по slug скрытой рубрики возвращает её новости без данных рубрики", async () => {
    const res = await storeFetch<Paginated<NewsDto>>(
      `/store/content/news?category=${hiddenSlug}`
    )
    expect(res.status).toBe(200)
    expect(res.body?.total).toBe(1)
    expect(res.body?.items[0].slug).toBe(newsSlug)
    expect(res.body?.items[0].category).toBeUndefined()
  })

  it("несуществующая рубрика — пустой результат (total: 0)", async () => {
    const res = await storeFetch<Paginated<NewsDto>>("/store/content/news?category=нет-такой")
    expect(res.status).toBe(200)
    expect(res.body?.total).toBe(0)
  })
})

// ── Расписание баннеров ─────────────────────────────────────────────────────

describe("Store API контента: расписание баннеров (UTC, включительно)", () => {
  let fileId = ""

  const iso = (deltaSeconds: number): string =>
    new Date(Date.now() + deltaSeconds * 1000).toISOString()

  const expected: string[] = []

  beforeAll(async () => {
    fileId = await uploadBannerImage()
    const cases: Array<[string, string | undefined, string | undefined, boolean]> = [
      [`${run}future`, iso(3600), iso(7200), true],
      [`${run}active`, iso(-60), iso(3600), true],
      [`${run}expired`, iso(-7200), iso(-3600), true],
      [`${run}disabled`, undefined, undefined, false],
      [`${run}always`, undefined, undefined, true],
    ]
    for (const [slug, starts, ends, isActive] of cases) {
      const res = await adminFetch<{ banner: { id: string } }>("/admin/content/banners", {
        method: "POST",
        body: {
          slug,
          image_file_id: fileId,
          image_alt: "Баннер прогона",
          placement: "home-top",
          ...(starts ? { starts_at: starts } : {}),
          ...(ends ? { ends_at: ends } : {}),
          is_active: isActive,
        },
      })
      createdBanners.push(res.body?.banner.id ?? "")
      if (isActive && slug !== `${run}future` && slug !== `${run}expired`) {
        expected.push(slug)
      }
    }
    // банник на границе: starts_at = сейчас (включительно)
    const boundary = await adminFetch<{ banner: { id: string } }>("/admin/content/banners", {
      method: "POST",
      body: {
        slug: `${run}boundary`,
        image_file_id: fileId,
        image_alt: "Баннер прогона",
        placement: "home-top",
        starts_at: new Date().toISOString(),
        ends_at: iso(3600),
      },
    })
    createdBanners.push(boundary.body?.banner.id ?? "")
    expected.push(`${run}boundary`)
  })

  it("placement опционален; неизвестный слот → 400 (закрытый набор)", async () => {
    // Этап 7.8: без placement — активные баннеры всех слотов (контракт
    // ContentSource, семантика локального источника 7.2); значение вне
    // закрытого набора по-прежнему 400.
    const all = await storeFetch("/store/content/banners")
    expect(all.status).toBe(200)
    const invalid = await storeFetch("/store/content/banners?placement=sidebar")
    expect(invalid.status).toBe(400)
  })

  it("видимы только активные баннеры в окне показа (будущий/истекший/отключенный скрыты)", async () => {
    const res = await storeFetch<BannerDto[]>("/store/content/banners?placement=home-top")
    expect(res.status).toBe(200)
    // В слоте могут быть seed-баннеры — сравниваем только баннеры прогона
    const slugs = (res.body ?? []).map((banner) => banner.slug).filter((slug) => slug.startsWith(run))
    expect(slugs).toEqual(expected)
  })

  it("DTO баннера: image по URL, без file_id и служебных полей", async () => {
    const res = await storeFetch<BannerDto[]>("/store/content/banners?placement=home-top")
    const banner = (res.body ?? []).find((b) => b.slug === `${run}active`)
    expect(banner?.image.url).toContain("/static/")
    expect(banner?.image.alt).toBe("Баннер прогона")
    const serialized = JSON.stringify(res.body)
    expect(serialized).not.toContain("file_id")
    for (const field of INTERNAL_FIELDS) {
      expect(serialized).not.toContain(`"${field}"`)
    }
  })
})

// ── Навигация, главная, настройки ────────────────────────────────────────────

describe("Store API контента: навигация, главная и настройки сайта", () => {
  it("дерево меню: DTO { location, items } без id/parent_id/sort_order", async () => {
    const res = await storeFetch<{ location: string; items: Array<Record<string, unknown>> }>(
      "/store/content/navigation/header"
    )
    expect(res.status).toBe(200)
    expect(res.body?.location).toBe("header")
    expect(res.body?.items.length).toBeGreaterThan(0)
    const serialized = JSON.stringify(res.body)
    expect(serialized).not.toContain("parent_id")
    expect(serialized).not.toContain("sort_order")
    expect(serialized).not.toContain("is_visible")
  })

  it("неизвестное расположение меню → 400", async () => {
    const res = await storeFetch("/store/content/navigation/sidebar")
    expect(res.status).toBe(400)
  })

  it("главная: DTO HomeContent, hero-изображение по URL, без file_id", async () => {
    const res = await storeFetch<Record<string, unknown>>("/store/content/home")
    expect(res.status).toBe(200)
    const serialized = JSON.stringify(res.body)
    expect(serialized).not.toContain("FileId")
    expect(serialized).not.toContain("file_id")
  })

  it("настройки сайта: только презентационные поля, без секретов", async () => {
    const res = await storeFetch<Record<string, unknown>>("/store/content/site-settings")
    expect(res.status).toBe(200)
    const serialized = JSON.stringify(res.body).toLowerCase()
    for (const secret of ["secret", "password", "token", "api_key", "apikey"]) {
      expect(serialized).not.toContain(secret)
    }
    const settings = res.body as { logo?: { url: string; alt: string } }
    expect(settings.logo?.url).toContain("/static/")
  })
})
