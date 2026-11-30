import { createReadStream, createWriteStream } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import type { Readable, Writable } from "node:stream"

import { AbstractFileProviderService, MedusaError } from "@medusajs/framework/utils"
import type { FileTypes } from "@medusajs/framework/types"

import {
  resolveBackendUrl,
  resolvePrivateUploadDir,
  resolvePublicUploadDir,
} from "./paths"

/**
 * Провайдер `file-protected` для штатного File Module Medusa — приватное
 * хранение файлов и безопасное скачивание (этап 8.7.2.2, решение №54 в
 * docs/PROGRESS.md; ADR — docs/catalog-import-export.md §15).
 *
 * Контракт — штатный `AbstractFileProviderService` (Medusa 2.23); таблиц,
 * сервисов и зависимостей не добавляется: `FileModuleService` остается
 * посредником (file_id = ключ провайдера). Поведение повторяет штатный
 * `localfs` (включая префикс `private-` в ключах, path-traversal-проверки
 * и декодирование содержимого) с ТРЕМЯ отличиями:
 *
 * 1. **Физическое разделение по точке создания**: `access === "public"` →
 *    `static/` (URL и file_id существующих изображений НЕ меняются);
 *    все прочие значения, включая undefined → приватный каталог ВНЕ
 *    web-root (fail-closed: экспорты, chunk-файлы импорта и любые будущие
 *    файлы workflows попадают в приватное хранилище автоматически).
 *    Ядро монтирует `/static` без авторизации — приватный каталог не
 *    раздается вовсе.
 * 2. **`getPresignedDownloadUrl`**: публичные → прежний прямой URL
 *    `/static/<key>`; приватные → стабильный авторизованный маршрут
 *    `<backend-url>/admin/downloads/<fileKey>` (секрет в URL отсутствует;
 *    именно эту ссылку платформа запекает в feed-уведомление экспорта).
 * 3. **Конфигурация** — переменные окружения через `./paths.ts`
 *    (`MEDUSA_PUBLIC_URL`, `FILE_PRIVATE_DIR`); провайдер регистрируется
 *    в medusa-config.ts без опций, поэтому провайдер и маршрут скачивания
 *    читают одну и ту же конфигурацию.
 *
 * Права на скачивание решает штатная auth `/admin` (bearer/session/api-key
 * ядра) и маршрут `backend/src/api/admin/downloads/[fileKey]/route.ts`;
 * провайдер ссылку только формирует.
 */

/**
 * Декодирование содержимого `upload(file)` — семантика штатного localfs
 * (upstream #13649): `content` приходит строкой и может быть base64,
 * UTF-8-текстом (CSV, JSON chunk-файлов импорта) или binary/latin1
 * (изображения). Кодировка выбирается по MIME-типу; копируется дословно,
 * чтобы данные, записанные localfs, читались идентично.
 */
function decodeFileContent(content: string, mimeType?: string): Buffer {
  const decodedBase64 = Buffer.from(content, "base64")
  if (decodedBase64.toString("base64") === content) {
    return decodedBase64
  }
  const isTextContent =
    mimeType?.startsWith("text/") ||
    mimeType?.includes("csv") ||
    mimeType?.includes("json") ||
    mimeType?.includes("xml")
  return isTextContent
    ? Buffer.from(content, "utf8")
    : Buffer.from(content, "binary")
}

/** Опции для unit-тестов; в production провайдер регистрируется без опций. */
export type ProtectedFileProviderOptions = {
  /** База публичного URL backend, например `http://localhost:9000`. */
  backend_url?: string
  /** Каталог публичных файлов (по умолчанию `<cwd>/static` — как у ядра). */
  upload_dir?: string
  /** Каталог приватных файлов (по умолчанию — `FILE_PRIVATE_DIR`, см. paths.ts). */
  private_upload_dir?: string
}

const PRIVATE_KEY_PREFIX = "private-"

class ProtectedFileProviderService extends AbstractFileProviderService {
  static identifier = "file-protected"

  private readonly backendUrl_: string
  private readonly uploadDir_: string
  private readonly privateUploadDir_: string

  constructor(
    _cradle: Record<string, unknown>,
    options?: ProtectedFileProviderOptions
  ) {
    super()

    this.backendUrl_ = options?.backend_url ?? resolveBackendUrl()
    this.uploadDir_ = options?.upload_dir ?? resolvePublicUploadDir()
    this.privateUploadDir_ = options?.private_upload_dir ?? resolvePrivateUploadDir()
  }

  /** Каталог по классу файла: fail-closed — публичен только `access:"public"`. */
  private baseDirFor(access?: string): string {
    return access === "public" ? this.uploadDir_ : this.privateUploadDir_
  }

  /** Каталог по ключу: префикс `private-` совместим с localfs (delete/stream/buffer). */
  private baseDirForKey(fileKey: string): string {
    return fileKey.startsWith(PRIVATE_KEY_PREFIX)
      ? this.privateUploadDir_
      : this.uploadDir_
  }

  /**
   * Containment-проверка (path traversal) — как в localfs: резолв внутри
   * базового каталога, иначе MedusaError 400.
   */
  private filePathWithin(baseDir: string, fileKey: string): string {
    const resolvedBase = path.resolve(baseDir)
    const resolved = path.resolve(resolvedBase, fileKey)
    const relative = path.relative(resolvedBase, resolved)
    if (
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Invalid file key: ${fileKey}`
      )
    }
    return resolved
  }

  /**
   * URL файла: публичные — прежний формат localfs `${backend}/static/<key>`
   * (URL существующих изображений не меняются); приватные — авторизованный
   * маршрут `${backend}/admin/downloads/<key>` без секрета в URL.
   * `new URL(...)` кодирует не-ASCII так же, как localfs.
   */
  private fileUrl(isPublic: boolean, fileKey: string): string {
    const base = new URL(this.backendUrl_)
    base.pathname = path.join(isPublic ? "/static" : "/admin/downloads", fileKey)
    return base.href
  }

  /** Ключ вида `[private-]<ts>-<имя>` — генерация localfs сохранена. */
  private fileKeyFor(access: string | undefined, filename: string): string {
    const parsed = path.parse(filename)
    const prefix = access === "public" ? "" : PRIVATE_KEY_PREFIX
    return path.join(parsed.dir, `${prefix}${Date.now()}-${parsed.base}`)
  }

  private async ensureDirExists(baseDir: string, dirPath: string): Promise<void> {
    const relativePath = path.join(baseDir, dirPath)
    try {
      await fs.access(relativePath, fs.constants.F_OK)
    } catch {
      await fs.mkdir(relativePath, { recursive: true })
    }
  }

  async upload(
    file: FileTypes.ProviderUploadFileDTO
  ): Promise<FileTypes.ProviderFileResultDTO> {
    if (!file) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `No file provided`)
    }
    if (!file.filename) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `No filename provided`)
    }

    const isPublic = file.access === "public"
    const baseDir = this.baseDirFor(file.access)
    const fileKey = this.fileKeyFor(file.access, file.filename)
    await this.ensureDirExists(baseDir, path.parse(file.filename).dir)
    const filePath = this.filePathWithin(baseDir, fileKey)
    const fileUrl = this.fileUrl(isPublic, fileKey)

    const content = decodeFileContent(file.content, file.mimeType)
    await fs.writeFile(filePath, content)
    return { key: fileKey, url: fileUrl }
  }

  async getUploadStream(fileData: FileTypes.ProviderUploadStreamDTO): Promise<{
    writeStream: Writable
    promise: Promise<FileTypes.ProviderFileResultDTO>
    url: string
    fileKey: string
  }> {
    if (!fileData.filename) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `No filename provided`)
    }

    const isPublic = fileData.access === "public"
    const baseDir = this.baseDirFor(fileData.access)
    const fileKey = this.fileKeyFor(fileData.access, fileData.filename)
    await this.ensureDirExists(baseDir, path.parse(fileData.filename).dir)
    const filePath = this.filePathWithin(baseDir, fileKey)
    const fileUrl = this.fileUrl(isPublic, fileKey)

    const writeStream = createWriteStream(filePath)
    const promise = new Promise<FileTypes.ProviderFileResultDTO>((resolve, reject) => {
      writeStream.on("finish", () => resolve({ url: fileUrl, key: fileKey }))
      writeStream.on("error", (err) => reject(err))
    })
    return { writeStream, promise, url: fileUrl, fileKey }
  }

  async delete(
    files: FileTypes.ProviderDeleteFileDTO | FileTypes.ProviderDeleteFileDTO[]
  ): Promise<void> {
    const list = Array.isArray(files) ? files : [files]
    await Promise.all(
      list.map(async (file) => {
        const filePath = this.filePathWithin(
          this.baseDirForKey(file.fileKey),
          file.fileKey
        )
        try {
          await fs.access(filePath, fs.constants.W_OK)
          await fs.unlink(filePath)
        } catch (error) {
          // Файла нет — штатная идемпотентность localfs (deleteFiles ядра).
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw error
          }
        }
      })
    )
  }

  async getDownloadStream(file: FileTypes.ProviderGetFileDTO): Promise<Readable> {
    const filePath = this.filePathWithin(
      this.baseDirForKey(file.fileKey),
      file.fileKey
    )
    return createReadStream(filePath)
  }

  async getAsBuffer(file: FileTypes.ProviderGetFileDTO): Promise<Buffer> {
    const filePath = this.filePathWithin(
      this.baseDirForKey(file.fileKey),
      file.fileKey
    )
    return fs.readFile(filePath)
  }

  /**
   * Ссылка скачивания — единственный источник URL файла для платформы
   * (`retrieveFile`/`listFiles` File Module; ей же формируется ссылка в
   * feed-уведомлении экспорта). Существование файла проверяется, как в
   * localfs (отсутствующий → NOT_FOUND).
   */
  async getPresignedDownloadUrl(
    fileData: FileTypes.ProviderGetFileDTO
  ): Promise<string> {
    const isPrivate = fileData.fileKey.startsWith(PRIVATE_KEY_PREFIX)
    const baseDir = isPrivate ? this.privateUploadDir_ : this.uploadDir_
    const filePath = this.filePathWithin(baseDir, fileData.fileKey)
    try {
      await fs.access(filePath, fs.constants.F_OK)
    } catch {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `File with key ${fileData.fileKey} not found`
      )
    }
    return this.fileUrl(!isPrivate, fileData.fileKey)
  }

  /**
   * Штатный поток загрузки Admin UI (js-sdk createImport): presigned-URL
   * всегда указывает на маршрут ядра `POST /admin/uploads`.
   */
  async getPresignedUploadUrl(
    fileData: FileTypes.ProviderUploadFileDTO
  ): Promise<{ url: string; key: string }> {
    if (!fileData?.filename) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `No filename provided`)
    }
    return { url: "/admin/uploads", key: fileData.filename }
  }
}

export default ProtectedFileProviderService
