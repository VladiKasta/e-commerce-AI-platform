import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { assertFilesExist } from "../admin/content/utils"
import { commerceSeoSchema } from "../../modules/content/utils/validation"

/**
 * Серверная валидация `metadata.seo` коммерческих сущностей — этап 8.2,
 * решение №49 в docs/PROGRESS.md (архитектура и аудит — docs/seo.md).
 *
 * Штатный Admin API Medusa 2.23 не валидирует форму `metadata.seo`
 * (аудит 8.1: принимались строка вместо объекта, XSS-тексты,
 * javascript:-URL, 40 КБ). Middleware закрывает это на ШТАТНЫХ маршрутах
 * записи (ядро не изменяется; параллельный CRUD ради SEO не создается):
 *
 *   POST /admin/products                    (создание товара)
 *   POST /admin/products/:id                (обновление товара)
 *   POST /admin/products/batch              (batch create/update)
 *   POST /admin/product-categories          (создание категории)
 *   POST /admin/product-categories/:id      (обновление категории)
 *   POST /admin/collections                 (создание коллекции)
 *   POST /admin/collections/:id             (обновление коллекции)
 *
 * Порядок выполнения — ПОСЛЕ штатной авторизации и штатной zod-валидации
 * тела (проектные middleware регистрируются после core-файлов загрузчиком
 * framework; auth применен ко всему /admin/* глобально), поэтому payload
 * читается из req.validatedBody (fallback req.body — на случай смены
 * порядка ядром).
 *
 * Семантика (merge-семантика ядра, живые пробы 8.1):
 * - `metadata` отсутствует / `seo` отсутствует — не SEO-операция, пропуск;
 * - `seo` — объект: строгая commerceSeoSchema (неизвестные поля, типы,
 *   длины, безопасные URL, Markdown без сырого HTML — 400 с диагностикой),
 *   затем существование ogFileId в File Module (assertFilesExist 7.5);
 * - `seo: ""` — удаление ключа (штатный merge-маркер) — пропуск;
 * - `seo: null` — явная очистка (штатный MetadataForm передает null-значения
 *   ключей как есть) — пропуск, хранится null;
 * - `seo` любого другого типа (строка/число/массив) — 400;
 * - `metadata: null`/`{}` и ЧУЖИЕ ключи metadata НЕ блокируются: их
 *   семантика — штатное поведение ядра (Р1/Р7 в docs/seo.md §14), блокировка
 *   сломала бы штатный редактор метаданных и сторонние расширения.
 *
 * Внутренние программные пути (workflows мимо HTTP) валидатор не проходят —
 * они обязаны использовать commerceSeoSchema напрямую (решение №49 п. 5);
 * в коде Starter Kit других записей коммерческого metadata нет.
 */

type JsonRecord = Record<string, unknown>


/**
 * Объекты metadata из payload: прямое тело и элементы batch-массивов
 * (`create[]`/`update[]` маршрута POST /admin/products/batch). metadata
 * вне объекта payload не собирается (штатная zod-валидация ядра уже
 * отвергла не-объектные metadata).
 */
export function collectMetadataRecords(body: unknown): unknown[] {
  if (body == null || typeof body !== "object" || Array.isArray(body)) {
    return []
  }
  const record = body as JsonRecord
  const records: unknown[] = []
  if (typeof record.metadata !== "undefined") {
    records.push(record.metadata)
  }
  for (const key of ["create", "update"] as const) {
    const elements = record[key]
    if (!Array.isArray(elements)) {
      continue
    }
    for (const element of elements) {
      if (element == null || typeof element !== "object" || Array.isArray(element)) {
        continue
      }
      const metadata = (element as JsonRecord).metadata
      if (typeof metadata !== "undefined") {
        records.push(metadata)
      }
    }
  }
  return records
}

/**
 * Валидация одного значения metadata: возвращает сообщение ошибки или null.
 * Чистая функция (unit-тестируется без Medusa). Разрешенные формы `seo`:
 * undefined / "" / null / объект по commerceSeoSchema.
 */
export function seoValidationErrorMessage(metadata: unknown): string | null {
  if (metadata == null || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null
  }
  const seo = (metadata as JsonRecord).seo
  if (seo === undefined || seo === "" || seo === null) {
    return null
  }
  if (typeof seo !== "object" || Array.isArray(seo)) {
    return "metadata.seo должен быть объектом SEO-полей, пустой строкой (удаление), null (очистка) или отсутствовать"
  }
  const parsed = commerceSeoSchema.safeParse(seo)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message
      )
      .join("; ")
    return `metadata.seo: ${details}`
  }
  return null
}

/** Валидный ogFileId из seo-объекта (после прохождения схемы). */
function seoOgFileId(metadata: unknown): string | undefined {
  if (metadata == null || typeof metadata !== "object" || Array.isArray(metadata)) {
    return undefined
  }
  const seo = (metadata as JsonRecord).seo
  if (seo == null || typeof seo !== "object" || Array.isArray(seo)) {
    return undefined
  }
  const ogFileId = (seo as JsonRecord).ogFileId
  return typeof ogFileId === "string" && ogFileId.length > 0 ? ogFileId : undefined
}

export async function validateSeoMetadata(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  // req.validatedBody заполнен штатной zod-валидацией (проектные middleware
  // идут после ядра); fallback req.body — защита от смены порядка ядром.
  const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body) as unknown
  const metadataRecords = collectMetadataRecords(body)

  const ogFileIds: string[] = []
  for (const metadata of metadataRecords) {
    const error = seoValidationErrorMessage(metadata)
    if (error !== null) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error)
    }
    const ogFileId = seoOgFileId(metadata)
    if (ogFileId !== undefined) {
      ogFileIds.push(ogFileId)
    }
  }

  if (ogFileIds.length > 0) {
    await assertFilesExist(req.scope, ogFileIds, "metadata.seo")
  }

  next()
}
