import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

/**
 * Unit-тесты провайдера `file-protected` и файловой логики маршрута
 * скачивания (этап 8.7.2.2, решение №54 в docs/PROGRESS.md; план
 * безопасности — docs/catalog-import-export.md §15.7).
 *
 * Проверяется СОБСТВЕННЫЙ код, не ядро Medusa (Test Our Code, Not
 * Dependencies):
 * - fail-closed классификация провайдера по точке создания: `access:
 *   "public"` → каталог public, все прочие/undefined → приватный каталог;
 * - форматы ключей (`private-<ts>-<имя>`) и URL (публичные — прежний
 *   `${backend}/static/<key>`, приватные — авторизованный
 *   `${backend}/admin/downloads/<key>` без секрета);
 * - совместимое с localfs декодирование содержимого (base64 ↔ UTF-8);
 * - containment: path traversal в ключах отвергается и провайдером,
 *   и маршрутом скачивания; symlink escape — маршрутом;
 * - диспетчеризация access переопределенного POST /admin/uploads
 *   (CSV импорта → private, изображения → public, fail-closed);
 * - заголовки маршрута (Content-Type по whitelist, Content-Disposition
 *   RFC 5987, валидация ключей).
 *
 * Интеграционное поведение на живой Medusa (auth, стриминг, workflow
 * импорта/экспорта) — tests/integration/admin-file-protection.spec.ts.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

/** Провайдер — default export модуля (класс). */
type ProviderClass = new (
  cradle: Record<string, unknown>,
  options?: {
    backend_url?: string
    upload_dir?: string
    private_upload_dir?: string
  }
) => {
  upload(file: {
    filename: string
    mimeType?: string
    content: string
    access?: "public" | "private"
  }): Promise<{ key: string; url: string }>
  delete(files: { fileKey: string }[] | { fileKey: string }): Promise<void>
  getAsBuffer(file: { fileKey: string }): Promise<Buffer>
  getDownloadStream(file: { fileKey: string }): Promise<NodeJS.ReadableStream>
  getPresignedDownloadUrl(file: { fileKey: string }): Promise<string>
}

interface ProviderModule extends BackendExports {
  default: ProviderClass
}

interface PathsModule extends BackendExports {
  resolveBackendUrl(env?: {
    MEDUSA_PUBLIC_URL?: string | undefined
    FILE_PRIVATE_DIR?: string | undefined
  }): string
  resolvePrivateUploadDir(env?: {
    MEDUSA_PUBLIC_URL?: string | undefined
    FILE_PRIVATE_DIR?: string | undefined
  }): string
}

interface DownloadHelpersModule extends BackendExports {
  isValidPrivateKey(fileKey: string): boolean
  resolvePrivateDownloadFile(fileKey: string): Promise<{
    realPath: string
    size: number
  } | null>
  contentTypeForKey(fileKey: string): string
  displayFilenameForKey(fileKey: string): string
  contentDispositionForKey(fileKey: string): string
  PRIVATE_KEY_PREFIX: string
}

let providerModule: ProviderModule
let pathsModule: PathsModule
let helpersModule: DownloadHelpersModule
let classifyUploadAccess: (filename: string) => "public" | "private"

let publicDir = ""
let privateDir = ""
let outsideDir = ""

const BACKEND_URL = "http://backend.test:9000"
const PREFIX = "private-"

function newProvider(): InstanceType<ProviderClass> {
  return new providerModule.default(
    {},
    {
      backend_url: BACKEND_URL,
      upload_dir: publicDir,
      private_upload_dir: privateDir,
    }
  )
}

beforeAll(async () => {
  providerModule = (await importBackend(
    "modules/file-protected/providers/protected/service.ts"
  )) as ProviderModule
  pathsModule = (await importBackend(
    "modules/file-protected/providers/protected/paths.ts"
  )) as PathsModule
  helpersModule = (await importBackend(
    "api/admin/downloads/download-file.ts"
  )) as DownloadHelpersModule
  ;({ classifyUploadAccess } = await importBackend(
    "api/middlewares/upload-protection.ts"
  ))

  publicDir = await mkdtemp(path.join(tmpdir(), "fp-public-"))
  privateDir = await mkdtemp(path.join(tmpdir(), "fp-private-"))
  outsideDir = await mkdtemp(path.join(tmpdir(), "fp-outside-"))
})

beforeEach(() => {
  // Резолверы маршрута скачивания читают env: тестируем против временного
  // каталога, изоляция от окружения разработчика.
  process.env.FILE_PRIVATE_DIR = privateDir
})

afterAll(async () => {
  delete process.env.FILE_PRIVATE_DIR
  await Promise.all([
    rm(publicDir, { recursive: true, force: true }),
    rm(privateDir, { recursive: true, force: true }),
    rm(outsideDir, { recursive: true, force: true }),
  ])
})

describe("провайдер file-protected: классификация по точке создания (fail-closed)", () => {
  it("access public → каталог public, ключ без префикса, прежний URL /static", async () => {
    const provider = newProvider()
    const result = await provider.upload({
      filename: "banner.png",
      mimeType: "image/png",
      content: Buffer.from("png-bytes").toString("base64"),
      access: "public",
    })
    expect(result.key).toMatch(/^\d{13}-banner\.png$/)
    expect(result.url).toBe(`${BACKEND_URL}/static/${result.key}`)
    // Файл физически в публичном каталоге, в приватном его нет.
    await expect(provider.getAsBuffer({ fileKey: result.key })).resolves.toEqual(
      Buffer.from("png-bytes")
    )
  })

  it("access private → приватный каталог, ключ с префиксом private-", async () => {
    const provider = newProvider()
    const result = await provider.upload({
      filename: "import.csv",
      mimeType: "text/csv",
      content: "Product Handle\nprobe\n",
      access: "private",
    })
    expect(result.key).toMatch(/^private-\d{13}-import\.csv$/)
    expect(result.url).toBe(
      `${BACKEND_URL}/admin/downloads/${result.key}`
    )
    const stored = await provider.getAsBuffer({ fileKey: result.key })
    expect(stored.toString("utf8")).toBe("Product Handle\nprobe\n")
  })

  it("access undefined (workflows экспортов/чанков) → приватный каталог", async () => {
    const provider = newProvider()
    const result = await provider.upload({
      filename: "product-exports.csv",
      mimeType: "text/csv",
      content: "a,b\n1,2\n",
    })
    expect(result.key).toMatch(/^private-\d{13}-product-exports\.csv$/)
    expect(result.url).toBe(`${BACKEND_URL}/admin/downloads/${result.key}`)
  })

  it("содержимое UTF-8 (chunk-JSON импорта) и base64 декодируются как в localfs", async () => {
    const provider = newProvider()
    // Имитация normalizeCsvToChunksStep: content — обычная строка JSON.
    const chunk = await provider.upload({
      filename: "chunk.json",
      mimeType: "application/json",
      content: JSON.stringify({ create: [{ title: "Проба" }] }),
    })
    expect(JSON.parse((await provider.getAsBuffer({ fileKey: chunk.key })).toString("utf8")))
      .toEqual({ create: [{ title: "Проба" }] })

    // Изображение приходит base64 (маршрут ядра).
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const image = await provider.upload({
      filename: "pic.png",
      mimeType: "image/png",
      content: bytes.toString("base64"),
      access: "public",
    })
    expect((await provider.getAsBuffer({ fileKey: image.key })).equals(bytes)).toBe(true)
  })

  it("getPresignedDownloadUrl: публичный → /static, приватный → /admin/downloads, отсутствие → 404", async () => {
    const provider = newProvider()
    const pub = await provider.upload({
      filename: "p.png",
      mimeType: "image/png",
      content: Buffer.from("x").toString("base64"),
      access: "public",
    })
    const priv = await provider.upload({
      filename: "s.csv",
      mimeType: "text/csv",
      content: "x\n",
      access: "private",
    })

    await expect(
      provider.getPresignedDownloadUrl({ fileKey: pub.key })
    ).resolves.toBe(`${BACKEND_URL}/static/${pub.key}`)
    await expect(
      provider.getPresignedDownloadUrl({ fileKey: priv.key })
    ).resolves.toBe(`${BACKEND_URL}/admin/downloads/${priv.key}`)

    await expect(
      provider.getPresignedDownloadUrl({ fileKey: "private-1-missing.csv" })
    ).rejects.toMatchObject({ type: "not_found" })
  })

  it("delete: приватный ключ удаляется из приватного каталога (идемпотентно)", async () => {
    const provider = newProvider()
    const priv = await provider.upload({
      filename: "gone.csv",
      mimeType: "text/csv",
      content: "x\n",
      access: "private",
    })
    await provider.delete({ fileKey: priv.key })
    await expect(provider.getAsBuffer({ fileKey: priv.key })).rejects.toThrow()
    // Повторное удаление отсутствующего файла — не ошибка (семантика ядра).
    await expect(provider.delete({ fileKey: priv.key })).resolves.toBeUndefined()
  })

  it("path traversal в ключе отвергается провайдером (delete/getAsBuffer)", async () => {
    const provider = newProvider()
    await expect(provider.getAsBuffer({ fileKey: "../outside-secret.txt" })).rejects.toThrow()
    await expect(
      provider.getAsBuffer({ fileKey: "private-../../../outside-secret.txt" })
    ).rejects.toThrow()
    await expect(provider.delete({ fileKey: "../../etc/passwd" })).rejects.toThrow()
  })
})

describe("резолверы конфигурации (paths.ts)", () => {
  it("resolveBackendUrl: env → без хвостовых слэшей, пусто → default", () => {
    expect(pathsModule.resolveBackendUrl({ MEDUSA_PUBLIC_URL: "https://shop.example.com/" }))
      .toBe("https://shop.example.com")
    expect(pathsModule.resolveBackendUrl({})).toBe("http://localhost:9000")
  })

  it("resolvePrivateUploadDir: FILE_PRIVATE_DIR (абсолютный и относительный), пусто → <cwd>/private", () => {
    expect(pathsModule.resolvePrivateUploadDir({ FILE_PRIVATE_DIR: "/srv/private" }))
      .toBe("/srv/private")
    expect(pathsModule.resolvePrivateUploadDir({ FILE_PRIVATE_DIR: "data/private" }))
      .toBe(path.resolve(process.cwd(), "data/private"))
    const fallback = pathsModule.resolvePrivateUploadDir({})
    expect(path.basename(fallback)).toBe("private")
  })
})

describe("диспетчеризация access переопределенного POST /admin/uploads", () => {
  it("изображения (реестр защиты 7.6) → public, CSV и неизвестные → private (fail-closed)", () => {
    for (const name of ["a.jpg", "b.JPEG", "c.png", "d.webp"]) {
      expect(classifyUploadAccess(name)).toBe("public")
    }
    for (const name of ["import.csv", "data.CSV", "file.pdf", "noext", "x.svg"]) {
      expect(classifyUploadAccess(name)).toBe("private")
    }
  })
})

describe("маршрут скачивания: валидация ключа и containment", () => {
  it("isValidPrivateKey: префикс обязателен, слэши и управляющие символы запрещены", () => {
    expect(helpersModule.isValidPrivateKey(`${PREFIX}1796028875940-a.csv`)).toBe(true)
    expect(helpersModule.isValidPrivateKey("1796028875940-a.csv")).toBe(false)
    expect(helpersModule.isValidPrivateKey(`${PREFIX}a/b.csv`)).toBe(false)
    expect(helpersModule.isValidPrivateKey(`${PREFIX}a\\b.csv`)).toBe(false)
    expect(helpersModule.isValidPrivateKey(`${PREFIX}a\0b`)).toBe(false)
    expect(helpersModule.isValidPrivateKey("")).toBe(false)
    expect(helpersModule.isValidPrivateKey(`${PREFIX}${"x".repeat(600)}`)).toBe(false)
  })

  it("существующий приватный файл резолвится с реальным размером", async () => {
    const key = `${PREFIX}1796028875940-probe.csv`
    const content = "Product Handle\nprobe\n"
    await writeFile(path.join(privateDir, key), content, "utf8")

    const resolved = await helpersModule.resolvePrivateDownloadFile(key)
    expect(resolved).not.toBeNull()
    expect(resolved!.size).toBe(Buffer.byteLength(content, "utf8"))
  })

  it("несуществующий файл и ключ публичного файла → null (единый 404)", async () => {
    expect(await helpersModule.resolvePrivateDownloadFile(`${PREFIX}no-such-file.csv`))
      .toBeNull()
    // Публичный ключ (без префикса) не обслуживается маршрутом вовсе.
    expect(await helpersModule.resolvePrivateDownloadFile("1796028875940-banner.png"))
      .toBeNull()
  })

  it("path traversal отвергается до касания файловой системы", async () => {
    expect(await helpersModule.resolvePrivateDownloadFile(`${PREFIX}../x`)).toBeNull()
    expect(await helpersModule.resolvePrivateDownloadFile(`${PREFIX}..%2f..%2fx`)).toBeNull()
    expect(
      await helpersModule.resolvePrivateDownloadFile(`${PREFIX}${path.sep.repeat(2)}etc/passwd`)
    ).toBeNull()
  })

  it("symlink escape: символическая ссылка из каталога наружу не проходит", async () => {
    const secretPath = path.join(outsideDir, "secret.txt")
    await writeFile(secretPath, "секрет", "utf8")
    const linkName = `${PREFIX}1796028875940-link.csv`
    await symlink(secretPath, path.join(privateDir, linkName))

    // Лексически ключ внутри каталога, но realpath указывает наружу.
    expect(await helpersModule.resolvePrivateDownloadFile(linkName)).toBeNull()
  })
})

describe("маршрут скачивания: заголовки ответа", () => {
  it("Content-Type по whitelist расширений, прочее — octet-stream", () => {
    expect(helpersModule.contentTypeForKey(`${PREFIX}1-a.csv`))
      .toBe("text/csv; charset=utf-8")
    expect(helpersModule.contentTypeForKey(`${PREFIX}1-a.json`))
      .toBe("application/json; charset=utf-8")
    expect(helpersModule.contentTypeForKey(`${PREFIX}1-a.png`)).toBe("image/png")
    expect(helpersModule.contentTypeForKey(`${PREFIX}1-a.bin`))
      .toBe("application/octet-stream")
  })

  it("отображаемое имя: штамп private-<ts>- отбрасывается, кириллица сохраняется", () => {
    expect(helpersModule.displayFilenameForKey(`${PREFIX}1796028875940-product-exports.csv`))
      .toBe("product-exports.csv")
    expect(helpersModule.displayFilenameForKey(`${PREFIX}1796028875940-импорт.csv`))
      .toBe("импорт.csv")
    expect(helpersModule.displayFilenameForKey(`${PREFIX}not-a-timestamp.csv`))
      .toBe(`${PREFIX}not-a-timestamp.csv`)
  })

  it("Content-Disposition: attachment + ASCII-fallback + filename* UTF-8", () => {
    const ascii = helpersModule.contentDispositionForKey(
      `${PREFIX}1796028875940-product-exports.csv`
    )
    expect(ascii).toBe(
      'attachment; filename="product-exports.csv"; filename*=UTF-8\'\'product-exports.csv'
    )

    const cyrillic = helpersModule.contentDispositionForKey(
      `${PREFIX}1796028875940-импорт.csv`
    )
    expect(cyrillic).toContain('filename="______.csv"')
    expect(cyrillic).toContain(`filename*=UTF-8''${encodeURIComponent("импорт.csv")}`)
    expect(cyrillic.startsWith("attachment; ")).toBe(true)
  })
})
