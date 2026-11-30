import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты штатного CSV-импорта/экспорта товаров на РЕЛЬНОЙ
 * Medusa (этап 8.7.2, решение №53): восстановленный штатный UX (upload CSV
 * + канал feed) и закрытие обхода SEO-валидации (workflow hooks
 * productsCreated/productsUpdated).
 *
 * Проверяется СОБСТВЕННАЯ реализация и контракт интеграции, а не парсер
 * ядра (Test Our Code, Not Dependencies):
 * - полный штатный цикл импорта: загрузка → POST /admin/products/imports
 *   (summary) → confirm → фоновая обработка → товар создан, metadata.seo и
 *   сторонние ключи сохранены;
 * - невалидный metadata.seo в CSV → workflow-транзакция фейлится на hook,
 *   товары НЕ сохраняются (доказательство компенсации), доставлено
 *   feed-уведомление о провале (notifyOnFailureStep);
 * - отмена до подтверждения проверена живой пробой 30.11.2026: штатный
 *   маршрут POST /admin/workflows-executions/:workflow_id/steps/failure
 *   в 2.23.0 падает 500 «parentContainer?.createScope is not a function»
 *   (upstream-баг: маршрут передает req.scope в LocalWorkflow для
 *   компенсации); неподтвержденный импорт отменяется штатным таймаутом
 *   60 минут самого шага wait-confirmation-product-import — задокументировано
 *   в docs/catalog-import-export.md, тестом не покрывается (фикс — upstream);
 * - экспорт: фоновое выполнение, feed-уведомление с файлом, скачивание,
 *   UTF-8/кириллица, колонки Product Id/Variant Id, отсутствие Product
 *   Metadata; временный файл удаляется в afterAll. С этапа 8.7.2.2 файл
 *   экспорта приватный (решение №54): ссылка уведомления — авторизованный
 *   /admin/downloads/<key>, скачивание с admin Bearer, анонимная попытка —
 *   401, по публичному пути /static файл физически отсутствует — 404;
 * - пред-валидация импорта (до подтверждения): неизвестная колонка → 400.
 *
 * Изоляция: временные сущности import-probe-872-<timestamp>; в afterAll
 * удаляются товары (Admin API), файлы (DELETE /admin/uploads/:id). Штатного
 * API удаления уведомлений в 2.23 нет — строки notification в таблице
 * остаются (задокументировано upstream); на исход каталог/поиск не влияют.
 */

const baseUrl =
  process.env.NUXT_MEDUSA_URL ??
  process.env.MEDUSA_PUBLIC_URL ??
  "http://localhost:9000"

const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

let adminToken = ""
let adminUserId = ""

const run = `import-probe-872-${Date.now()}-`
const createdProductIds = new Set<string>()
const uploadedFileIds = new Set<string>()

/** Ответ API: тело оставлено нетипизированным по месту использования. */
type ApiBody = Record<string, unknown>
interface JsonFetch {
  status: number
  body: ApiBody | null
}

async function jsonFetch(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<JsonFetch> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as never }
}

function adminFetch(path: string, init?: { method?: string; body?: unknown }): Promise<JsonFetch> {
  return jsonFetch(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

async function uploadCsv(content: string, name: string): Promise<string> {
  const form = new FormData()
  form.append("files", new File([content], name, { type: "text/csv" }))
  const res = await fetch(`${baseUrl}/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form,
  })
  expect(res.status, "загрузка CSV должна проходить защиту 7.6/8.7.2").toBe(200)
  const body = (await res.json()) as { files: Array<{ id: string }> }
  const id = body.files[0].id
  uploadedFileIds.add(id)
  return id
}

/** Полный запуск импорта: upload → imports → 202 {transaction_id, summary}. */
async function startImport(
  csv: string,
  name: string
): Promise<{ transactionId: string; summary: { toCreate: number; toUpdate: number } }> {
  const fileId = await uploadCsv(csv, name)
  const response = await adminFetch("/admin/products/imports", {
    method: "POST",
    body: {
      file_key: fileId,
      originalname: name,
      extension: "csv",
      size: Buffer.byteLength(csv, "utf8"),
      mime_type: "text/csv",
    },
  })
  expect(response.status, JSON.stringify(response.body)).toBe(202)
  return {
    transactionId: String(response.body!.transaction_id),
    summary: response.body!.summary as { toCreate: number; toUpdate: number },
  }
}

async function confirmImport(transactionId: string): Promise<void> {
  const res = await adminFetch(`/admin/products/imports/${transactionId}/confirm`, {
    method: "POST",
  })
  expect(res.status).toBe(202)
}

const CSV_HEADER =
  "Product Handle,Product Title,Product Status,Product Metadata,Variant SKU,Variant Title,Variant Price EUR,Variant Option 1 Name,Variant Option 1 Value"

function csvRow(handle: string, metadataJson: string): string {
  return `${handle},Проба 872,published,"${metadataJson}",${handle.toUpperCase().replace(/-/g, "")}-SKU,Основной,10,Размер,Один`
}

const VALID_SEO = `""seo"":{""metaTitle"":""Проба 872"",""canonicalUrl"":""https://example.com/${run}""},""internalNote"":""сторонний ключ""`

async function productByHandle(handle: string): Promise<{ id: string; metadata: unknown } | null> {
  const res = await adminFetch(`/admin/products?handle=${handle}&fields=+metadata`)
  const products = (res.body?.products ?? []) as Array<{
    id: string
    metadata: unknown
  }>
  return products[0] ?? null
}

async function waitFor(
  description: string,
  probe: () => Promise<boolean>,
  timeoutMs = 60_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await probe()) return
    await new Promise((resolve) => setTimeout(resolve, 1_500))
  }
  throw new Error(`timeout: ${description}`)
}

interface NotificationDto {
  id: string
  channel: string
  template: string
  status: string
  to: string
  data: { title?: string; description?: string; file?: { filename?: string; url?: string } }
}

async function feedNotifications(descriptionPart: string): Promise<NotificationDto[]> {
  const res = await adminFetch(
    `/admin/notifications?channel=feed&limit=50&order=-created_at&fields=+status`
  )
  const notifications = (res.body?.notifications ?? []) as NotificationDto[]
  return notifications.filter((n) => (n.data?.description ?? "").includes(descriptionPart))
}

beforeAll(async () => {
  expect(adminEmail, "ADMIN_EMAIL обязателен (make test передает)").toBeTruthy()
  expect(adminPassword, "ADMIN_PASSWORD обязателен").toBeTruthy()
  const login = await jsonFetch("/auth/user/emailpass", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword },
  })
  expect(login.status).toBe(200)
  adminToken = String(login.body!.token)
  const me = await adminFetch("/admin/users/me")
  adminUserId = String((me.body!.user as ApiBody).id)
})

afterAll(async () => {
  for (const id of createdProductIds) {
    await adminFetch(`/admin/products/${id}`, { method: "DELETE" })
  }
  for (const id of uploadedFileIds) {
    await adminFetch(`/admin/uploads/${id}`, { method: "DELETE" })
  }
})

describe("Штатный CSV-импорт: полный цикл и SEO-hook (8.7.2)", () => {
  it(
    "полный цикл: summary → confirm → товар создан, seo и сторонние ключи сохранены",
    { timeout: 90_000 },
    async () => {
      const handle = `${run}ok`
      const { transactionId, summary } = await startImport(
        `${CSV_HEADER}\n${csvRow(handle, `{${VALID_SEO}}`)}`,
        `${run}ok.csv`
      )
      expect(summary).toEqual({ toCreate: 1, toUpdate: 0 })

      await confirmImport(transactionId)

      await waitFor("товар создан фоновым процессом импорта", async () => {
        const product = await productByHandle(handle)
        if (product) {
          createdProductIds.add(product.id)
          return true
        }
        return false
      })

      const product = (await productByHandle(handle))!
      const metadata = product.metadata as Record<string, unknown>
      expect(metadata.internalNote).toBe("сторонний ключ")
      const seo = metadata.seo as Record<string, unknown>
      expect(seo.metaTitle).toBe("Проба 872")
      expect(seo.canonicalUrl).toBe(`https://example.com/${run}`)

      // Штатное feed-уведомление об успехе доставлено (канал «колокольчика»).
      await waitFor("feed-уведомление об успехе импорта", async () =>
        (await feedNotifications("completed successfully")).some(
          (n) => n.status === "success" && (n.data.description ?? "").includes("ok.csv")
        )
      )
    }
  )

  it(
    "невалидный metadata.seo откатывается компенсацией: товаров нет, feed-уведомление о провале",
    { timeout: 90_000 },
    async () => {
      const handle = `${run}bad`
      // canonicalUrl javascript: — отвергается commerceSeoSchema 8.2;
      // через HTTP это 400 middleware, через CSV — hook внутри workflow.
      const { transactionId } = await startImport(
        `${CSV_HEADER}\n${csvRow(
          handle,
          `{""seo"":{""metaTitle"":""Проба"",""canonicalUrl"":""javascript:alert(1)""}}`
        )}`,
        `${run}bad.csv`
      )
      expect(transactionId).toBeTruthy()

      await confirmImport(transactionId)

      await waitFor("feed-уведомление о провале импорта (notifyOnFailureStep)", async () =>
        (await feedNotifications("Failed to import")).some((n) =>
          (n.data.description ?? "").includes("bad.csv")
        )
      )

      // Доказательство компенсации: некорректные товары не сохранены.
      const product = await productByHandle(handle)
      expect(product, "товар с невалидным seo не должен остаться в БД").toBeNull()
    }
  )

  it("пред-валидация до подтверждения: неизвестная колонка → 400", async () => {
    const csv = `Product Handle,Product Title,Evil Column\n${run}x,Проба,z\n`
    const fileId = await uploadCsv(csv, `${run}unknown-col.csv`)
    const res = await adminFetch("/admin/products/imports", {
      method: "POST",
      body: {
        file_key: fileId,
        originalname: `${run}unknown-col.csv`,
        extension: "csv",
        size: Buffer.byteLength(csv, "utf8"),
        mime_type: "text/csv",
      },
    })
    expect(res.status).toBe(400)
    expect(String(res.body?.message ?? "")).toContain("Invalid column name")
  })
})

describe("Штатный экспорт: feed-уведомление и скачивание (8.7.2)", () => {
  it(
    "экспорт завершается успешно, файл доступен, контракт колонок соблюден",
    { timeout: 120_000 },
    async () => {
      // Снапшот существующих feed-уведомлений: строки не удаляются штатным
      // API (upstream), успешные экспорты прошлых прогонов не должны
      // засчитываться за результат этого запуска.
      const before = await adminFetch(
        "/admin/notifications?channel=feed&limit=100&order=-created_at&fields=+status"
      )
      const knownIds = new Set(
        ((before.body?.notifications ?? []) as NotificationDto[]).map((n) => n.id)
      )

      const started = await adminFetch("/admin/products/export", {
        method: "POST",
        body: {},
      })
      expect(started.status).toBe(202)
      expect(started.body!.transaction_id).toBeTruthy() // unknown → truthy-проверка

      let fileUrl = ""
      await waitFor("новое feed-уведомление с файлом экспорта", async () => {
        const res = await adminFetch(
          "/admin/notifications?channel=feed&limit=100&order=-created_at&fields=+status"
        )
        const fresh = ((res.body?.notifications ?? []) as NotificationDto[]).find(
          (n) =>
            !knownIds.has(n.id) &&
            n.status === "success" &&
            n.to === adminUserId &&
            (n.data.description ?? "").includes("Product export completed")
        )
        if (fresh?.data.file?.url) {
          fileUrl = fresh.data.file.url
          return true
        }
        return false
      })

      // Скачивание (8.7.2.2: файл экспорта приватный — авторизованный
      // маршрут): анонимная попытка — 401, по старому публичному пути
      // /static файл физически отсутствует — 404, admin Bearer — 200.
      const path = new URL(fileUrl).pathname
      expect(path.startsWith("/admin/downloads/")).toBe(true)

      const anonymous = await fetch(`${baseUrl}${path}`)
      expect(anonymous.status).toBe(401)

      const staticAttempt = await fetch(
        `${baseUrl}/static/${path.split("/").pop()}`
      )
      expect(staticAttempt.status).toBe(404)

      const response = await fetch(`${baseUrl}${path}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(response.status).toBe(200)
      expect(response.headers.get("content-disposition")).toContain("attachment")
      expect(response.headers.get("cache-control")).toBe("private, no-store")
      const text = await response.text()
      const header = text.split("\n")[0]!
      expect(header).toContain("Product Id")
      expect(header).toContain("Variant Id")
      expect(header).toContain("Variant Sku")
      expect(header, "Product Metadata вырезается штатным экспортом").not.toContain(
        "Product Metadata"
      )
      expect(text).toMatch(/[А-Яа-яЁё]/)

      // Файл экспорта — временный артефакт: удаляем штатным API.
      const fileId = path.split("/").pop()!
      uploadedFileIds.add(fileId)
    }
  )
})
