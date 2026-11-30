/**
 * Интеграционные проверки кеша и инвалидации публичного контента (этап 7.8)
 * на живой Medusa: событийная инвалидация (создание/правка/удаление навигации
 * и настроек), расписание баннеров через кеш (появление/исчезновение без
 * события изменения модели, TTL по границе) и мгновенная видимость
 * публикации/снятия страниц (маршруты по slug не кешируются).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const baseUrl = process.env.NUXT_MEDUSA_URL ?? "http://localhost:9000"
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? process.env.MEDUSA_PUBLISHABLE_KEY
const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

const run = `s78c${Date.now().toString(36)}`

async function rawFetch<T>(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as T | null }
}
function storeFetch<T>(path: string, init?: { method?: string; body?: unknown }) {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { "x-publishable-api-key": publishableKey! },
  })
}

let adminToken = ""
function adminFetch<T>(path: string, init?: { method?: string; body?: unknown }) {
  return rawFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

/** Ограниченный полинг: инвалидация — асинхронная доставка события (Event Bus). */
async function waitFor(expectValue: () => Promise<boolean>, deadlineMs: number): Promise<boolean> {
  const startedAt = Date.now()
  while (!(await expectValue())) {
    if (Date.now() - startedAt > deadlineMs) return false
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return true
}

interface NavTree {
  location: string
  items: Array<{ label: string; children?: Array<{ label: string }> }>
}

const createdNavIds: string[] = []
const createdPageIds: string[] = []
const createdBannerIds: string[] = []
const createdFileIds: string[] = []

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
  for (const id of createdNavIds) await adminFetch(`/admin/content/navigation/${id}`, { method: "DELETE" })
  for (const id of createdPageIds) await adminFetch(`/admin/content/pages/${id}`, { method: "DELETE" })
  for (const id of createdBannerIds) await adminFetch(`/admin/content/banners/${id}`, { method: "DELETE" })
  for (const id of createdFileIds) await adminFetch(`/admin/uploads/${id}`, { method: "DELETE" })
})

describe("Инвалидация кеша по событиям content.*", () => {
  it("создание пункта меню появляется в кешированном маршруте после инвалидации", async () => {
    // Прогрев кеша навигации: ответ попадает в Cache Module.
    const before = await storeFetch<NavTree>("/store/content/navigation/header")
    expect(before.status).toBe(200)
    expect(before.body?.items.some((item) => item.label.includes(run))).toBe(false)

    const created = await adminFetch<{ navigation_item: { id: string } }>(
      "/admin/content/navigation",
      { method: "POST", body: { location: "header", label: `Меню ${run}`, url: "/about", sort_order: 990 } }
    )
    const id = created.body?.navigation_item.id ?? ""
    createdNavIds.push(id)
    expect(id).toBeTruthy()

    // Событие content.navigation-item.created → подписчик → инвалидация.
    const appeared = await waitFor(async () => {
      const res = await storeFetch<NavTree>("/store/content/navigation/header")
      return (res.body?.items ?? []).some((item) => item.label.includes(run))
    }, 10_000)
    expect(appeared).toBe(true)
  })

  it("удаление пункта исчезает из кеша после инвалидации", async () => {
    const id = createdNavIds[0]
    await adminFetch(`/admin/content/navigation/${id}`, { method: "DELETE" })
    createdNavIds.length = 0

    const disappeared = await waitFor(async () => {
      const res = await storeFetch<NavTree>("/store/content/navigation/header")
      return !(res.body?.items ?? []).some((item) => item.label.includes(run))
    }, 10_000)
    expect(disappeared).toBe(true)
  })

  it("правка настроек сайта отражается в кешированном маршруте", async () => {
    const current = await adminFetch<{ site_settings: { hours?: string } | null }>(
      "/admin/content/site-settings"
    )
    const originalHours = current.body?.site_settings?.hours
    const marker = `График ${run}`
    // singleton-upsert: контракт 7.7 — null-очистка, отсутствие = «не менять».
    const updated = await adminFetch("/admin/content/site-settings", {
      method: "POST",
      body: { hours: marker },
    })
    expect(updated.status).toBe(200)

    const reflected = await waitFor(async () => {
      const res = await storeFetch<{ hours?: string }>("/store/content/site-settings")
      return res.body?.hours === marker
    }, 10_000)
    expect(reflected).toBe(true)

    await adminFetch("/admin/content/site-settings", {
      method: "POST",
      body: { hours: originalHours },
    })
    const restored = await waitFor(async () => {
      const res = await storeFetch<{ hours?: string }>("/store/content/site-settings")
      return res.body?.hours === originalHours
    }, 10_000)
    expect(restored).toBe(true)
  })
})

describe("Расписание баннеров через кеш (§12)", () => {
  it("баннер появляется и исчезает по расписанию без события изменения модели", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    )
    const form = new FormData()
    form.append("files", new Blob([png], { type: "image/png" }), "spec78c.png")
    const upload = await fetch(`${baseUrl}/admin/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    })
    const uploaded = (await upload.json()) as { files: Array<{ id: string }> }
    createdFileIds.push(uploaded.files[0].id)

    const startsAt = new Date(Date.now() + 3_000).toISOString()
    const endsAt = new Date(Date.now() + 9_000).toISOString()
    const created = await adminFetch<{ banner: { id: string } }>("/admin/content/banners", {
      method: "POST",
      body: {
        slug: `${run}sched`,
        image_file_id: uploaded.files[0].id,
        image_alt: "Баннер расписания 7.8",
        placement: "home-top",
        starts_at: startsAt,
        ends_at: endsAt,
        sort_order: 990,
      },
    })
    const bannerId = created.body?.banner.id ?? ""
    createdBannerIds.push(bannerId)
    expect(bannerId).toBeTruthy()

    const present = (async () =>
      (await storeFetch<Array<{ slug: string }>>("/store/content/banners?placement=home-top"))
        .body?.some((b) => b.slug === `${run}sched`) ?? false)

    // Инвалидация от создания + TTL кеша, ограниченный границей расписания:
    // запись кеша истекает к starts_at, следующий запрос видит баннер.
    expect(await present()).toBe(false)
    const appeared = await waitFor(present, 15_000)
    expect(appeared).toBe(true)

    // Запись, сделанная после появления, истекает к ends_at — баннер
    // исчезает без какого-либо события изменения модели.
    const disappeared = await waitFor(async () => !(await present()), 20_000)
    expect(disappeared).toBe(true)
  }, 45_000)
})

describe("Публикация и кеш (§11)", () => {
  it("публикация видна сразу; снятие с публикации — без устаревшего кеша", async () => {
    const slug = `${run}pub`
    const created = await adminFetch<{ content_page: { id: string } }>("/admin/content/pages", {
      method: "POST",
      body: { slug, title: "Страница кеша 7.8", body: "Текст" },
    })
    const pageId = created.body?.content_page.id ?? ""
    createdPageIds.push(pageId)
    expect(pageId).toBeTruthy()

    // Черновик → 404; маршруты по slug не кешируются — негативного кеша нет.
    const draft = await storeFetch(`/store/content/pages/${slug}`)
    expect(draft.status).toBe(404)

    await adminFetch(`/admin/content/pages/${pageId}/publish`, { method: "POST" })
    const published = await storeFetch(`/store/content/pages/${slug}`)
    expect(published.status).toBe(200)

    await adminFetch(`/admin/content/pages/${pageId}/unpublish`, { method: "POST" })
    const unpublished = await storeFetch(`/store/content/pages/${slug}`)
    expect(unpublished.status).toBe(404)
    expect(JSON.stringify(unpublished.body)).toBe(JSON.stringify(draft.body))
  })
})
