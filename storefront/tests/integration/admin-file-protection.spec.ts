import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты приватного файлового хранилища и защищенного
 * скачивания на РЕАЛЬНОЙ Medusa (этап 8.7.2.2, решение №54 в
 * docs/PROGRESS.md; план безопасности — docs/catalog-import-export.md
 * §15.7).
 *
 * Проверяются СОБСТВЕННЫЕ реализации и контракты интеграции, не ядро
 * Medusa (Test Our Code, Not Dependencies):
 * - провайдер file-protected: изображения (access public) — прежние URL
 *   `${MEDUSA_PUBLIC_URL}/static/<key>`, анонимно доступны; CSV импорта —
 *   ключ `private-*`, каталог вне web-root, URL — авторизованный
 *   `/admin/downloads/<key>`;
 * - GET /admin/downloads/:fileKey: аноним, customer JWT и publishable API
 *   key → 401 (штатная auth /admin); admin Bearer и cookie-сессия (механизм
 *   штатного Admin UI: колокольчик → `<a href download>`) → 200 со
 *   стримингом и заголовками `Content-Disposition: attachment`,
 *   `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`;
 * - несуществующий ключ, path traversal, ключ публичного файла —
 *   единый 404; приватный файл физически отсутствует в static (отзыв
 *   публичной доступности);
 * - штатные контракты File Module сохранены: GET /admin/uploads/:id
 *   возвращает {id, url} (url — ссылка скачивания), DELETE — штатное
 *   удаление приватного файла (file_id = ключ, префикс private-);
 * - регрессия защиты 7.6/8.7.2: изображения и CSV по-прежнему проходят
 *   валидацию (полная матрица — admin-uploads-security.spec.ts).
 *
 * Полный цикл импорта с приватным исходным CSV и экспорт со скачиванием —
 * admin-import-export.spec.ts (экспорт обновлен под авторизованное
 * скачивание). Изоляция: свои файлы `fp872-<timestamp>`, удаление в
 * afterAll штатным DELETE /admin/uploads/:id; созданный покупатель
 * остается (штатной API-очистки нет, задокументировано в 5.3).
 */

const baseUrl =
  process.env.NUXT_MEDUSA_URL ?? process.env.MEDUSA_PUBLIC_URL ?? "http://localhost:9000"

const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD
const publishableKey =
  process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ??
  process.env.MEDUSA_PUBLISHABLE_KEY

let adminToken = ""

const run = `fp872-${Date.now()}-`
const uploadedFileIds = new Set<string>()

interface UploadFileDto {
  id: string
  url: string
  [key: string]: unknown
}

interface UploadResponse {
  files?: UploadFileDto[]
}

async function jsonFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<{ status: number; body: T | null; headers?: Headers }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return {
    status: res.status,
    body: (await res.json().catch(() => null)) as T | null,
    headers: res.headers,
  }
}

function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<{ status: number; body: T | null; headers?: Headers }> {
  return jsonFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

async function upload(
  file: File,
  token: string
): Promise<{ status: number; body: UploadResponse | null }> {
  const form = new FormData()
  form.append("files", file)
  const res = await fetch(`${baseUrl}/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as never }
}

/** Минимальный валидный PNG 1×1. */
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
)

const VALID_CSV = "Product Handle,Product Title,Product Status\nfp872-probe,Проба,published\n"

beforeAll(async () => {
  expect(adminEmail, "ADMIN_EMAIL обязателен (make test передает)").toBeTruthy()
  expect(adminPassword, "ADMIN_PASSWORD обязателен").toBeTruthy()
  const login = await jsonFetch<{ token: string }>("/auth/user/emailpass", {
    method: "POST",
    body: { email: adminEmail, password: adminPassword },
  })
  expect(login.status).toBe(200)
  adminToken = login.body!.token
})

afterAll(async () => {
  for (const id of uploadedFileIds) {
    await adminFetch(`/admin/uploads/${id}`, { method: "DELETE" })
  }
})

describe("провайдер file-protected: публичные изображения не изменились", () => {
  it("PNG загружается с прежним URL /static и анонимно доступен", async () => {
    const result = await upload(
      new File([new Uint8Array(PNG_1PX)], `${run}public.png`, { type: "image/png" }),
      adminToken
    )
    expect(result.status).toBe(200)
    const file = result.body!.files![0]
    uploadedFileIds.add(file.id)

    expect(file.id).toMatch(/^\d{13}-/)
    const url = new URL(file.url)
    expect(url.pathname).toBe(`/static/${file.id}`)

    // Публичный файл анонимно доступен (ядро раздает static без auth).
    const response = await fetch(`${baseUrl}${url.pathname}`)
    expect(response.status).toBe(200)
  })
})

describe("провайдер file-protected: CSV импорта хранится приватно", () => {
  it("CSV получает ключ private-*, URL /admin/downloads и не существует в static", async () => {
    const result = await upload(
      new File([VALID_CSV], `${run}import.csv`, { type: "text/csv" }),
      adminToken
    )
    expect(result.status).toBe(200)
    const file = result.body!.files![0]
    uploadedFileIds.add(file.id)

    expect(file.id).toMatch(/^private-\d{13}-/)
    const url = new URL(file.url)
    expect(url.pathname).toBe(`/admin/downloads/${encodeURIComponent(file.id)}`)

    // Физическая изоляция: по прежнему public-пути файла нет (отзыв
    // публичной доступности), анонимная ссылка скачивания — 401.
    const staticPath = await fetch(`${baseUrl}/static/${file.id}`)
    expect(staticPath.status).toBe(404)
    const anon = await fetch(`${baseUrl}${url.pathname}`)
    expect(anon.status).toBe(401)
  })
})

describe("GET /admin/downloads/:fileKey — авторизация и выдача", () => {
  let csvKey = ""
  let csvPath = ""

  beforeAll(async () => {
    const result = await upload(
      new File([VALID_CSV], `${run}download.csv`, { type: "text/csv" }),
      adminToken
    )
    expect(result.status).toBe(200)
    csvKey = result.body!.files![0].id
    uploadedFileIds.add(csvKey)
    csvPath = `/admin/downloads/${encodeURIComponent(csvKey)}`
  })

  it("админ (Bearer): 200, стриминг, заголовки безопасности, содержимое совпадает", async () => {
    const response = await fetch(`${baseUrl}${csvPath}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(response.headers.get("content-disposition")).toContain("attachment")
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(Number(response.headers.get("content-length"))).toBe(
      Buffer.byteLength(VALID_CSV, "utf8")
    )
    expect(await response.text()).toBe(VALID_CSV)
  })

  it("штатный Admin UI (cookie-сессия, <a download>): 200 без Bearer", async () => {
    // Механизм колокольчика Admin UI: ссылка — обычная навигация с cookie
    // connect.sid (authType "session"); Bearer-заголовка нет.
    const session = await fetch(`${baseUrl}/auth/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(session.status).toBe(200)
    const setCookie = session.headers.get("set-cookie") ?? ""
    expect(setCookie).toContain("connect.sid=")
    const cookie = setCookie.split(";")[0]

    const response = await fetch(`${baseUrl}${csvPath}`, { headers: { cookie } })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-disposition")).toContain("attachment")
    expect(await response.text()).toBe(VALID_CSV)
  })

  it("customer JWT не проходит штатную auth /admin", async () => {
    expect(publishableKey, "publishable key обязателен").toBeTruthy()
    const email = `${run}customer@example.com`
    const register = await jsonFetch<{ token: string }>(
      "/auth/customer/emailpass/register",
      { method: "POST", body: { email, password: "fp872-customer-password" } }
    )
    expect(register.status).toBe(200)
    const profile = await jsonFetch(`/store/customers`, {
      method: "POST",
      headers: {
        "x-publishable-api-key": publishableKey!,
        Authorization: `Bearer ${register.body!.token}`,
        "Content-Type": "application/json",
      },
      body: { email, first_name: "Проба", last_name: "872" },
    })
    expect(profile.status).toBe(200)
    const login = await jsonFetch<{ token: string }>("/auth/customer/emailpass", {
      method: "POST",
      body: { email, password: "fp872-customer-password" },
    })
    expect(login.status).toBe(200)

    const response = await fetch(`${baseUrl}${csvPath}`, {
      headers: { Authorization: `Bearer ${login.body!.token}` },
    })
    expect(response.status).toBe(401)
  })

  it("publishable API key не проходит штатную auth /admin", async () => {
    const response = await fetch(`${baseUrl}${csvPath}`, {
      headers: { "x-publishable-api-key": publishableKey! },
    })
    expect(response.status).toBe(401)
  })

  it("несуществующий ключ, traversal и ключ публичного файла — единый 404", async () => {
    const missing = await fetch(`${baseUrl}/admin/downloads/private-1-no-such-file.csv`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(missing.status).toBe(404)

    const traversal = await fetch(
      `${baseUrl}/admin/downloads/${encodeURIComponent("private-../../etc/passwd")}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    )
    expect(traversal.status).toBe(404)

    const publicKey = await upload(
      new File([new Uint8Array(PNG_1PX)], `${run}nope.png`, { type: "image/png" }),
      adminToken
    )
    const pngKey = publicKey.body!.files![0].id
    uploadedFileIds.add(pngKey)
    const wrongKind = await fetch(`${baseUrl}/admin/downloads/${encodeURIComponent(pngKey)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(wrongKind.status).toBe(404)
  })
})

describe("штатные контракты File Module сохранены", () => {
  it("GET /admin/uploads/:id возвращает {file:{id,url}} со ссылкой скачивания", async () => {
    const uploaded = await upload(
      new File([VALID_CSV], `${run}contract.csv`, { type: "text/csv" }),
      adminToken
    )
    const file = uploaded.body!.files![0]
    uploadedFileIds.add(file.id)

    const read = await adminFetch<{ file: UploadFileDto }>(`/admin/uploads/${file.id}`)
    expect(read.status).toBe(200)
    expect(read.body!.file.id).toBe(file.id)
    expect(read.body!.file.url).toBe(file.url)
  })

  it("DELETE /admin/uploads/:id удаляет приватный файл; скачивание дает 404", async () => {
    const uploaded = await upload(
      new File([VALID_CSV], `${run}delete.csv`, { type: "text/csv" }),
      adminToken
    )
    const file = uploaded.body!.files![0]

    const deleted = await adminFetch(`/admin/uploads/${file.id}`, { method: "DELETE" })
    expect(deleted.status).toBe(200)
    uploadedFileIds.delete(file.id)

    const download = await fetch(`${baseUrl}/admin/downloads/${encodeURIComponent(file.id)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(download.status).toBe(404)
  })
})
