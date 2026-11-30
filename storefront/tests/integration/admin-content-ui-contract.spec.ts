import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты контракта Admin UI контента (этап 7.7) на РЕАЛЬНОЙ
 * Medusa.
 *
 * Закрепляется контракт, на который опираются формы Admin UI (7.7) и который
 * появился/был выправлен этим этапом:
 * - «очистить поле» через null (контракт 7.7): обложка/анонс/рубрика
 *   новости, расписание и опциональные поля баннера, медиа и график
 *   настроек сайта — null ≠ undefined (undefined = «не менять»);
 * - favicon_alt настройки сайта хранится и возвращается (дефект 7.5:
 *   колонки не было — значение терялось, Store DTO не видел favicon);
 * - редакционная дата published_at: черновик с датой → publish сохраняет
 *   дату (форма «Дата публикации»), опубликованный материал дату не меняет.
 *
 * Данные прогона уникальны (`spec77-<timestamp>`), удаляются в afterAll;
 * singleton настроек сайта восстанавливается в исходное состояние.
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

const run = `spec77-${Date.now()}`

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
async function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<ApiResult<T>> {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

interface Row {
  id: string
  slug: string
  [key: string]: unknown
}
interface EntityResponse {
  content_page?: Row
  content_news?: Row
  banner?: Row
  site_settings?: Row | null
}
interface UploadsResponse {
  files: Array<{ id: string; url: string }>
}

let uploadedFileId = ""
const createdIds: Array<{ kind: "pages" | "news" | "banners" | "news-categories"; id: string }> = []
let originalSettings: Record<string, unknown> | null = null

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
)

async function uploadFixture(): Promise<string> {
  const form = new FormData()
  form.append("files", new Blob([PNG_1PX], { type: "image/png" }), `${run}-cover.png`)
  const res = await fetch(`${baseUrl}/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form,
  })
  expect(res.status).toBe(200)
  const body = (await res.json()) as UploadsResponse
  expect(body.files?.[0]?.id).toBeTruthy()
  return body.files[0].id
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

  uploadedFileId = await uploadFixture()

  // Исходное состояние singleton настроек сайта — восстановим в afterAll.
  const settings = await adminFetch<EntityResponse>("/admin/content/site-settings")
  expect(settings.status).toBe(200)
  originalSettings = (settings.body?.site_settings ?? null) as Record<string, unknown> | null
})

afterAll(async () => {
  // Порядок: сначала записи контента (guard удаления файлов), затем файлы,
  // затем восстановление singleton настроек (только поля контракта —
  // служебные id/created_at/updated_at strict-схемой запрещены).
  for (const { kind, id } of createdIds.reverse()) {
    await adminFetch(`/admin/content/${kind}/${id}`, { method: "DELETE" })
  }
  if (originalSettings !== null) {
    // Колонки с null-очисткой (7.7): logo/favicon/hours можно вернуть null-ом;
    // JSON-поля (contacts/socials/legal/seo) strict-схемой null не принимаются
    // — при исходном null они просто не включаются в тело восстановления.
    const restore: Record<string, unknown> = {
      logo_file_id: originalSettings.logo_file_id ?? null,
      logo_alt: originalSettings.logo_alt ?? null,
      favicon_file_id: originalSettings.favicon_file_id ?? null,
      favicon_alt: originalSettings.favicon_alt ?? null,
      hours: originalSettings.hours ?? null,
    }
    for (const key of ["contacts", "socials", "legal", "seo"] as const) {
      if (originalSettings[key] != null) {
        restore[key] = originalSettings[key]
      }
    }
    await adminFetch("/admin/content/site-settings", { method: "POST", body: restore })
  }
  if (uploadedFileId !== "") {
    await adminFetch(`/admin/uploads/${uploadedFileId}`, { method: "DELETE" })
  }
})

const track = (kind: "pages" | "news" | "banners" | "news-categories", id: string): string => {
  createdIds.push({ kind, id })
  return id
}

// ── «Очистить поле» у новости (обложка, анонс, рубрика) ──────────────────────

describe("Admin UI контракт 7.7: очистка полей новости через null", () => {
  it("обложка очищается null-парой; односторонний null отвергается", async () => {
    // рубрика для проверки очистки category_id
    const category = await adminFetch<{ news_category: Row }>("/admin/content/news-categories", {
      method: "POST",
      body: { slug: `${run}-rubrika`, title: "Рубрика 7.7" },
    })
    expect(category.status).toBe(201)
    const categoryId = track("news-categories", category.body!.news_category.id)

    const created = await adminFetch<{ content_news: Row }>("/admin/content/news", {
      method: "POST",
      body: {
        slug: `${run}-news`,
        title: "Новость 7.7",
        body: "Текст",
        excerpt: "Анонс",
        cover_file_id: uploadedFileId,
        cover_alt: "Обложка",
        category_id: categoryId,
      },
    })
    expect(created.status).toBe(201)
    const newsId = track("news", created.body!.content_news.id)
    expect(created.body!.content_news.cover_file_id).toBe(uploadedFileId)

    // «удаление ссылки» в форме: null-пара + пустые анонс/рубрика
    const cleared = await adminFetch<{ content_news: Row }>(`/admin/content/news/${newsId}`, {
      method: "POST",
      body: {
        cover_file_id: null,
        cover_alt: null,
        excerpt: null,
        category_id: null,
      },
    })
    expect(cleared.status).toBe(200)
    expect(cleared.body!.content_news.cover_file_id).toBeNull()
    expect(cleared.body!.content_news.cover_alt).toBeNull()
    expect(cleared.body!.content_news.excerpt).toBeNull()
    expect(cleared.body!.content_news.category_id).toBeNull()

    // односторонний null по-прежнему запрещен (пары file_id+alt)
    const oneSided = await adminFetch(`/admin/content/news/${newsId}`, {
      method: "POST",
      body: { cover_file_id: uploadedFileId },
    })
    expect(oneSided.status).toBe(400)

    // undefined = «не менять» (частичное обновление не трогает поля)
    const untouched = await adminFetch<{ content_news: Row }>(`/admin/content/news/${newsId}`, {
      method: "POST",
      body: { title: "Новость 7.7 (правка)" },
    })
    expect(untouched.status).toBe(200)
    expect(untouched.body!.content_news.cover_file_id).toBeNull()
  })
})

// ── «Очистить поле» у баннера (расписание, текст, ссылка, mobile-изображение) ─

describe("Admin UI контракт 7.7: очистка полей баннера через null", () => {
  it("расписание и опциональные поля очищаются; окно и mobile-пара валидируются", async () => {
    const created = await adminFetch<{ banner: Row }>("/admin/content/banners", {
      method: "POST",
      body: {
        slug: `${run}-banner`,
        title: "Баннер 7.7",
        image_file_id: uploadedFileId,
        image_alt: "Изображение",
        mobile_image_file_id: uploadedFileId,
        mobile_image_alt: "Мобильное",
        text: "Текст",
        link_url: "/catalog",
        link_label: "Вперед",
        starts_at: "2026-11-01T00:00:00.000Z",
        ends_at: "2026-11-30T00:00:00.000Z",
      },
    })
    expect(created.status).toBe(201)
    const bannerId = track("banners", created.body!.banner.id)

    const cleared = await adminFetch<{ banner: Row }>(`/admin/content/banners/${bannerId}`, {
      method: "POST",
      body: {
        title: null,
        text: null,
        link_url: null,
        link_label: null,
        mobile_image_file_id: null,
        mobile_image_alt: null,
        starts_at: null,
        ends_at: null,
      },
    })
    expect(cleared.status).toBe(200)
    expect(cleared.body!.banner.title).toBeNull()
    expect(cleared.body!.banner.text).toBeNull()
    expect(cleared.body!.banner.link_url).toBeNull()
    expect(cleared.body!.banner.link_label).toBeNull()
    expect(cleared.body!.banner.mobile_image_file_id).toBeNull()
    expect(cleared.body!.banner.mobile_image_alt).toBeNull()
    expect(cleared.body!.banner.starts_at).toBeNull()
    expect(cleared.body!.banner.ends_at).toBeNull()
    // основное изображение обязательно и не очищается
    expect(cleared.body!.banner.image_file_id).toBe(uploadedFileId)

    // основное изображение нельзя обнулить (схема update требует пару/строку)
    const clearedImage = await adminFetch(`/admin/content/banners/${bannerId}`, {
      method: "POST",
      body: { image_file_id: null },
    })
    expect(clearedImage.status).toBe(400)
  })
})

// ── favicon настроек сайта: пара хранится и очищается ────────────────────────

describe("Admin UI контракт 7.7: favicon с alt (дефект 7.5 исправлен)", () => {
  it("favicon_file_id + favicon_alt сохраняются и возвращаются; очистка — null-парой", async () => {
    const saved = await adminFetch<{ site_settings: Row }>("/admin/content/site-settings", {
      method: "POST",
      body: { favicon_file_id: uploadedFileId, favicon_alt: "Favicon 7.7" },
    })
    expect(saved.status).toBe(200)
    expect(saved.body!.site_settings.favicon_file_id).toBe(uploadedFileId)
    expect(saved.body!.site_settings.favicon_alt).toBe("Favicon 7.7")

    const read = await adminFetch<{ site_settings: Row | null }>("/admin/content/site-settings")
    expect(read.status).toBe(200)
    expect(read.body!.site_settings?.favicon_alt).toBe("Favicon 7.7")

    const cleared = await adminFetch<{ site_settings: Row }>("/admin/content/site-settings", {
      method: "POST",
      body: { favicon_file_id: null, favicon_alt: null },
    })
    expect(cleared.status).toBe(200)
    expect(cleared.body!.site_settings.favicon_file_id).toBeNull()
    expect(cleared.body!.site_settings.favicon_alt).toBeNull()
  })
})

// ── Редакционная дата публикации (поле формы «Дата публикации») ─────────────

describe("Admin UI контракт 7.7: редакционная дата published_at", () => {
  it("дата черновика сохраняется публикацией и не меняется у опубликованного", async () => {
    const created = await adminFetch<{ content_page: Row }>("/admin/content/pages", {
      method: "POST",
      body: { slug: `${run}-page`, title: "Страница 7.7", body: "Текст" },
    })
    expect(created.status).toBe(201)
    const pageId = track("pages", created.body!.content_page.id)

    const preset = "2026-11-15T10:00:00.000Z"
    const updated = await adminFetch<{ content_page: Row }>(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { published_at: preset },
    })
    expect(updated.status).toBe(200)

    const published = await adminFetch<{ content_page: Row }>(
      `/admin/content/pages/${pageId}/publish`,
      { method: "POST", body: {} }
    )
    expect(published.status).toBe(200)
    expect(published.body!.content_page.published_at).toBe(preset)

    // у опубликованного материала форма дату не меняет — сервер тоже
    const afterPublish = await adminFetch<{ content_page: Row }>(`/admin/content/pages/${pageId}`, {
      method: "POST",
      body: { title: "Страница 7.7 (правка)" },
    })
    expect(afterPublish.status).toBe(200)
    expect(afterPublish.body!.content_page.published_at).toBe(preset)
  })
})
