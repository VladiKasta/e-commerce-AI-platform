import { beforeAll, afterAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты серверного SEO-контракта коммерческих сущностей —
 * этап 8.2 (решение №49): middleware валидации `metadata.seo` на ШТАТНЫХ
 * Admin-маршрутах Medusa 2.23 (POST /admin/products[/:id|/batch],
 * /admin/product-categories[/:id], /admin/collections[/:id]) и расширение
 * guard удаления файлов на SEO-ссылки товаров/категорий/коллекций.
 *
 * Запускается через `make test` внутри Docker на живой Medusa (см.
 * docs/testing.md). Изолированность: тестовые товар/категория/коллекция
 * и загруженный файл уникальны на прогон и удаляются набором;
 * seed-данные не затрагиваются. Проверяется контракт маршрутов проекта
 * (поведение middleware на штатных маршрутах), а не внутренности Medusa.
 */

const baseUrl =
  process.env.NUXT_MEDUSA_URL ??
  process.env.MEDUSA_PUBLIC_URL ??
  "http://localhost:9000"

const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

interface ApiResult<T> {
  status: number
  body: T | null
}

async function rawFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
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

async function deleteQuiet(path: string): Promise<void> {
  await adminFetch(path, { method: "DELETE" })
}

// ── Ответы Admin API ─────────────────────────────────────────────────────────

interface ProductResponse {
  product: { id: string; handle: string; metadata: Record<string, unknown> | null }
}
interface CategoryResponse {
  product_category: { id: string; handle: string; metadata: Record<string, unknown> | null }
}
interface CollectionResponse {
  collection: { id: string; handle: string; metadata: Record<string, unknown> | null }
}
interface BatchResponse {
  updated: Array<{ id: string; metadata: Record<string, unknown> | null }>
}
interface ErrorResponse {
  type?: string
  message?: string
}

// ── Фикстуры прогона ────────────────────────────────────────────────────────

const run = `seo82-${Date.now()}-`
const validSeo = {
  metaTitle: "Мета-заголовок товара",
  metaDescription: "Мета-описание для поисковой выдачи",
  robotsIndex: false,
  robotsFollow: true,
  canonicalUrl: "https://example.com/canonical",
  seoText: "## О коллекции\n\nТекст с [ссылкой](https://example.com).",
  seoTextPosition: "before",
}

let productId = ""
let categoryId = ""
let collectionId = ""
let uploadedFileId = ""
let uploadedFileUrl = ""

async function uploadPng(): Promise<{ id: string; url: string }> {
  // 1×1 PNG (magic bytes проходят серверную защиту 7.6).
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  )
  const form = new FormData()
  form.append("files", new Blob([png], { type: "image/png" }), "seo82-og.png")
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

  const file = await uploadPng()
  uploadedFileId = file.id
  uploadedFileUrl = file.url

  const product = await adminFetch<ProductResponse>("/admin/products", {
    method: "POST",
    body: {
      title: "SEO 8.2 — товар прогона",
      handle: `${run}product`,
      status: "draft",
      options: [{ title: "Size", values: ["OS"] }],
      metadata: { legacyProbe: "keep-me", seo: validSeo },
    },
  })
  expect(product.status).toBe(200)
  productId = product.body?.product.id ?? ""
  expect(productId).toBeTruthy()

  const category = await adminFetch<CategoryResponse>("/admin/product-categories", {
    method: "POST",
    body: {
      name: "SEO 8.2 — категория прогона",
      handle: `${run}category`,
      metadata: { seo: { metaTitle: "Категория: мета-заголовок" } },
    },
  })
  expect(category.status).toBe(200)
  categoryId = category.body?.product_category.id ?? ""
  expect(categoryId).toBeTruthy()

  const collection = await adminFetch<CollectionResponse>("/admin/collections", {
    method: "POST",
    body: {
      title: "SEO 8.2 — коллекция прогона",
      handle: `${run}collection`,
      metadata: { seo: { metaTitle: "Коллекция: мета-заголовок" } },
    },
  })
  expect(collection.status).toBe(200)
  collectionId = collection.body?.collection.id ?? ""
  expect(collectionId).toBeTruthy()
})

afterAll(async () => {
  if (productId) await deleteQuiet(`/admin/products/${productId}`)
  if (categoryId) await deleteQuiet(`/admin/product-categories/${categoryId}`)
  if (collectionId) await deleteQuiet(`/admin/collections/${collectionId}`)
  if (uploadedFileId) await deleteQuiet(`/admin/uploads/${uploadedFileId}`)
})

// ── Хранение и merge-семантика ───────────────────────────────────────────────

describe("Admin API товаров: metadata.seo (этап 8.2)", () => {
  it("создание с валидным seo сохраняет SEO и чужие ключи metadata", async () => {
    const res = await adminFetch<ProductResponse>(`/admin/products/${productId}`)
    expect(res.status).toBe(200)
    const metadata = res.body?.product.metadata ?? {}
    expect(metadata.legacyProbe).toBe("keep-me")
    expect(metadata.seo).toEqual(validSeo)
  })

  it("обновление заменяет seo целиком, чужие ключи сохраняются (merge ядра)", async () => {
    const res = await adminFetch<ProductResponse>(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { legacyProbe: "keep-me", seo: { metaTitle: "Только заголовок" } } },
    })
    expect(res.status).toBe(200)
    expect(res.body?.product.metadata?.seo).toEqual({ metaTitle: "Только заголовок" })
    expect(res.body?.product.metadata?.legacyProbe).toBe("keep-me")
  })

  it("seo:\"\" удаляет ключ seo, чужие ключи остаются", async () => {
    const res = await adminFetch<ProductResponse>(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { seo: "" } },
    })
    expect(res.status).toBe(200)
    const metadata = res.body?.product.metadata ?? {}
    expect("seo" in metadata).toBe(false)
    expect(metadata.legacyProbe).toBe("keep-me")
  })

  it("seo:null допускается как явная очистка (штатный MetadataForm)", async () => {
    await adminFetch(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { seo: { metaTitle: "T" } } },
    })
    const res = await adminFetch<ProductResponse>(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { seo: null } },
    })
    expect(res.status).toBe(200)
    expect(res.body?.product.metadata?.seo).toBeNull()
  })

  it("обновление без metadata не затрагивает seo", async () => {
    await adminFetch(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { seo: { metaTitle: "Сохраненный заголовок" } } },
    })
    const res = await adminFetch<ProductResponse>(`/admin/products/${productId}`, {
      method: "POST",
      body: { subtitle: "Новый подзаголовок" },
    })
    expect(res.status).toBe(200)
    expect(res.body?.product.metadata?.seo).toEqual({ metaTitle: "Сохраненный заголовок" })
  })

  it("batch-обновление принимает валидный seo", async () => {
    const res = await adminFetch<BatchResponse>("/admin/products/batch", {
      method: "POST",
      body: {
        update: [
          { id: productId, metadata: { seo: { metaTitle: "Batch-заголовок" } } },
        ],
      },
    })
    expect(res.status).toBe(200)
    expect(res.body?.updated[0]?.metadata?.seo).toEqual({ metaTitle: "Batch-заголовок" })
  })
})

// ── Серверная валидация (отрицательная матрица) ──────────────────────────────

describe("Admin API товаров: серверная валидация metadata.seo (этап 8.2)", () => {
  const cases: Array<[string, unknown]> = [
    ["seo — строка вместо объекта", { seo: "not-an-object" }],
    ["неизвестное SEO-поле", { seo: { metaTitle: "T", keywords: "spam" } }],
    ["robotsIndex строкой", { seo: { robotsIndex: "false" } }],
    ["javascript: в canonicalUrl", { seo: { canonicalUrl: "javascript:alert(1)" } }],
    ["protocol-relative canonicalUrl", { seo: { canonicalUrl: "//evil.example" } }],
    ["сырой HTML в seoText", { seo: { seoText: "<div>разметка</div>" } }],
    ["javascript: в ссылке внутри seoText", { seo: { seoText: "[x](javascript:alert(1))" } }],
    ["пустой seoText", { seo: { seoText: "" } }],
    ["недопустимое seoTextPosition", { seo: { seoTextPosition: "middle" } }],
    [
      "seoText длиннее серверного лимита",
      { seo: { seoText: `x`.repeat(20_001) } },
    ],
    ["ogFileId без ogFileAlt", { seo: { ogFileId: "file_x" } }],
    ["ogFileAlt без ogFileId", { seo: { ogFileAlt: "Описание" } }],
  ]

  for (const [label, metadata] of cases) {
    it(`отвергает обновление: ${label}`, async () => {
      const res = await adminFetch<ErrorResponse>(`/admin/products/${productId}`, {
        method: "POST",
        body: { metadata },
      })
      expect(res.status).toBe(400)
      expect(res.body?.type).toBe("invalid_data")
      expect(res.body?.message).toContain("metadata.seo")
    })
  }

  it("отвергает создание товара с невалидным seo (маршрут create)", async () => {
    const res = await adminFetch<ErrorResponse>("/admin/products", {
      method: "POST",
      body: {
        title: "SEO 8.2 — невалидный товар",
        handle: `${run}invalid`,
        options: [{ title: "Size", values: ["OS"] }],
        metadata: { seo: "not-an-object" },
      },
    })
    expect(res.status).toBe(400)
    expect(res.body?.message).toContain("metadata.seo")
  })

  it("отвергает batch с невалидным seo (маршрут batch)", async () => {
    const res = await adminFetch<ErrorResponse>("/admin/products/batch", {
      method: "POST",
      body: {
        update: [{ id: productId, metadata: { seo: { badField: 1 } } }],
      },
    })
    expect(res.status).toBe(400)
    expect(res.body?.message).toContain("metadata.seo")
  })

  it("требует существующий ogFileId в File Module", async () => {
    const res = await adminFetch<ErrorResponse>(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { seo: { ogFileId: "file-82-ghost", ogFileAlt: "Призрак" } } },
    })
    expect(res.status).toBe(400)
    expect(res.body?.message).toContain("не найдены")
  })
})

// ── Категории и коллекции ────────────────────────────────────────────────────

describe("Admin API категорий и коллекций: metadata.seo (этап 8.2)", () => {
  it("категория: seo сохранен при создании, обновление валидируется", async () => {
    const read = await adminFetch<CategoryResponse>(`/admin/product-categories/${categoryId}`)
    expect(read.status).toBe(200)
    expect(read.body?.product_category.metadata?.seo).toEqual({
      metaTitle: "Категория: мета-заголовок",
    })

    const bad = await adminFetch<ErrorResponse>(`/admin/product-categories/${categoryId}`, {
      method: "POST",
      body: { metadata: { seo: { robotsFollow: "yes" } } },
    })
    expect(bad.status).toBe(400)
    expect(bad.body?.message).toContain("metadata.seo")

    const good = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { metadata: { seo: { metaTitle: "Обновлено" } } } }
    )
    expect(good.status).toBe(200)
    expect(good.body?.product_category.metadata?.seo).toEqual({ metaTitle: "Обновлено" })
  })

  it("создание категории с невалидным seo → 400", async () => {
    const res = await adminFetch<ErrorResponse>("/admin/product-categories", {
      method: "POST",
      body: {
        name: "SEO 8.2 — невалидная категория",
        handle: `${run}bad-category`,
        metadata: { seo: { canonicalUrl: "javascript:x" } },
      },
    })
    expect(res.status).toBe(400)
    expect(res.body?.message).toContain("metadata.seo")
  })

  // 8.3 (acceptance): маршрут обновления категорий заменяет metadata целиком
  // (штатный шаг ядра не мержит) — middleware seo-metadata реконструирует
  // полный объект для SEO-записей: единая семантика с товарами/коллекциями.
  it("категория: SEO-запись сохраняет чужие ключи, seo:\"\" удаляет ключ (реконструкция 8.3)", async () => {
    // Чужой ключ + seo в текущем состоянии.
    const seed = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { metadata: { foreignNote: "keep-me", seo: { metaTitle: "Обновлено" } } } }
    )
    expect(seed.status).toBe(200)

    // Виджет отправляет ТОЛЬКО seo — чужие ключи должны сохраниться.
    const seoOnly = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { metadata: { seo: { metaTitle: "Только SEO" } } } }
    )
    expect(seoOnly.status).toBe(200)
    expect(seoOnly.body?.product_category.metadata?.seo).toEqual({ metaTitle: "Только SEO" })
    expect(seoOnly.body?.product_category.metadata?.foreignNote).toBe("keep-me")

    // Очистка всего блока через merge-маркер — ключ удаляется, не пишется "".
    const clear = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { metadata: { seo: "" } } }
    )
    expect(clear.status).toBe(200)
    const metadata = clear.body?.product_category.metadata ?? {}
    expect("seo" in metadata).toBe(false)
    expect(metadata.foreignNote).toBe("keep-me")

    // Явная очистка null — сохраняется как null (штатный MetadataForm).
    const nullClear = await adminFetch<CategoryResponse>(
      `/admin/product-categories/${categoryId}`,
      { method: "POST", body: { metadata: { seo: null } } }
    )
    expect(nullClear.status).toBe(200)
    expect(nullClear.body?.product_category.metadata?.seo).toBeNull()
    expect(nullClear.body?.product_category.metadata?.foreignNote).toBe("keep-me")
  })

  it("коллекция: seo сохранена при создании, обновление валидируется", async () => {
    const read = await adminFetch<CollectionResponse>(`/admin/collections/${collectionId}`)
    expect(read.status).toBe(200)
    expect(read.body?.collection.metadata?.seo).toEqual({
      metaTitle: "Коллекция: мета-заголовок",
    })

    const bad = await adminFetch<ErrorResponse>(`/admin/collections/${collectionId}`, {
      method: "POST",
      body: { metadata: { seo: 123 } },
    })
    expect(bad.status).toBe(400)
    expect(bad.body?.message).toContain("metadata.seo")

    const good = await adminFetch<CollectionResponse>(`/admin/collections/${collectionId}`, {
      method: "POST",
      body: { metadata: { seo: { metaTitle: "Обновлено" } } },
    })
    expect(good.status).toBe(200)
    expect(good.body?.collection.metadata?.seo).toEqual({ metaTitle: "Обновлено" })
  })

  it("создание коллекции с невалидным seo → 400", async () => {
    const res = await adminFetch<ErrorResponse>("/admin/collections", {
      method: "POST",
      body: {
        title: "SEO 8.2 — невалидная коллекция",
        handle: `${run}bad-collection`,
        metadata: { seo: ["array"] },
      },
    })
    expect(res.status).toBe(400)
    expect(res.body?.message).toContain("metadata.seo")
  })
})

// ── Guard удаления файлов: SEO-ссылки коммерческих сущностей (8.2) ──────────

describe("Guard DELETE /admin/uploads/:id: metadata.seo (этап 8.2)", () => {
  it("файл-OG товара не удаляется (409 с местом использования)", async () => {
    await adminFetch(`/admin/products/${productId}`, {
      method: "POST",
      body: {
        metadata: {
          seo: { ogFileId: uploadedFileId, ogFileAlt: "OG товара" },
        },
      },
    })
    const res = await adminFetch<ErrorResponse>(`/admin/uploads/${uploadedFileId}`, {
      method: "DELETE",
    })
    expect(res.status).toBe(409)
    expect(res.body?.message).toContain("OG-изображение")
  })

  it("файл в SEO-тексте товара не удаляется (409)", async () => {
    await adminFetch(`/admin/products/${productId}`, {
      method: "POST",
      body: {
        metadata: {
          seo: { seoText: `Картинка: ![og](${uploadedFileUrl}) — в тексте.` },
        },
      },
    })
    const res = await adminFetch<ErrorResponse>(`/admin/uploads/${uploadedFileId}`, {
      method: "DELETE",
    })
    expect(res.status).toBe(409)
    expect(res.body?.message).toContain("SEO-тексте")
  })

  it("файл-OG коллекции и категории не удаляется (409)", async () => {
    await adminFetch(`/admin/collections/${collectionId}`, {
      method: "POST",
      body: { metadata: { seo: { ogFileId: uploadedFileId, ogFileAlt: "OG коллекции" } } },
    })
    const collectionAttempt = await adminFetch<ErrorResponse>(
      `/admin/uploads/${uploadedFileId}`,
      { method: "DELETE" }
    )
    expect(collectionAttempt.status).toBe(409)
    expect(collectionAttempt.body?.message).toContain("коллекция")

    await adminFetch(`/admin/collections/${collectionId}`, {
      method: "POST",
      body: { metadata: { seo: "" } },
    })
    await adminFetch(`/admin/product-categories/${categoryId}`, {
      method: "POST",
      body: { metadata: { seo: { ogFileId: uploadedFileId, ogFileAlt: "OG категории" } } },
    })
    const categoryAttempt = await adminFetch<ErrorResponse>(
      `/admin/uploads/${uploadedFileId}`,
      { method: "DELETE" }
    )
    expect(categoryAttempt.status).toBe(409)
    expect(categoryAttempt.body?.message).toContain("категория")

    await adminFetch(`/admin/product-categories/${categoryId}`, {
      method: "POST",
      body: { metadata: { seo: "" } },
    })
  })

  it("после очистки seo файл удаляется штатно (200)", async () => {
    await adminFetch(`/admin/products/${productId}`, {
      method: "POST",
      body: { metadata: { seo: "" } },
    })
    const res = await adminFetch<{ id: string; deleted: boolean }>(
      `/admin/uploads/${uploadedFileId}`,
      { method: "DELETE" }
    )
    expect(res.status).toBe(200)
    expect(res.body?.deleted).toBe(true)
    uploadedFileId = ""
  })
})
