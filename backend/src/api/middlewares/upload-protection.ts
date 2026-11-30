import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Серверная защита загрузки файлов — штатный POST /admin/uploads (этап 7.6).
 *
 * Подтвержденный аудитами факт (7.5, TODO ядра FileModuleService 2.23):
 * ядро не проверяет ни MIME, ни размер, ни содержимое — тип берется из
 * заявленного клиентом заголовка части multipart, а файл пишется на диск
 * как есть. Route API каталога (изображения товаров) и CSV-импорт
 * (POST /admin/products/import — собственный multer) не затрагиваются.
 *
 * Middleware регистрируется на POST /admin/uploads ПОСЛЕ штатного
 * multer-парсера ядра (порядок middleware: ядро → проект) и ДО маршрута:
 * ничего не записывается в File Module/на диск, пока проверка не пройдена.
 * Полной защиты «до буферизации в память» штатными средствами расширения
 * нет (multer memoryStorage без limits — upstream TODO): практическая
 * граница размера запроса устанавливается reverse-proxy (этап 10).
 *
 * Правила (значения — docs/configuration.md):
 * - размер файла ≤ UPLOAD_MAX_FILE_SIZE_MB (по умолчанию 10);
 * - количество файлов ≤ UPLOAD_MAX_FILES_PER_REQUEST (по умолчанию 10);
 * - фактическое содержимое определяется magic bytes (JPEG/PNG/WebP),
 *   а не расширением и не заявленным MIME; подделка → 400;
 * - исполняемые/активные форматы и SVG не разрешены: SVG — активный
 *   формат (скрипты), надежный санитайзер произвольного SVG вне V1;
 *   доверенные демонстрационные SVG seed-контента загружаются штатным
 *   uploadFilesWorkflow внутренне (не через HTTP) и не затрагиваются;
 * - имя файла без управляющих символов (path traversal закрывает сам
 *   локальный провайдер File Module — getUploadFilePath);
 * - ошибки предсказуемы: единый контракт MedusaError 400 {type,message}.
 */

/** multer кладет распарсенные файлы в req.files (memoryStorage). */
export interface UploadedBuffer {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

interface UploadRequest extends MedusaRequest {
  files?: UploadedBuffer[]
}

const DEFAULT_MAX_FILE_SIZE_MB = 10
const DEFAULT_MAX_FILES_PER_REQUEST = 10
const MAX_FILENAME_LENGTH = 255

const MB = 1024 * 1024

function positiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === "") return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function maxFileSizeBytes(): number {
  return positiveIntEnv("UPLOAD_MAX_FILE_SIZE_MB", DEFAULT_MAX_FILE_SIZE_MB) * MB
}

/** Фактический формат по magic bytes — не по расширению и не по заявленному MIME. */
export type SniffedImageType = "jpeg" | "png" | "webp"

export function sniffImageType(buffer: Buffer): SniffedImageType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg"
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png"
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "webp"
  }
  return null
}

/** Ожидаемый magic-тип по расширению (регистронезависимо). */
export function expectedTypeForExtension(filename: string): SniffedImageType | "svg" | null {
  const ext = filename.split(".").pop()?.toLowerCase() ?? ""
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "jpeg"
    case "png":
      return "png"
    case "webp":
      return "webp"
    case "svg":
      return "svg"
    default:
      return null
  }
}

export function invalidUpload(message: string): MedusaError {
  return new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

function validateFilename(filename: string): void {
  if (filename.length === 0) {
    throw invalidUpload("Имя файла отсутствует")
  }
  if (filename.length > MAX_FILENAME_LENGTH) {
    throw invalidUpload(`Имя файла длиннее ${MAX_FILENAME_LENGTH} символов`)
  }
  // Управляющие символы (включая NUL) в имени файла не допускаются.
  // Фактически busboy/multer ядра отвергает такие имена еще при парсинге
  // (upstream, проверено живой пробой); проверка остается вторым контуром
  // для любых будущих путей вызова валидатора.
  if (/[\u0000-\u001F\u007F]/.test(filename)) {
    throw invalidUpload("Имя файла содержит управляющие символы")
  }
}

/**
 * Проверка одного файла: имя → размер → формат (расширение ↔ magic bytes).
 * Проверка содержимого выполняется по фактическим байтам: подделка
 * расширения или заявленного MIME (например, .jpg с EXE-содержимым)
 * отвергается до передачи в uploadFilesWorkflow.
 */
export function validateUploadFile(file: UploadedBuffer): void {
  const { originalname, size, buffer } = file

  validateFilename(originalname)

  const expected = expectedTypeForExtension(originalname)
  if (expected === null) {
    throw invalidUpload(
      `Файл «${originalname}»: формат не поддерживается (разрешены JPEG, PNG, WebP)`
    )
  }
  if (expected === "svg") {
    throw invalidUpload(
      `Файл «${originalname}»: загрузка SVG не поддерживается (произвольный SVG — активный формат без механизма безопасной обработки)`
    )
  }

  const limitBytes = maxFileSizeBytes()
  if (size > limitBytes) {
    throw invalidUpload(
      `Файл «${originalname}» (${(size / MB).toFixed(1)} МБ) превышает лимит ${
        limitBytes / MB
      } МБ`
    )
  }

  const actual = sniffImageType(buffer)
  if (actual !== expected) {
    throw invalidUpload(
      `Файл «${originalname}»: содержимое не соответствует расширению (фактический формат: ${
        actual ?? "не изображение"
      }); загрузка запрещена`
    )
  }
}

export async function protectUploads(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  const files = (req as UploadRequest).files
  if (!Array.isArray(files) || files.length === 0) {
    // Пустая загрузка — штатная ошибка маршрута ядра («No files were uploaded»).
    next()
    return
  }

  const maxFiles = positiveIntEnv(
    "UPLOAD_MAX_FILES_PER_REQUEST",
    DEFAULT_MAX_FILES_PER_REQUEST
  )
  if (files.length > maxFiles) {
    throw invalidUpload(`Слишком много файлов в одном запросе (лимит ${maxFiles})`)
  }

  for (const file of files) {
    validateUploadFile(file)
  }

  next()
}
