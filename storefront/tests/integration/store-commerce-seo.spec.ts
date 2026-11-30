import { beforeAll, afterAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты публичного SEO API коммерческих сущностей — этап 8.4:
 * read-only allowlist-маршруты
 *   GET /store/products/:handle/seo
 *   GET /store/product-categories/:handle/seo
 *   GET /store/collections/:handle/seo
 * поверх `metadata.seo` (контракт 8.2, решение №49).
 *
 * Проверяется контракт СОБСТВЕННЫХ маршрутов (Test Our Code, Not
 * Dependencies): проекция allowlist, видимость по штатным правилам
 * (publication/sales channel/активность категории), идентичный 404 для
 * недоступных и несуществующих, publishable key, отражение штатных
 * Admin-обновлений, очистка SEO без потери чужих ключей metadata.
 * Внутренности Medusa не тестируются; деградация проекции при битой
 * OG-ссылке (файл, удаленный мимо API) — unit-тесты
 * store-commerce-seo-projection.spec.ts.
 *
 * Запускается через `make test` внутри Docker на живой Medusa (см.
 * docs/testing.md). Изолированность: товар/категория/коллекция/канал/файл
 * уникальны на прогон (`seo84-<timestamp>-*`) и удаляются набором с
 * КОНТРОЛЕМ HTTP-статусов (урок 8.1); seed-данные не затрагиваются;
 * сверка поиска после очистки — 0 расхождений.
 */

const baseUrl =
  process.env.NUXT_MEDUSA_URL ??
  process.env.MEDUSA_PUBLIC_URL ??
  "http://localhost:9000"

// Publishable key приходит в тестовый контейнер через переменную compose
// (NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY — как в остальных store-спеках);
// явный MEDUSA_PUBLISHABLE_KEY — для ручных прогонов.
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ??
  process.env.MEDUSA_PUBLISHABLE_KEY
const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

interface ApiResult<T> {
  status: number
  body: T | null
}

async function rawFetch<T>(
  path: string,
  init?: {
    method?: string
    body?: unknown
    headers?: Record<string, string>
  }
): Promise<ApiResult<T>> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const body = (await res.json().catch(() => null)) as T | null
  return { status: res.status, body }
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

function storeFetch<T>(path: string, key: string | null = publishableKey ?? null): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {}
  if (key) {
    headers["x-publishable-api-key"] = key
  }
  return rawFetch<T>(path, { headers })
}

// ── Ответы API ───────────────────────────────────────────────────────────────

interface ErrorResponse {
  type?: string
  message?: string
}

interface CommerceSeoDto {
  metaTitle?: string
  metaDescription?: string
  h1?: string
  canonicalUrl?: string
  robotsIndex?: boolean
  robotsFollow?: boolean
  ogImage?: { url: string; alt: string }
  seoText?: string
  seoTextPosition?: "before" | "after"
}

type SeoResponse = { seo: CommerceSeoDto | null }

interface ProductResponse {
  product: {
    id: string
    handle: string
    status: string
    metadata: Record<string, unknown> | null
    sales_channels?: Array<{ id: string }>
  }
}

interface CategoryResponse {
  product_category: {
    id: string
    handle: string
    is_active: boolean
    is_internal: boolean
    metadata: Record<string, unknown> | null
  }
}

interface CollectionResponse {
  collection: {
    id: string
    handle: string
    metadata: Record<string, unknown> | null
  }
}

interface ApiKeysResponse {
  api_keys: Array<{
    token: string
    sales_channels?: Array<{ id: string; name: string }>
  }>
}

interface ReconcileResponse {
  status: "completed" | "skipped"
  summary?: {
    missing: number
    stale: number
    extra: number
    orphanProducts: number
    orphanDocs: number
    errors: number
  }
}

// ── Фикстуры прогона ────────────────────────────────────────────────────────

const run = `seo84-${Date.now()}-`

const fullSeo = {
  metaTitle: "Мета-заголовок товара 8.4",
  metaDescription: "Мета-описание товара 8.4",
  h1: "Пользовательский H1",
  canonicalUrl: "https://example.com/canonical",
  robotsIndex: false,
  robotsFollow: true,
  seoText: "## О товаре\n\nSEO-текст со [ссылкой](https://example.com).",
  seoTextPosition: "before" as const,
}

let storefrontChannelId = ""
let alternateChannelId = ""
let productAId = "" // полный SEO, канал витрины
let productBId = "" // другой sales channel
let productCId = "" // без SEO (soft-delete проверка)
let productDId = "" // draft → publish → delete (идентичность 404)
let categoryId = ""
let collectionId = ""
let uploadedFileId = ""
let uploadedFileUrl = ""

async function uploadPng(): Promise<{ id: string; url: string }> {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  )
  const form = new FormData()
  form.append("files", new Blob([png], { type: "image/png" }), `${run}og.png`)
  const res = await fetch(`${baseUrl}/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form,
  })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { files: Array<{ id: string; url: string }> }
  expect(body.files[0]?.id).toBeTruthy()
  return body.files[0]
}

/** Создание товара прогона (draft/published, набор каналов, metadata). */
async function createProduct(options: {
  suffix: string
  status: "draft" | "published"
  channelIds: string[]
  metadata?: Record<string, unknown>
}): Promise<string> {
  const res = await adminFetch<ProductResponse>("/admin/products", {
    method: "POST",
    body: {
      title: `SEO 8.4 — товар ${options.suffix}`,
      handle: `${run}${options.suffix}`,
      status: options.status,
      options: [{ title: "Size", values: ["OS"] }],
      sales_channels: options.channelIds.map((id) => ({ id })),
      ...(options.metadata ? { metadata: options.metadata } : {}),
    },
  })
  expect(res.status).toBe(200)
  const id = res.body?.product.id ?? ""
  expect(id).toBeTruthy()
  return id
}

/** Удаление с контролем статуса (урок живых проб 8.1 — «проглоченные» 4xx). */
async function deleteChecked(path: string): Promise<void> {
  const res = await adminFetch<ErrorResponse>(path, { method: "DELETE" })
  expect(res.status, `DELETE ${path} должен завершиться 200`).toBe(200)
}

beforeAll(async () => {
  expect(publishableKey).toBeTruthy()
  expect(adminEmail).toBeTruthy()
  expect(adminPassword).toBeTruthy()

  const login = await rawFetch<{ token: string }>("/auth/user/emailpass", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword },
  })
  expect(login.status).toBe(200)
  adminToken = login.body?.token ?? ""
  expect(adminToken).toBeTruthy()

  // Канал витрины — из publishable key тестового окружения (ключ однозначно
  // идентифицирует каналы витрины — seed 4.2; имя канала не хардкодится).
  const keys = await adminFetch<ApiKeysResponse>("/admin/api-keys?type=publishable")
  expect(keys.status).toBe(200)
  const key = keys.body?.api_keys.find((k) => k.token === publishableKey)
  expect(key, "publishable key тестового окружения должен существовать").toBeTruthy()
  storefrontChannelId = key?.sales_channels?.[0]?.id ?? ""
  expect(storefrontChannelId).toBeTruthy()

  const file = await uploadPng()
  uploadedFileId = file.id
  uploadedFileUrl = file.url

  // A: полный SEO + посторонний ключ metadata.
  productAId = await createProduct({
    suffix: "full",
    status: "published",
    channelIds: [storefrontChannelId],
    metadata: {
      internalNote: "служебная пометка — не для витрины",
      seo: { ...fullSeo, ogFileId: uploadedFileId, ogFileAlt: "OG-описание" },
    },
  })

  // B: другой sales channel (видимость по каналу ключа).
  const alternateChannel = await adminFetch<{
    sales_channel: { id: string }
  }>("/admin/sales-channels", {
    method: "POST",
    body: { name: `SEO 8.4 — канал прогона ${run}` },
  })
  expect(alternateChannel.status).toBe(200)
  alternateChannelId = alternateChannel.body?.sales_channel.id ?? ""
  expect(alternateChannelId).toBeTruthy()
  productBId = await createProduct({
    suffix: "alternate",
    status: "published",
    channelIds: [alternateChannelId],
    metadata: { seo: { metaTitle: "SEO другого канала" } },
  })

  // C: без SEO (проверка seo:null и soft-delete).
  productCId = await createProduct({
    suffix: "noseo",
    status: "published",
    channelIds: [storefrontChannelId],
    metadata: { internalNote: "только сторонний ключ" },
  })

  // D: draft с SEO → публикация → удаление (идентичность 404).
  productDId = await createProduct({
    suffix: "draft",
    status: "draft",
    channelIds: [storefrontChannelId],
    metadata: { seo: { metaTitle: "SEO черновика" } },
  })

  // Категория: неактивная с частичным SEO (активация — в тестах).
  const category = await adminFetch<CategoryResponse>("/admin/product-categories", {
    method: "POST",
    body: {
      name: `SEO 8.4 — категория ${run}`,
      handle: `${run}category`,
      is_active: false,
      is_internal: false,
      metadata: { seo: { metaTitle: "Категория: мета-заголовок" } },
    },
  })
  expect(category.status).toBe(200)
  categoryId = category.body?.product_category.id ?? ""
  expect(categoryId).toBeTruthy()

  // Коллекция: видна без скопинга (аудит 8.1 №22).
  const collection = await adminFetch<CollectionResponse>("/admin/collections", {
    method: "POST",
    body: {
      title: `SEO 8.4 — коллекция ${run}`,
      handle: `${run}collection`,
      metadata: {
        seo: {
          robotsIndex: false,
          robotsFollow: true,
          seoText: "Текст коллекции без явной позиции",
        },
      },
    },
  })
  expect(collection.status).toBe(200)
  collectionId = collection.body?.collection.id ?? ""
  expect(collectionId).toBeTruthy()
})

/** Сверка поиска: суммы расхождений (0 = БД и индекс согласованы). */
async function reconcileDiffSum(): Promise<number> {
  const res = await adminFetch<ReconcileResponse>("/admin/search/reconcile", {
    method: "POST",
  })
  expect(res.status).toBe(200)
  if (res.body?.status !== "completed" || !res.body.summary) {
    return Number.POSITIVE_INFINITY
  }
  const s = res.body.summary
  return s.missing + s.stale + s.extra + s.orphanProducts + s.orphanDocs + s.errors
}

afterAll(async () => {
  const deleted: string[] = []
  for (const [label, id] of [
    ["productA", productAId],
    ["productB", productBId],
    ["productC", productCId],
    ["productD", productDId],
  ] as const) {
    if (id && !deleted.includes(id)) {
      const res = await adminFetch(`/admin/products/${id}`, { method: "DELETE" })
      expect(res.status, `удаление ${label} (${id})`).toBe(200)
      deleted.push(id)
    }
  }
  if (categoryId) await deleteChecked(`/admin/product-categories/${categoryId}`)
  if (collectionId) await deleteChecked(`/admin/collections/${collectionId}`)
  if (alternateChannelId) {
    await deleteChecked(`/admin/sales-channels/${alternateChannelId}`)
  }
  if (uploadedFileId) {
    await deleteChecked(`/admin/uploads/${uploadedFileId}`)
  }

  // Сверка поиска после очистки: временные товары исчезли из БД и индекса
  // (событийный конвейер; reconcile ремонтирует возможный лаг удаления —
  // ограниченный polling до чистой сводки, как в search-sync-events).
  let diffs = await reconcileDiffSum()
  for (let attempt = 0; diffs > 0 && attempt < 5; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    diffs = await reconcileDiffSum()
  }
  expect(diffs, "сверка поиска после очистки прогона").toBe(0)
})

// ── Проекция allowlist ───────────────────────────────────────────────────────

describe("GET /store/products/:handle/seo: проекция и allowlist (8.4)", () => {
  it("полный SEO-блок: только поля контракта, ogImage резолвнут, file_id не утекает", async () => {
    const res = await storeFetch<SeoResponse>(`/store/products/${run}full/seo`)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      seo: {
        metaTitle: "Мета-заголовок товара 8.4",
        metaDescription: "Мета-описание товара 8.4",
        h1: "Пользовательский H1",
        canonicalUrl: "https://example.com/canonical",
        robotsIndex: false,
        robotsFollow: true,
        ogImage: { url: uploadedFileUrl, alt: "OG-описание" },
        seoText: "## О товаре\n\nSEO-текст со [ссылкой](https://example.com).",
        seoTextPosition: "before",
      },
    })
    const serialized = JSON.stringify(res.body)
    expect(serialized).not.toContain("ogFileId")
    expect(serialized).not.toContain("internalNote")
    expect(serialized).not.toContain("служебная пометка")
  })

  it("ответ содержит только ключ seo (никакого metadata целиком)", async () => {
    const res = await storeFetch<Record<string, unknown>>(
      `/store/products/${run}full/seo`
    )
    expect(res.status).toBe(200)
    expect(Object.keys(res.body ?? {})).toEqual(["seo"])
  })

  it("отсутствие seo при посторонних ключах metadata → seo:null", async () => {
    const res = await storeFetch<SeoResponse>(`/store/products/${run}noseo/seo`)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ seo: null })
  })

  it("несуществующий handle → 404 not_found", async () => {
    const res = await storeFetch<ErrorResponse>(
      `/store/products/${run}never-created/seo`
    )
    expect(res.status).toBe(404)
    expect(res.body?.type).toBe("not_found")
  })
})

describe("SEO-текст и позиция (8.4)", () => {
  it("seoTextPosition отсутствует в хранилище → материализуется как after", async () => {
    const res = await storeFetch<SeoResponse>(`/store/collections/${run}collection/seo`)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      seo: {
        robotsIndex: false,
        robotsFollow: true,
        seoText: "Текст коллекции без явной позиции",
        seoTextPosition: "after",
      },
    })
  })
})

describe("robots: три состояния (8.4)", () => {
  it("явные true/false передаются как есть; отсутствие флагов — отсутствие в ответе", async () => {
    // Товар A: оба флага заданы явно (false/true).
    const full = await storeFetch<SeoResponse>(`/store/products/${run}full/seo`)
    expect(full.body?.seo?.robotsIndex).toBe(false)
    expect(full.body?.seo?.robotsFollow).toBe(true)

    // Товар C: SEO нет — флаги «наследуются» (строгое отсутствие ≠ false).
    const without = await storeFetch<SeoResponse>(`/store/products/${run}noseo/seo`)
    expect(without.body?.seo).toBeNull()
  })
})

// ── Видимость: штатные правила Store API ─────────────────────────────────────

describe("Видимость товаров: publication и sales channel (8.4)", () => {
  it("draft → 404; публикация открывает SEO; soft-deleted — одинаковый 404 байт-в-байт", async () => {
    // Недоступная (draft) сущность.
    const draft404 = await storeFetch<ErrorResponse>(`/store/products/${run}draft/seo`)
    expect(draft404.status).toBe(404)
    expect(draft404.body?.type).toBe("not_found")

    // Штатная публикация через Admin API — SEO доступен сразу (без
    // переиндексации: маршрут читает сущность, а не поисковый индекс).
    const publish = await adminFetch<ProductResponse>(`/admin/products/${productDId}`, {
      method: "POST",
      body: { status: "published" },
    })
    expect(publish.status).toBe(200)

    const published = await storeFetch<SeoResponse>(`/store/products/${run}draft/seo`)
    expect(published.status).toBe(200)
    expect(published.body?.seo).toEqual({ metaTitle: "SEO черновика" })

    // Отсутствующая (soft-deleted) сущность — тот же handle, тот же 404.
    await deleteChecked(`/admin/products/${productDId}`)
    productDId = ""
    const deleted404 = await storeFetch<ErrorResponse>(`/store/products/${run}draft/seo`)
    expect(deleted404.status).toBe(404)
    expect(JSON.stringify(deleted404.body)).toBe(JSON.stringify(draft404.body))
  })

  it("товар другого sales channel невидим для ключа витрины; привязка к каналу открывает", async () => {
    // B сейчас только в альтернативном канале → недоступен.
    const inaccessible = await storeFetch<ErrorResponse>(
      `/store/products/${run}alternate/seo`
    )
    expect(inaccessible.status).toBe(404)

    // Привязка к каналу ключа штатным полем sales_channels (маршрута
    // /sales-channels у товара в 2.23 нет — аудит 8.1 §1.4).
    const attach = await adminFetch<ProductResponse>(`/admin/products/${productBId}`, {
      method: "POST",
      body: { sales_channels: [{ id: storefrontChannelId }] },
    })
    expect(attach.status).toBe(200)

    const visible = await storeFetch<SeoResponse>(`/store/products/${run}alternate/seo`)
    expect(visible.status).toBe(200)
    expect(visible.body?.seo).toEqual({ metaTitle: "SEO другого канала" })
  })

  it("soft-deleted товар — 404 (товар без SEO)", async () => {
    const before = await storeFetch<SeoResponse>(`/store/products/${run}noseo/seo`)
    expect(before.status).toBe(200)
    await deleteChecked(`/admin/products/${productCId}`)
    const after = await storeFetch<ErrorResponse>(`/store/products/${run}noseo/seo`)
    expect(after.status).toBe(404)
    productCId = "" // удален (afterAll не должен повторять)
  })
})

describe("Видимость категорий: is_active и is_internal (8.4)", () => {
  it("неактивная категория — 404; активация открывает SEO", async () => {
    const inactive = await storeFetch<ErrorResponse>(
      `/store/product-categories/${run}category/seo`
    )
    expect(inactive.status).toBe(404)
    expect(inactive.body?.type).toBe("not_found")

    const activate = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { is_active: true } }
    )
    expect(activate.status).toBe(200)

    const active = await storeFetch<SeoResponse>(
      `/store/product-categories/${run}category/seo`
    )
    expect(active.status).toBe(200)
    expect(active.body).toEqual({ seo: { metaTitle: "Категория: мета-заголовок" } })
  })

  it("внутренняя категория — 404 (штатный фильтр is_internal)", async () => {
    const internal = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { is_internal: true } }
    )
    expect(internal.status).toBe(200)

    const hidden = await storeFetch<ErrorResponse>(
      `/store/product-categories/${run}category/seo`
    )
    expect(hidden.status).toBe(404)

    const visible = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { is_internal: false } }
    )
    expect(visible.status).toBe(200)
    const restored = await storeFetch<SeoResponse>(
      `/store/product-categories/${run}category/seo`
    )
    expect(restored.status).toBe(200)
  })

  it("несуществующая категория — 404 того же формата", async () => {
    const res = await storeFetch<ErrorResponse>(
      `/store/product-categories/${run}never-created/seo`
    )
    expect(res.status).toBe(404)
    expect(res.body?.type).toBe("not_found")
  })
})

describe("Коллекции: без скопинга каналом (8.4)", () => {
  it("видна сразу после создания (штатное поведение Store API)", async () => {
    const res = await storeFetch<SeoResponse>(`/store/collections/${run}collection/seo`)
    expect(res.status).toBe(200)
  })

  it("несуществующая и soft-deleted коллекция — 404", async () => {
    const missing = await storeFetch<ErrorResponse>(
      `/store/collections/${run}never-created/seo`
    )
    expect(missing.status).toBe(404)

    await deleteChecked(`/admin/collections/${collectionId}`)
    const deleted = await storeFetch<ErrorResponse>(
      `/store/collections/${run}collection/seo`
    )
    expect(deleted.status).toBe(404)
    collectionId = "" // удалена (afterAll не должен повторять)
  })
})

// ── Publishable API key ─────────────────────────────────────────────────────

describe("Publishable API key (глобальный middleware фреймворка) (8.4)", () => {
  it("без ключа — 400 not_allowed", async () => {
    const res = await storeFetch<ErrorResponse>(
      `/store/products/${run}full/seo`,
      null
    )
    expect(res.status).toBe(400)
    expect(res.body?.type).toBe("not_allowed")
  })

  it("невалидный ключ — 400 not_allowed", async () => {
    const res = await storeFetch<ErrorResponse>(
      `/store/products/${run}full/seo`,
      "pk_invalid_key_84"
    )
    expect(res.status).toBe(400)
    expect(res.body?.type).toBe("not_allowed")
  })
})

// ── Штатные Admin-обновления и очистка ───────────────────────────────────────

describe("Отражение штатных Admin-обновлений (8.4)", () => {
  it("обновление metadata.seo через Admin API сразу видно в Store API", async () => {
    const update = await adminFetch<ProductResponse>(`/admin/products/${productAId}`, {
      method: "POST",
      body: {
        metadata: {
          internalNote: "служебная пометка — не для витрины",
          seo: { metaTitle: "Заголовок после обновления" },
        },
      },
    })
    expect(update.status).toBe(200)

    const res = await storeFetch<SeoResponse>(`/store/products/${run}full/seo`)
    expect(res.status).toBe(200)
    expect(res.body?.seo).toEqual({ metaTitle: "Заголовок после обновления" })
  })

  it("очистка seo:\"\" → seo:null; чужие ключи metadata сохраняются", async () => {
    const clear = await adminFetch<ProductResponse>(`/admin/products/${productAId}`, {
      method: "POST",
      body: { metadata: { seo: "" } },
    })
    expect(clear.status).toBe(200)

    const res = await storeFetch<SeoResponse>(`/store/products/${run}full/seo`)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ seo: null })

    // Сторонний ключ не пострадал (merge-семантика ядра).
    const admin = await adminFetch<ProductResponse>(`/admin/products/${productAId}`)
    expect(admin.status).toBe(200)
    expect(admin.body?.product.metadata?.internalNote).toBe(
      "служебная пометка — не для витрины"
    )
  })

  it("SEO-запись не-объектом по-прежнему отвергается на записи (контракт 8.2)", async () => {
    const bad = await adminFetch<ErrorResponse>(`/admin/products/${productAId}`, {
      method: "POST",
      body: { metadata: { seo: "строка" } },
    })
    expect(bad.status).toBe(400)
    expect(bad.body?.message).toContain("metadata.seo")
  })
})

// ── Guard файлов: ссылочная целостность OG (8.2 в контексте 8.4) ────────────

describe("Удаленный файл: ссылочная целостность и деградация (8.4)", () => {
  it("guard не дает удалить файл-OG, пока на него ссылается seo", async () => {
    // Восстанавливаем ссылку на файл в seo товара A.
    const restore = await adminFetch<ProductResponse>(`/admin/products/${productAId}`, {
      method: "POST",
      body: { metadata: { seo: { ogFileId: uploadedFileId, ogFileAlt: "OG" } } },
    })
    expect(restore.status).toBe(200)

    const blocked = await adminFetch<ErrorResponse>(`/admin/uploads/${uploadedFileId}`, {
      method: "DELETE",
    })
    expect(blocked.status).toBe(409)
  })

  it("после очистки seo файл удаляется; повторная ссылка на удаленный файл невозможна (400)", async () => {
    const clear = await adminFetch<ProductResponse>(`/admin/products/${productAId}`, {
      method: "POST",
      body: { metadata: { seo: "" } },
    })
    expect(clear.status).toBe(200)

    await deleteChecked(`/admin/uploads/${uploadedFileId}`)
    uploadedFileId = "" // удален (afterAll не должен повторять)

    const resurrect = await adminFetch<ErrorResponse>(
      `/admin/products/${productAId}`,
      {
        method: "POST",
        body: { metadata: { seo: { ogFileId: "file-84-deleted", ogFileAlt: "x" } } },
      }
    )
    expect(resurrect.status).toBe(400)
    // Чтение при битой ссылке не падает: проекция вырезает ogImage —
    // покрытие unit-тестами store-commerce-seo-projection.spec.ts.
  })
})
