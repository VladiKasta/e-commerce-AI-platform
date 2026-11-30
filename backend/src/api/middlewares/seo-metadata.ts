import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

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
 * Семантика (merge-семантика ядра, живые пробы 8.1; уточнение 8.3):
 * - `metadata` отсутствует / `seo` отсутствует — не SEO-операция, пропуск;
 * - `seo` — объект: строгая commerceSeoSchema (неизвестные поля, типы,
 *   длины, безопасные URL, Markdown без сырого HTML — 400 с диагностикой),
 *   затем существование ogFileId в File Module (assertFilesExist 7.5);
 * - `seo: ""` — удаление ключа (merge-маркер) — пропуск;
 * - `seo: null` — явная очистка (штатный MetadataForm передает null-значения
 *   ключей как есть) — пропуск, хранится null;
 * - `seo` любого другого типа (строка/число/массив) — 400;
 * - `metadata: null`/`{}` и ЧУЖИЕ ключи metadata НЕ блокируются: их
 *   семантика — штатное поведение ядра (Р1/Р7 в docs/seo.md §14), блокировка
 *   сломала бы штатный редактор метаданных и сторонние расширения.
 *
 * Уточнение 8.3 (живая приемка): merge-семантика подтверждена у товаров и
 * коллекций, но маршрут обновления КАТЕГОРИЙ (штатный шаг
 * updateProductCategoriesStep ядра 2.23) заменяет metadata ЦЕЛИКОМ: без
 * дополнения SEO-запись виджета стирала бы чужие ключи, а `seo: ""`
 * сохранялась литералом. Для payload-ов с `metadata.seo` на
 * `/admin/product-categories/:id` middleware восстанавливает полный
 * metadata из текущего состояния категории (серверное чтение в момент
 * записи): чужие ключи сохраняются, `seo: ""` удаляет ключ — единая
 * семантика с товарами/коллекциями (reconstructCategoryMetadata,
 * unit-тесты commerce-seo.spec.ts; интеграционные — admin-commerce-seo).
 * Payload без seo и остальные маршруты не затрагиваются.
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

/**
 * Валидный ogFileId из seo-объекта (после прохождения схемы).
 * Экспортировано для переиспользования workflow-hook-ом 8.7.2
 * (проверка на всех путях записи — не только HTTP).
 */
export function seoOgFileId(metadata: unknown): string | undefined {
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

// ── Реконструкция metadata категории (acceptance 8.3) ───────────────────────

/**
 * Чистая функция реконструкции: replace-семантика маршрута обновления
 * категорий (штатный шаг updateProductCategoriesStep НЕ мержит metadata —
 * подтверждено исходниками 2.23 и живыми пробами 8.3) стирает чужие ключи
 * и пишет `seo: ""` литералом. Для SEO-записей маршрут выравнивается с
 * merge-семантикой товаров/коллекций:
 * - ключи payload (кроме seo) имеют приоритет (штатное поведение замены);
 * - отсутствующие в payload ключи берутся из текущего metadata
 *   (не теряются — чтение выполняется серверно в момент записи);
 * - seo-объект/null — как в payload; `""` — удаление ключа (семантика
 *   merge-маркера товаров); отсутствие seo в payload — не SEO-операция
 *   (реконструкция не вызывается вовсе).
 */
export function reconstructCategoryMetadata(
  storedMetadata: unknown,
  payloadMetadata: unknown
): Record<string, unknown> {
  const effective: Record<string, unknown> = {}
  const stored = isJsonRecord(storedMetadata) ? storedMetadata : {}
  for (const [key, value] of Object.entries(stored)) {
    if (key !== "seo") {
      effective[key] = value
    }
  }
  const payload = isJsonRecord(payloadMetadata) ? payloadMetadata : {}
  for (const [key, value] of Object.entries(payload)) {
    if (key !== "seo") {
      effective[key] = value
    }
  }
  const seo = payload.seo
  if (seo !== "") {
    // объект/null — явные значения; undefined сюда не попадает (проверка
    // наличия seo у вызывающего).
    effective.seo = seo
  }
  return effective
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

interface PgConnectionLike {
  raw(sql: string, bindings?: unknown[]): Promise<unknown>
}

/** Строки результата connection.raw (формат pg — {rows}). */
function rawRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return (result[0] as T[]) ?? []
  }
  return ((result as { rows?: T[] })?.rows ?? []) as T[]
}

/**
 * Реконструкция metadata для SEO-записи обновления категории: читает
 * текущий metadata категории и восстанавливает полный объект в payload.
 * Вызывается только когда payload содержит `metadata.seo`. Мутирует тот
 * же объект тела, который читает обработчик маршрута (validatedBody).
 */
async function applyCategoryMetadataReconstruction(
  req: MedusaRequest,
  body: unknown
): Promise<void> {
  if (!isJsonRecord(body)) {
    return
  }
  const metadata = body.metadata
  if (!isJsonRecord(metadata) || metadata.seo === undefined) {
    return
  }
  const categoryId = (req.params as { id?: string }).id
  if (!categoryId) {
    return
  }
  const connection = req.scope.resolve<PgConnectionLike>(
    ContainerRegistrationKeys.PG_CONNECTION
  )
  const rows = await rawRows<{ metadata: unknown }>(
    await connection.raw(
      `SELECT metadata FROM product_category WHERE id = ? AND deleted_at IS NULL`,
      [categoryId]
    )
  )
  body.metadata = reconstructCategoryMetadata(rows[0]?.metadata, metadata)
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

  // 8.3 (acceptance): маршрут обновления категорий заменяет metadata
  // целиком (штатный шаг ядра не мержит) — SEO-запись восстанавливает
  // полный объект из текущего состояния, чтобы чужие ключи не терялись,
  // а `seo: ""` удаляла ключ (семантика товаров/коллекций). Реконструкция
  // строго ограничена payload-ами с metadata.seo.
  const url = req.url ?? ""
  const hasId = (req.params as { id?: string } | undefined)?.id !== undefined
  if (hasId && url.startsWith("/admin/product-categories/")) {
    await applyCategoryMetadataReconstruction(req, body)
  }

  next()
}
