import { afterAll, beforeAll, describe, expect, it } from "vitest"

/**
 * Интеграционные тесты серверной защиты штатного Upload API (этап 7.6)
 * на РЕАЛЬНОЙ Medusa. Проверяется СОБСТВЕННЫЙ middleware
 * (upload-protection.ts / upload-delete-guard.ts), а не multer/File Module.
 *
 * Маршрут POST /admin/uploads — единственный файловый HTTP-маршрут ядра:
 * им же пользуется штатная медиатека товаров Medusa Admin (sdk.admin.upload
 * → POST /admin/uploads), поэтому тесты валидных изображений одновременно
 * регрессируют загрузку изображений товаров. С 8.7.2 этот же маршрут
 * принимает CSV файла штатного импорта товаров (Admin UI грузит через
 * него же; deprecated POST /admin/products/import не используется) —
 * тесты CSV-ветки ниже проверяют связку «расширение + MIME-allowlist +
 * контент-проверки» (решение №53 п. 1).
 *
 * Изоляция: свои файлы/баннеры (`spec76-<timestamp>`), удаление в afterAll;
 * seed-данные не затрагиваются (демо-SVG проверяются read-only).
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

let adminToken = ""

/** Минимальный валидный PNG 1×1 (magic bytes + корректная структура). */
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
)

/** Минимальный JPEG (SOI + JFIF-заголовок). */
const JPEG_MINIMAL = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00,
  0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
])

/** Минимальный WebP-заголовок (RIFF…WEBP). */
const WEBP_MINIMAL = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
  0x38, 0x20, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9d, 0x01, 0x2a,
])

interface UploadedFileDto {
  id: string
  url: string
  [key: string]: unknown
}

interface UploadResponse {
  files?: UploadedFileDto[]
}

interface ErrorResponse {
  type?: string
  message?: string
}

interface BannerResponse {
  banner: { id: string; slug: string }
}

async function jsonFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> }
): Promise<{ status: number; body: T | null }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as T | null }
}

function adminFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<{ status: number; body: T | null }> {
  return jsonFetch<T>(path, {
    method: init?.method,
    body: init?.body,
    headers: { Authorization: `Bearer ${adminToken}` },
  })
}

async function upload(
  files: File[],
  token = adminToken
): Promise<{ status: number; body: UploadResponse | ErrorResponse | null }> {
  const form = new FormData()
  for (const file of files) {
    form.append("files", file)
  }
  const res = await fetch(`${baseUrl}/admin/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as never }
}

function toFile(buffer: Buffer, name: string, type: string): File {
  return new File([new Uint8Array(buffer)], name, { type })
}

const run = `spec76-${Date.now()}-`
const createdBanners: Array<{ id: string }> = []
const createdPages: Array<{ id: string }> = []
/** Файлы, загруженные прогоном (удаляются в afterAll, если остались). */
const uploadedFileIds = new Set<string>()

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
  for (const banner of createdBanners) {
    await adminFetch(`/admin/content/banners/${banner.id}`, { method: "DELETE" })
  }
  for (const page of createdPages) {
    await adminFetch(`/admin/content/pages/${page.id}`, { method: "DELETE" })
  }
  for (const id of uploadedFileIds) {
    await adminFetch(`/admin/uploads/${id}`, { method: "DELETE" })
  }
})

describe("POST /admin/uploads: серверная защита загрузок", () => {
  it("валидные JPEG/PNG/WebP загружаются (включая сценарий изображений товаров)", async () => {
    const result = await upload([
      toFile(PNG_1PX, `${run}valid.png`, "image/png"),
      toFile(JPEG_MINIMAL, `${run}valid.jpg`, "image/jpeg"),
      toFile(WEBP_MINIMAL, `${run}valid.webp`, "image/webp"),
    ])
    expect(result.status).toBe(200)
    const files = (result.body as UploadResponse).files ?? []
    expect(files).toHaveLength(3)
    for (const file of files) {
      expect(file.id).toBeTruthy()
      expect(file.url).toBeTruthy()
      uploadedFileIds.add(file.id)
    }

    // Штатное чтение файла (медиатека админки) работает.
    const read = await adminFetch<UploadedFileDto>(`/admin/uploads/${files[0].id}`)
    expect(read.status).toBe(200)
  })

  it("поддельный MIME/содержимое (EXE с расширением .jpg) отклоняется", async () => {
    const exe = Buffer.concat([
      Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
      Buffer.alloc(128, 0),
    ])
    const result = await upload([toFile(exe, `${run}trojan.jpg`, "image/jpeg")])
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toContain("не соответствует")
  })

  it("SVG-загрузка запрещена (активный формат без безопасной обработки)", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    const result = await upload([toFile(svg, `${run}evil.svg`, "image/svg+xml")])
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toContain("SVG")
  })

  it("превышение размера файла отклоняется (лимит по умолчанию 10 МБ)", async () => {
    const oversized = Buffer.concat([
      PNG_1PX,
      Buffer.alloc(10 * 1024 * 1024 + 1, 0),
    ])
    const result = await upload([toFile(oversized, `${run}big.png`, "image/png")])
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toContain("превышает")
  })

  it("превышение количества файлов в запросе отклоняется (лимит 10)", async () => {
    const eleven = Array.from({ length: 11 }, (_, i) =>
      toFile(PNG_1PX, `${run}many-${i}.png`, "image/png")
    )
    const result = await upload(eleven)
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toContain("много файлов")
  })

  it("неизвестное расширение отклоняется предсказуемой ошибкой", async () => {
    const result = await upload([
      toFile(PNG_1PX, `${run}document.pdf`, "application/pdf"),
    ])
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toContain("не поддерживается")
  })

  it("без аутентификации загрузка запрещена (штатная матрица /admin/*)", async () => {
    const result = await upload([toFile(PNG_1PX, `${run}anon.png`, "image/png")], "")
    expect(result.status).toBe(401)
  })
})

describe("существующие демонстрационные SVG продолжают работать", () => {
  it("seed-файлы доступны по своим URL (защита касалась только новых загрузок)", async () => {
    expect(publishableKey, "publishable key обязателен").toBeTruthy()
    const banners = await jsonFetch<Array<{ image: { url: string } | null }>>(
      "/store/content/banners?placement=home-top",
      { headers: { "x-publishable-api-key": publishableKey! } }
    )
    expect(banners.status).toBe(200)
    const urls = (banners.body ?? [])
      .map((banner) => banner.image?.url)
      .filter((url): url is string => typeof url === "string")
    expect(urls.length).toBeGreaterThan(0)

    const svgUrl = urls.find((url) => url.endsWith(".svg"))
    expect(svgUrl, "в seed-наборе должны быть SVG-баннеры").toBeTruthy()

    // Файлы переживают защиту: URL локального провайдера содержит адрес
    // backend_url — берем путь и запрашиваем через тестовый baseUrl.
    const path = new URL(svgUrl!).pathname
    const response = await fetch(`${baseUrl}${path}`)
    expect(response.status).toBe(200)
  })
})

describe("DELETE /admin/uploads/:id: guard используемых файлов", () => {
  it("файл, используемый баннером, не удаляется (409 с понятной ошибкой)", async () => {
    const uploaded = await upload([toFile(PNG_1PX, `${run}guard.png`, "image/png")])
    expect(uploaded.status).toBe(200)
    const file = (uploaded.body as UploadResponse).files![0]
    uploadedFileIds.add(file.id)

    const banner = await adminFetch<BannerResponse>("/admin/content/banners", {
      method: "POST",
      body: {
        slug: `${run}guard-banner`,
        title: "7.6 guard spec",
        image_file_id: file.id,
        image_alt: "Тестовый баннер guard-а",
      },
    })
    expect(banner.status).toBe(201)
    createdBanners.push({ id: banner.body!.banner.id })

    // Используемый файл не удаляется.
    const blocked = await adminFetch<ErrorResponse>(`/admin/uploads/${file.id}`, {
      method: "DELETE",
    })
    expect(blocked.status).toBe(409)
    const message = blocked.body?.message ?? ""
    expect(message).toContain("используется контентом")
    expect(message).toContain("баннер")

    // Файл жив: штатное чтение все еще работает.
    const stillThere = await adminFetch<UploadedFileDto>(`/admin/uploads/${file.id}`)
    expect(stillThere.status).toBe(200)

    // После удаления баннера файл можно удалить.
    const bannerDelete = await adminFetch(`/admin/content/banners/${banner.body!.banner.id}`, {
      method: "DELETE",
    })
    expect(bannerDelete.status).toBe(200)
    createdBanners.length = 0

    const freed = await adminFetch(`/admin/uploads/${file.id}`, { method: "DELETE" })
    expect(freed.status).toBe(200)
    uploadedFileIds.delete(file.id)

    // Физическое удаление подтверждено: файла больше нет.
    const gone = await adminFetch<UploadedFileDto>(`/admin/uploads/${file.id}`)
    expect(gone.status).toBe(404)
  })

  it("файл, на который ссылается только Markdown (URL, не file_id), тоже защищен", async () => {
    const uploaded = await upload([toFile(PNG_1PX, `${run}markdown.png`, "image/png")])
    expect(uploaded.status).toBe(200)
    const file = (uploaded.body as UploadResponse).files![0]
    uploadedFileIds.add(file.id)

    const page = await adminFetch<{ content_page: { id: string } }>("/admin/content/pages", {
      method: "POST",
      body: {
        slug: `${run}markdown-page`,
        title: "7.6 markdown url guard",
        body: `Текст с изображением:\n\n![иллюстрация](${file.url})`,
      },
    })
    expect(page.status).toBe(201)
    createdPages.push({ id: page.body!.content_page.id })

    const blocked = await adminFetch<ErrorResponse>(`/admin/uploads/${file.id}`, {
      method: "DELETE",
    })
    expect(blocked.status).toBe(409)
    expect(blocked.body?.message ?? "").toContain("страница")

    const pageDelete = await adminFetch(`/admin/content/pages/${page.body!.content_page.id}`, {
      method: "DELETE",
    })
    expect(pageDelete.status).toBe(200)
    createdPages.length = 0

    const freed = await adminFetch(`/admin/uploads/${file.id}`, { method: "DELETE" })
    expect(freed.status).toBe(200)
    uploadedFileIds.delete(file.id)
  })

  it("неиспользуемый файл удаляется штатно", async () => {
    const uploaded = await upload([toFile(PNG_1PX, `${run}unused.png`, "image/png")])
    expect(uploaded.status).toBe(200)
    const file = (uploaded.body as UploadResponse).files![0]

    const deleted = await adminFetch(`/admin/uploads/${file.id}`, { method: "DELETE" })
    expect(deleted.status).toBe(200)
  })
})

describe("POST /admin/uploads: загрузка CSV штатного импорта товаров (8.7.2)", () => {
  // CSV не имеет magic bytes: безопасность = связка «расширение + заявленный
  // MIME из allowlist + контент-проверка» (решение №53 п. 1). Это путь
  // загрузки файла импорта штатным Admin UI (js-sdk createImport ->
  // presigned-urls -> локальный провайдер -> POST /admin/uploads).
  const VALID_CSV = Buffer.from(
    "Product Handle,Product Title,Product Status\nimport-probe-872-spec,Проба,published\n"
  )

  it("валидный CSV принимается с обоими MIME браузеров", async () => {
    for (const type of ["text/csv", "application/vnd.ms-excel"]) {
      const result = await upload([toFile(VALID_CSV, `${run}import.csv`, type)])
      expect(result.status).toBe(200)
      const files = (result.body as UploadResponse).files ?? []
      expect(files).toHaveLength(1)
      uploadedFileIds.add(files[0].id)
    }
  })

  it("бинарный файл с расширением .csv отклоняется (NUL-байты)", async () => {
    const exe = Buffer.concat([
      Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
      Buffer.alloc(64, 0),
    ])
    const result = await upload([toFile(exe, `${run}trojan.csv`, "text/csv")])
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toContain("бинарные данные")
  })

  it("HTML- и SVG-содержимое в файле .csv отклоняется", async () => {
    const html = Buffer.from("<!DOCTYPE html><html><script>alert(1)</script></html>")
    const htmlResult = await upload([toFile(html, `${run}page.csv`, "text/csv")])
    expect(htmlResult.status).toBe(400)
    expect((htmlResult.body as ErrorResponse).message ?? "").toContain("HTML/SVG/XML")

    const svg = Buffer.from(
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    )
    const svgResult = await upload([toFile(svg, `${run}vector.csv`, "text/csv")])
    expect(svgResult.status).toBe(400)
    expect((svgResult.body as ErrorResponse).message ?? "").toContain("HTML/SVG/XML")
  })

  it("произвольный text/* и подмененный MIME отклоняются (allowlist закрыт)", async () => {
    const plain = await upload([toFile(VALID_CSV, `${run}as-text.csv`, "text/plain")])
    expect(plain.status).toBe(400)
    expect((plain.body as ErrorResponse).message ?? "").toContain("не разрешен для CSV")

    const spoofed = await upload([toFile(VALID_CSV, `${run}as-image.csv`, "image/png")])
    expect(spoofed.status).toBe(400)
    expect((spoofed.body as ErrorResponse).message ?? "").toContain("не разрешен для CSV")
  })

  it("UTF-16 CSV (Excel «Unicode Text») отклоняется с понятной ошибкой", async () => {
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from("P\0r\0o\0b\0e\0", "latin1"),
    ])
    const result = await upload([toFile(bytes, `${run}utf16.csv`, "text/csv")])
    expect(result.status).toBe(400)
    expect((result.body as ErrorResponse).message ?? "").toMatch(/бинарные данные|UTF-8/)
  })
})
