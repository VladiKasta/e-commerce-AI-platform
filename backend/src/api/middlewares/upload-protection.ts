import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Серверная защита загрузки файлов — штатный POST /admin/uploads (этап 7.6,
 * расширение CSV — этап 8.7.2, решение №53 в docs/PROGRESS.md).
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
 * - изображения: фактический формат определяется magic bytes
 *   (JPEG/PNG/WebP), а не расширением и не заявленным MIME; подделка → 400;
 * - CSV (8.7.2): надежных magic bytes у CSV нет, поэтому применяется
 *   связка проверок — расширение ровно `.csv` + заявленный MIME из
 *   закрытого allowlist (`text/csv`/`application/vnd.ms-excel` — тот же
 *   список, что и у штатного Admin UI) + контент-проверка содержимого
 *   (строгий UTF-8 с допуском BOM, отсутствие NUL/бинарных байтов,
 *   непустой файл). Ни расширение, ни MIME по отдельности достаточным
 *   доказательством не считаются; произвольные text/* не разрешаются;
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
export function expectedTypeForExtension(
  filename: string
): SniffedImageType | "svg" | "csv" | null {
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
    case "csv":
      return "csv"
    default:
      return null
  }
}

// ── Классификация access (этап 8.7.2.2) ─────────────────────────────────────

/**
 * Классификация `access` для переопределенного POST /admin/uploads
 * (этап 8.7.2.2, решение №54 п. 3 в docs/PROGRESS.md; маршрут —
 * backend/src/api/admin/uploads/route.ts).
 *
 * До этого вызова файлы уже прошли защиту 7.6/8.7.2 (validateUploadFile):
 * до workflow допускаются ТОЛЬКО изображения, проверенные по magic bytes,
 * и CSV импорта — поэтому расширение здесь не «угадывание типа», а
 * диспетчеризация уже проверенных категорий. Правило fail-closed:
 * публичны ровно те расширения, что защита признает изображениями
 * (тот же реестр expectedTypeForExtension); все прочие — CSV импорта и
 * любые будущие категории — приватные (физический вынос из web-root).
 *
 * Провайдер (file-protected) материализует решение размещением:
 * public → static/, private → каталог вне web-root с префиксом `private-`
 * в ключе (file_id), ссылкой `/admin/downloads/<key>` (подробности —
 * docs/catalog-import-export.md §15.2).
 */
export function classifyUploadAccess(filename: string): "public" | "private" {
  const expected = expectedTypeForExtension(filename)
  return expected === "jpeg" || expected === "png" || expected === "webp"
    ? "public"
    : "private"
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

// ── CSV (этап 8.7.2) ────────────────────────────────────────────────────────

/**
 * MIME-варианты, которыми браузеры помечают .csv и которые принимает
 * штатный Admin UI (SUPPORTED_FORMATS в dashboard product-import). Сервер
 * принимает ровно этот закрытый список: произвольные text/* и «условные»
 * типы не разрешаются, чтобы расширение нельзя было легализовать подбором
 * Content-Type части multipart.
 */
export const CSV_MIME_ALLOWLIST: readonly string[] = [
  "text/csv",
  "application/vnd.ms-excel",
]

/**
 * Контент-проверка CSV: у формата нет надежной сигнатуры magic bytes,
 * эквивалент — строгая текстовость буфера:
 * - отсутствие NUL-байтов (перекрывает бинарную подмену: EXE/PNG/UTF-16);
 * - декодирование строго UTF-8 (BOM допускается и игнорируется);
 * - содержимое не является HTML/SVG/XML-документом (защита 7.6 от активных
 *   форматов не ослабляется: разметка в файле-«CSV» инертна только пока
 *   выдача идет с честным Content-Type, эвристика закрывает и ее);
 * - файл непуст и состоит не только из пробельных символов.
 * Возвращает null для корректного текста или сообщение ошибки.
 */
export function csvContentErrorMessage(buffer: Buffer): string | null {
  if (buffer.length === 0) {
    return "CSV-файл пуст"
  }
  if (buffer.includes(0)) {
    return "CSV-файл содержит бинарные данные (NUL-байты); разрешен только текстовый CSV в UTF-8"
  }
  // BOM допускается (Excel «CSV UTF-8» пишет utf-8-sig).
  const withoutBom =
    buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
      ? buffer.subarray(3)
      : buffer
  const text = withoutBom.toString("utf8")
  // Строгая проверка UTF-8: невалидные последовательности декодируются в U+FFFD.
  if (text.includes("\uFFFD")) {
    return "CSV-файл не является корректным UTF-8; сохраните файл как «CSV UTF-8»"
  }
  const head = text.slice(0, 256).trimStart().toLowerCase()
  if (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.startsWith("<svg") ||
    head.startsWith("<?xml")
  ) {
    return "файл содержит HTML/SVG/XML-документ, а не табличные данные; загрузка запрещена"
  }
  if (text.trim().length === 0) {
    return "CSV-файл не содержит данных"
  }
  return null
}

/**
 * Проверка одного CSV-файла: заявленный MIME (allowlist) → содержимое
 * (текст UTF-8 без бинарных байтов). Размер уже проверен вызывающим
 * контуром. Подмена расширения, MIME или содержимого → 400 до записи.
 */
function validateCsvFile(file: UploadedBuffer): void {
  const { originalname, mimetype, buffer } = file

  const declared = mimetype.split(";")[0]?.trim().toLowerCase() ?? ""
  if (!CSV_MIME_ALLOWLIST.includes(declared)) {
    throw invalidUpload(
      `Файл «${originalname}»: тип «${mimetype || "не указан"}» не разрешен для CSV (ожидается ${CSV_MIME_ALLOWLIST.join(" или ")})`
    )
  }
  const contentError = csvContentErrorMessage(buffer)
  if (contentError !== null) {
    throw invalidUpload(`Файл «${originalname}»: ${contentError}`)
  }
}

/**
 * Проверка одного файла: имя → размер → формат (расширение ↔ содержимое).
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
      `Файл «${originalname}»: формат не поддерживается (разрешены JPEG, PNG, WebP и CSV для импорта товаров)`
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

  if (expected === "csv") {
    validateCsvFile(file)
    return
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
