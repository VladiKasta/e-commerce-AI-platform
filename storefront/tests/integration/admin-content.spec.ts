import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты Admin API Content Module (этап 7.5) на РЕАЛЬНОЙ
 * Medusa. Проверяется собственный слой (маршруты, валидация, публикация,
 * правила категорий/навигации, singleton, авторизация), а не внутренности
 * MedusaService. Данные прогона уникальны (`spec75-<timestamp>`),
 * удаляются сами в afterAll; seed-контент не затрагивается.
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

let adminToken = ""
function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; token?: string }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${init?.token ?? adminToken}` },
  })
}

interface EntityRow {
  id: string
  slug: string
  status?: string
  published_at?: string | null
  [key: string]: unknown
}

interface PageResponse {
  content_page: EntityRow
}
interface NewsResponse {
  content_news: EntityRow
}
interface CategoryResponse {
  news_category: EntityRow
}
interface BannerResponse {
  banner: EntityRow
}
interface ListResponse {
  content_pages?: EntityRow[]
  content_news?: EntityRow[]
  news_categories?: EntityRow[]
  banners?: EntityRow[]
  navigation_items?: EntityRow[]
  count: number
  limit: number
  offset: number
}
interface ErrorResponse {
  type?: string
  message?: string
}

const run = `spec75a-${Date.now()}-`
const createdPages: string[] = []
const createdNews: string[] = []
const createdCategories: string[] = []
const createdBanners: string[] = []
const createdNavItems: string[] = []
const uploadedFiles: string[] = []

async function createPage(slug: string, extra: Record<string, unknown> = {}) {
  const res = await adminFetch<PageResponse>("/admin/content/pages", {
    method: "POST",
    body: { slug, title: `Страница ${slug}`, body: "## Текст\n\nMarkdown.", ...extra },
  })
  if (res.status === 201 && res.body) {
    createdPages.push(res.body.content_page.id)
  }
  return res
}

async function deleteQuiet(path: string): Promise<void> {
  await adminFetch(path, { method: "DELETE" })
}

beforeAll(async () => {
  expect(adminEmail).toBeTruthy()
  expect(adminPassword).toBeTruthy()
  const login = await rawFetch<{ token: string }>("/auth/user/emailpass", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword },
  })
  expect(login.status).toBe(200)
  adminToken = login.body?.token ?? ""
  expect(adminToken).toBeTruthy()
})

afterAll(async () => {
  for (const id of createdPages) await deleteQuiet(`/admin/content/pages/${id}`)
  for (const id of createdNews) await deleteQuiet(`/admin/content/news/${id}`)
  for (const id of createdCategories) await deleteQuiet(`/admin/content/news-categories/${id}`)
  for (const id of createdBanners) await deleteQuiet(`/admin/content/banners/${id}`)
  for (const id of createdNavItems) await deleteQuiet(`/admin/content/navigation/${id}`)
  for (const id of uploadedFiles) await deleteQuiet(`/admin/uploads/${id}`)
})

// ── Авторизация (матрица доступа) ────────────────────────────────────────────

describe("Admin API контента: авторизация (штатная Medusa)", () => {
  it("анонимный доступ → 401", async () => {
    const res = await rawFetch("/admin/content/pages")
    expect(res.status).toBe(401)
  })

  it("недействительный токен → 401", async () => {
    const res = await rawFetch("/admin/content/pages", {
      headers: { Authorization: "Bearer not-a-valid-token" },
    })
    expect(res.status).toBe(401)
  })

  it("JWT покупателя не авторизует Admin API → 401", async () => {
    const email = `${run}customer@example.com`
    await rawFetch("/auth/customer/emailpass/register", {
      method: "POST",
      body: { email, password: "Passw0rd!secret" },
      headers: { "x-publishable-api-key": publishableKey! },
    })
    const login = await rawFetch<{ token: string }>("/auth/customer/emailpass", {
      method: "POST",
      body: { email, password: "Passw0rd!secret" },
      headers: { "x-publishable-api-key": publishableKey! },
    })
    expect(login.status).toBe(200)
    const res = await adminFetch("/admin/content/pages", {
      token: login.body?.token ?? "",
    })
    expect(res.status).toBe(401)
  })

  it("действительный admin JWT → 200", async () => {
    const res = await adminFetch<ListResponse>("/admin/content/pages?limit=1")
    expect(res.status).toBe(200)
    expect(res.body?.limit).toBe(1)
  })

  it("действительная admin session (cookie) → 200", async () => {
    const session = await fetch(`${baseUrl}/auth/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(session.status).toBe(200)
    const cookie = session.headers.get("set-cookie")?.split(";")[0] ?? ""
    expect(cookie).toContain("connect.sid=")
    const res = await fetch(`${baseUrl}/admin/content/pages`, {
      headers: { Cookie: cookie },
    })
    expect(res.status).toBe(200)
  })
})

// ── Жизненный цикл страницы и публикация ─────────────────────────────────────

describe("Admin API контента: страницы и публикация", () => {
  const slug = `${run}page`
  let pageId = ""

  it("создание → 201 draft без published_at", async () => {
    const res = await createPage(slug)
    expect(res.status).toBe(201)
    expect(res.body?.content_page.status).toBe("draft")
    expect(res.body?.content_page.published_at).toBeNull()
    pageId = res.body?.content_page.id ?? ""
  })

  it("publish фиксирует published_at первой публикацией", async () => {
    const res = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}/publish`, {
      method: "POST",
    })
    expect(res.status).toBe(200)
    expect(res.body?.content_page.status).toBe("published")
    expect(res.body?.content_page.published_at).toBeTruthy()
  })

  it("повторная публикация — no-op с той же датой", async () => {
    const first = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`)
    const again = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}/publish`, {
      method: "POST",
    })
    expect(again.body?.content_page.published_at).toBe(first.body?.content_page.published_at)
  })

  it("unpublish сохраняет published_at, повторная публикация — исходная дата", async () => {
    const original = (
      await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`)
    ).body?.content_page.published_at
    const unpublished = await adminFetch<PageResponse>(
      `/admin/content/pages/${pageId}/unpublish`,
      { method: "POST" }
    )
    expect(unpublished.body?.content_page.status).toBe("draft")
    expect(unpublished.body?.content_page.published_at).toBe(original)
    const republished = await adminFetch<PageResponse>(
      `/admin/content/pages/${pageId}/publish`,
      { method: "POST" }
    )
    expect(republished.body?.content_page.published_at).toBe(original)
  })

  it("редактирование меняет updated_at и не трогает published_at", async () => {
    const before = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`)
    const updated = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { title: `Обновлено ${slug}` },
    })
    expect(updated.status).toBe(200)
    expect(updated.body?.content_page.published_at).toBe(
      before.body?.content_page.published_at
    )
    expect(new Date(updated.body!.content_page.updated_at as string).getTime()).toBeGreaterThan(
      new Date(before.body!.content_page.updated_at as string).getTime()
    )
  })

  it("список: фильтры статуса, поиск по названию, count и пагинация", async () => {
    const draftOnly = await adminFetch<ListResponse>(
      `/admin/content/pages?status=draft&limit=100`
    )
    expect(draftOnly.body?.content_pages.every((p) => p.status === "draft")).toBe(true)
    const q = await adminFetch<ListResponse>(
      `/admin/content/pages?q=${encodeURIComponent("Обновлено")}&limit=100`
    )
    expect(q.body?.content_pages.some((p) => p.slug === slug)).toBe(true)
    const limited = await adminFetch<ListResponse>("/admin/content/pages?limit=2&offset=0")
    expect(limited.body?.content_pages.length).toBeLessThanOrEqual(2)
    expect(limited.body?.count).toBeGreaterThanOrEqual(5)
  })

  it("slug уникален среди живых записей; после удаления — свободен", async () => {
    const dup = await createPage(slug)
    expect(dup.status).toBe(400)
    await adminFetch(`/admin/content/pages/${pageId}`, { method: "DELETE" })
    createdPages.splice(createdPages.indexOf(pageId), 1)
    const recreated = await createPage(slug, { status: "published" })
    expect(recreated.status).toBe(201)
    pageId = recreated.body?.content_page.id ?? ""
  })
})

// ── Шаблоны страниц (этап 7.9, решение №48) ─────────────────────────────────

describe("Admin API контента: шаблоны страниц (7.9)", () => {
  const slug = `${run}tpl`
  let pageId = ""

  interface PageTemplateRow {
    id: string
    label: string
    description: string
  }
  interface TemplatesResponse {
    page_templates: PageTemplateRow[]
    count: number
  }

  it("реестр: анонимно и с JWT покупателя — 401 (штатная админ-авторизация)", async () => {
    expect((await rawFetch("/admin/content/page-templates")).status).toBe(401)
    const customerEmail = `${run}tpl-customer@example.com`
    await rawFetch("/auth/customer/emailpass/register", {
      method: "POST",
      body: { email: customerEmail, password: "Passw0rd!secret" },
      headers: { "x-publishable-api-key": publishableKey! },
    })
    const login = await rawFetch<{ token: string }>("/auth/customer/emailpass", {
      method: "POST",
      body: { email: customerEmail, password: "Passw0rd!secret" },
      headers: { "x-publishable-api-key": publishableKey! },
    })
    expect(login.status).toBe(200)
    const res = await adminFetch("/admin/content/page-templates", {
      token: login.body?.token ?? "",
    })
    expect(res.status).toBe(401)
  })

  it("реестр (маршрут 99): стартовые шаблоны V1 с id/label/description", async () => {
    const res = await adminFetch<TemplatesResponse>("/admin/content/page-templates")
    expect(res.status).toBe(200)
    expect(res.body?.page_templates.map((t) => t.id)).toEqual([
      "default",
      "sidebar",
      "full-width",
      "landing",
    ])
    expect(res.body?.count).toBe(4)
    for (const template of res.body?.page_templates ?? []) {
      expect(template.label.trim()).not.toBe("")
      expect(template.description.trim()).not.toBe("")
    }
  })

  it("создание без template → default; с template → выбранное значение", async () => {
    const plain = await createPage(`${run}tpl-plain`)
    expect(plain.status).toBe(201)
    expect(plain.body?.content_page.template).toBe("default")

    const withTemplate = await createPage(slug, { template: "sidebar" })
    expect(withTemplate.status).toBe(201)
    expect(withTemplate.body?.content_page.template).toBe("sidebar")
    pageId = withTemplate.body?.content_page.id ?? ""
  })

  it("смена шаблона не изменяет другие поля страницы", async () => {
    const before = (await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`)).body
      ?.content_page
    const updated = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { template: "full-width" },
    })
    expect(updated.status).toBe(200)
    const page = updated.body?.content_page
    expect(page?.template).toBe("full-width")
    expect(page?.title).toBe(before?.title)
    expect(page?.slug).toBe(before?.slug)
    expect(page?.body).toBe(before?.body)
    expect(page?.seo).toEqual(before?.seo)
    expect(page?.published_at).toBe(before?.published_at)
    expect(page?.status).toBe(before?.status)
  })

  it("обновление без template сохраняет текущее значение", async () => {
    const updated = await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { title: `Шаблонная ${slug}` },
    })
    expect(updated.status).toBe(200)
    expect(updated.body?.content_page.template).toBe("full-width")
  })

  it("неизвестный идентификатор и недопустимые значения → 400", async () => {
    for (const value of [
      "showrooms",
      "Default",
      "",
      "./components/Page.vue",
      "/app/pages/x.vue",
      "http://localhost/x",
      "default extra",
    ]) {
      const create = await createPage(`${run}tpl-bad`, { template: value })
      expect(create.status, `create template=${JSON.stringify(value)}`).toBe(400)
      const update = await adminFetch(`/admin/content/pages/${pageId}`, {
        method: "POST",
        body: { template: value },
      })
      expect(update.status, `update template=${JSON.stringify(value)}`).toBe(400)
    }
    // null отвергается (template — строка; очистки поля не существует).
    const nullUpdate = await adminFetch(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { template: null },
    })
    expect(nullUpdate.status).toBe(400)
    // Значение страницы не изменилось после отклоненных попыток.
    const page = (await adminFetch<PageResponse>(`/admin/content/pages/${pageId}`)).body
      ?.content_page
    expect(page?.template).toBe("full-width")
  })
})

// ── Новости, категории: правила удаления ─────────────────────────────────────

describe("Admin API контента: новости и категории", () => {
  const catSlug = `${run}cat`
  const draftNewsSlug = `${run}draft-news`
  let categoryId = ""
  let draftNewsId = ""

  it("создание категории и новости-черновика в ней", async () => {
    const cat = await adminFetch<CategoryResponse>("/admin/content/news-categories", {
      method: "POST",
      body: { slug: catSlug, title: "Категория прогона" },
    })
    expect(cat.status).toBe(201)
    categoryId = cat.body?.news_category.id ?? ""
    createdCategories.push(categoryId)

    const news = await adminFetch<NewsResponse>("/admin/content/news", {
      method: "POST",
      body: {
        slug: draftNewsSlug,
        title: "Черновик в категории",
        body: "Текст новости",
        category_id: categoryId,
      },
    })
    expect(news.status).toBe(201)
    expect(news.body?.content_news.status).toBe("draft")
    draftNewsId = news.body?.content_news.id ?? ""
    createdNews.push(draftNewsId)
  })

  it("удаление непустой категории запрещено (черновики считаются) → 400", async () => {
    const res = await adminFetch<ErrorResponse>(
      `/admin/content/news-categories/${categoryId}`,
      { method: "DELETE" }
    )
    expect(res.status).toBe(400)
    expect(res.body?.type).toBe("not_allowed")
  })

  it("после удаления новостей категория удаляется; фильтр списка по category_id", async () => {
    await adminFetch(`/admin/content/news/${draftNewsId}`, { method: "DELETE" })
    createdNews.splice(createdNews.indexOf(draftNewsId), 1)
    const filtered = await adminFetch<ListResponse>(
      `/admin/content/news?category_id=${categoryId}`
    )
    expect(filtered.body?.count).toBe(0)
    const del = await adminFetch(`/admin/content/news-categories/${categoryId}`, {
      method: "DELETE",
    })
    expect(del.status).toBe(200)
    createdCategories.splice(createdCategories.indexOf(categoryId), 1)
  })

  it("новость с несуществующей категорией → 404 (контракт retrieve)", async () => {
    const res = await adminFetch<NewsResponse>("/admin/content/news", {
      method: "POST",
      body: {
        slug: `${run}bad-cat-news`,
        title: "x",
        body: "Текст",
        category_id: "no-such-category",
      },
    })
    expect(res.status).toBe(404)
  })
})

// ── Навигация ───────────────────────────────────────────────────────────────

describe("Admin API контента: навигация", () => {
  const label = `Прогон 75 ${Date.now()}`
  let parentId = ""
  let childId = ""

  it("создание родителя и подпункта (один уровень)", async () => {
    const parent = await adminFetch<{ navigation_item: EntityRow }>(
      "/admin/content/navigation",
      { method: "POST", body: { location: "header", label, url: "/catalog" } }
    )
    expect(parent.status).toBe(201)
    parentId = parent.body?.navigation_item.id ?? ""
    createdNavItems.push(parentId)

    const child = await adminFetch<{ navigation_item: EntityRow }>(
      "/admin/content/navigation",
      {
        method: "POST",
        body: { location: "header", label: `${label} — подпункт`, url: "/catalog", parent_id: parentId },
      }
    )
    expect(child.status).toBe(201)
    childId = child.body?.navigation_item.id ?? ""
    createdNavItems.push(childId)
  })

  it("второй уровень вложенности запрещен → 400", async () => {
    const res = await adminFetch("/admin/content/navigation", {
      method: "POST",
      body: {
        location: "header",
        label: `${label} — внук`,
        url: "/",
        parent_id: childId,
      },
    })
    expect(res.status).toBe(400)
  })

  it("родитель из другого меню запрещен → 400", async () => {
    const res = await adminFetch("/admin/content/navigation", {
      method: "POST",
      body: { location: "footer", label: "x", url: "/", parent_id: parentId },
    })
    expect(res.status).toBe(400)
  })

  it("удаление родителя с подпунктами запрещено → 400; перенос в другое меню с детьми запрещен", async () => {
    const del = await adminFetch(`/admin/content/navigation/${parentId}`, { method: "DELETE" })
    expect(del.status).toBe(400)
    const move = await adminFetch(`/admin/content/navigation/${parentId}`, {
      method: "POST",
      body: { location: "footer" },
    })
    expect(move.status).toBe(400)
  })

  it("частичное обновление и снятие родителя (parent_id: null)", async () => {
    const res = await adminFetch<{ navigation_item: EntityRow }>(
      `/admin/content/navigation/${childId}`,
      { method: "POST", body: { parent_id: null } }
    )
    expect(res.status).toBe(200)
    expect(res.body?.navigation_item.parent_id).toBeNull()
  })

  it("очистка: удаление пунктов; список с фильтром location", async () => {
    const listed = await adminFetch<ListResponse>(
      `/admin/content/navigation?location=footer&limit=100`
    )
    expect(listed.body?.navigation_items.every((i) => i.location === "footer")).toBe(true)
    await adminFetch(`/admin/content/navigation/${childId}`, { method: "DELETE" })
    createdNavItems.splice(createdNavItems.indexOf(childId), 1)
    await adminFetch(`/admin/content/navigation/${parentId}`, { method: "DELETE" })
    createdNavItems.splice(createdNavItems.indexOf(parentId), 1)
  })
})

// ── Singleton: главная ───────────────────────────────────────────────────────

describe("Admin API контента: singleton главной", () => {
  it("повторный POST — идемпотентный upsert (контент не дублируется и не портится)", async () => {
    // Читаем текущий контент (seed) и повторно сохраняем ЕГО ЖЕ — тест
    // не перезаписывает пользовательские данные.
    const before = await adminFetch<{ home: Record<string, unknown> | null }>(
      "/admin/content/home"
    )
    expect(before.status).toBe(200)
    const payload = {
      hero: before.body?.home?.hero ?? undefined,
      blocks: before.body?.home?.blocks ?? [],
    }
    const first = await adminFetch("/admin/content/home", { method: "POST", body: payload })
    expect(first.status).toBe(200)
    const second = await adminFetch("/admin/content/home", { method: "POST", body: payload })
    expect(second.status).toBe(200)
    const get = await adminFetch<{ home: Record<string, unknown> | null }>("/admin/content/home")
    expect(get.body?.home?.id).toBe("home")
    expect(get.body?.home?.hero).toEqual(before.body?.home?.hero)
    expect(get.body?.home?.blocks).toEqual(before.body?.home?.blocks)
  })
})

// ── Медиа ────────────────────────────────────────────────────────────────────

describe("Admin API контента: медиа (штатный File Module)", () => {
  it("несуществующий file_id при создании баннера → 400", async () => {
    const res = await adminFetch<BannerResponse>("/admin/content/banners", {
      method: "POST",
      body: {
        slug: `${run}broken-banner`,
        image_file_id: "no-such-file-xyz.svg",
        image_alt: "Alt",
        placement: "home-top",
      },
    })
    expect(res.status).toBe(400)
    expect(res.body?.message).toContain("не найдены")
  })

  it("загрузка файла → баннер с file_id → повторное использование файла", async () => {
    // Этап 7.6: серверная защита POST /admin/uploads принимает только
    // JPEG/PNG/WebP (SVG запрещен) — фикстура уведомлена с SVG на PNG,
    // сам сценарий (один файл у двух баннеров) не изменился.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    )
    const form = new FormData()
    form.append("files", new Blob([png], { type: "image/png" }), "spec75.png")
    const upload = await fetch(`${baseUrl}/admin/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    })
    expect(upload.status).toBe(200)
    const uploaded = (await upload.json()) as { files: Array<{ id: string; url: string }> }
    const fileId = uploaded.files[0].id
    uploadedFiles.push(fileId)
    expect(fileId).toBeTruthy()
    expect(uploaded.files[0].url).toContain("/static/")

    for (const slug of [`${run}banner-1`, `${run}banner-2`]) {
      const res = await adminFetch<BannerResponse>("/admin/content/banners", {
        method: "POST",
        body: {
          slug,
          image_file_id: fileId,
          image_alt: "Баннер прогона",
          placement: "home-top",
          is_active: false,
        },
      })
      expect(res.status).toBe(201)
      createdBanners.push(res.body!.banner.id)
    }
  })
})

// ── Безопасность контента ────────────────────────────────────────────────────

describe("Admin API контента: серверная валидация вредоносных данных", () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["сырой HTML в body", { body: "<script>alert(1)</script>" }],
    ["javascript: в canonical URL", { seo: { canonicalUrl: "javascript:alert(1)" } }],
    ["protocol-relative URL", { seo: { canonicalUrl: "//evil.example/x" } }],
    ["javascript: внутри Markdown-ссылки", { body: "[x](javascript:alert(1))" }],
    ["data: внутри Markdown-изображения", { body: "![x](data:text/html,<b>)" }],
    ["обход через табуляцию в схеме", { body: "[x](jav\tascript:alert(1))" }],
    ["управляющие символы в title", { title: "за\u0007головок" }],
    ["неизвестное поле тела", { unknownField: "x" }],
  ]

  for (const [label, patch] of cases) {
    it(`отвергает: ${label}`, async () => {
      const res = await adminFetch<ErrorResponse>("/admin/content/pages", {
        method: "POST",
        body: {
          slug: `${run}sec-${cases.findIndex((c) => c[0] === label)}`,
          title: "t",
          body: "Текст",
          ...patch,
        },
      })
      expect(res.status).toBe(400)
    })
  }

  it("отвергает зарезервированный slug и некорректный slug", async () => {
    for (const slug of ["cart", "news", "Не-slug", "UPPER"]) {
      const res = await createPage(`${run}${slug.toLowerCase()}`, { slug })
      expect(res.status).toBe(400)
    }
  })

  it("отвергает секреты/неизвестные поля в настройках сайта", async () => {
    const res = await adminFetch<ErrorResponse>("/admin/content/site-settings", {
      method: "POST",
      body: { secret_token: "x" },
    })
    expect(res.status).toBe(400)
  })
})
