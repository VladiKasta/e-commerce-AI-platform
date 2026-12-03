import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import {
  resolveContentService,
  type ContentHomeRow,
  type ContentNewsRow,
  type ContentPageRow,
  type SiteSettingsRow,
} from "../admin/content/utils"
import type { BannerRow } from "../admin/content/utils"
import type { ContentModuleService } from "../../modules/content"

/**
 * Guard удаления загруженных файлов — штатный DELETE /admin/uploads/:id
 * (этап 7.6; расширен этапом 8.2): файл, используемый контентом Content
 * Module или SEO коммерческих сущностей (`metadata.seo` товаров, категорий,
 * коллекций — 8.2), не удаляется — 409 с перечнем мест использования.
 *
 * Проверяются:
 * - прямые ссылки file_id: обложки новостей (cover_file_id), изображения
 *   баннеров (image_file_id/mobile_image_file_id), hero и image-блоки
 *   главной, логотип/favicon, OG-изображения SEO (страниц/новостей/
 *   настроек сайта — 7.6; metadata.seo.ogFileId товаров/категорий/
 *   коллекций — 8.2);
 * - URL файла внутри Markdown (в теле хранится URL, а не file_id):
 *   страницы, новости, text-блоки главной и `metadata.seo.seoText`
 *   коммерческих сущностей (8.2) — ищется вхождение публичного URL файла.
 *
 * Коммерческие сущности проверяются целевыми jsonb-запросами через
 * PG_CONNECTION (`metadata->'seo'->>'ogFileId'`,
 * `position(url in …seoText)`) — листинг каталога в память не выполняется;
 * soft-deleted строки (deleted_at IS NOT NULL) использованием не считаются;
 * GIN-индекс по metadata — по потребности на объемах этапа 8.7.
 *
 * Границы (задокументированы): защита покрывает только Content Module
 * Starter Kit; использование файла другими подсистемами Medusa
 * (изображения товаров и т.п.) этим guard не отслеживается — файлы
 * товаров управляются штатным разделом каталога. Универсальный реестр
 * использования файлов не создается (YAGNI).
 */

interface FileModuleLike {
  retrieveFile(id: string): Promise<{ id: string; url: string }>
}

interface DeleteUploadRequest extends MedusaRequest {
  params: { id: string }
}

const MAX_LISTED_USAGES = 5

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord | null {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null
}

function readString(source: unknown, key: string): string | undefined {
  const record = asRecord(source)
  const value = record?.[key]
  return typeof value === "string" && value.length > 0 ? value : undefined
}

/** URL в Markdown: вхождение публичного URL файла (страницы/новости/блоки). */
function bodyUsesUrl(body: unknown, url: string | undefined): boolean {
  if (url === undefined || typeof body !== "string" || body.length === 0) return false
  return body.includes(url)
}

// ── SEO коммерческих сущностей (этап 8.2) ────────────────────────────────────

interface PgConnectionLike {
  raw(sql: string, bindings?: unknown[]): Promise<unknown>
}

interface CommerceSeoUsageRow {
  handle: string | null
  label: string | null
  seo_text: string | null
  og: boolean | null
}

/** Таблицы и подписи для мест использования `metadata.seo`. */
const COMMERCE_SEO_SOURCES = [
  { table: "product", labelColumn: "title", entity: "товар" },
  { table: "product_category", labelColumn: "name", entity: "категория" },
  { table: "product_collection", labelColumn: "title", entity: "коллекция" },
] as const

/** Извлечение строк результата connection.raw (формат pg — {rows}). */
function rawRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return (result[0] as T[]) ?? []
  }
  return ((result as { rows?: T[] })?.rows ?? []) as T[]
}

/**
 * Места использования файла в `metadata.seo` товаров/категорий/коллекций:
 * прямая ссылка ogFileId и URL внутри seoText. Целевые jsonb-запросы по
 * трем таблицам; чужие ключи metadata и строки без seo не читаются.
 */
export async function commerceSeoUsages(
  scope: { resolve<T>(key: string): T },
  fileId: string,
  url: string
): Promise<string[]> {
  const connection = scope.resolve<PgConnectionLike>(ContainerRegistrationKeys.PG_CONNECTION)
  const usages: string[] = []
  for (const source of COMMERCE_SEO_SOURCES) {
    const result = await connection.raw(
      `SELECT handle, ${source.labelColumn} AS label,
              metadata->'seo'->>'seoText' AS seo_text,
              (metadata->'seo'->>'ogFileId' = ?) AS og
         FROM ${source.table}
        WHERE deleted_at IS NULL
          AND (metadata->'seo'->>'ogFileId' = ?
               OR position(? in coalesce(metadata->'seo'->>'seoText', '')) > 0)`,
      [fileId, fileId, url]
    )
    for (const row of rawRows<CommerceSeoUsageRow>(result)) {
      const name = row.label ?? row.handle ?? "без названия"
      if (row.og === true) {
        usages.push(`${source.entity} «${name}» (OG-изображение)`)
      }
      if (typeof row.seo_text === "string" && row.seo_text.includes(url)) {
        usages.push(`${source.entity} «${name}» (изображение в SEO-тексте)`)
      }
    }
  }
  return usages
}


function pageUsage(row: ContentPageRow, fileId: string, url: string | undefined): string | null {
  if (readString(row.seo, "ogFileId") === fileId) return `страница «${row.slug}» (OG-изображение)`
  if (bodyUsesUrl(row.body, url)) return `страница «${row.slug}» (изображение в тексте)`
  return null
}

function newsUsage(row: ContentNewsRow, fileId: string, url: string | undefined): string | null {
  if (row.cover_file_id === fileId) return `новость «${row.slug}» (обложка)`
  if (readString(row.seo, "ogFileId") === fileId) return `новость «${row.slug}» (OG-изображение)`
  if (bodyUsesUrl(row.body, url)) return `новость «${row.slug}» (изображение в тексте)`
  return null
}

function bannerUsage(row: BannerRow, fileId: string): string | null {
  if (row.image_file_id === fileId) return `баннер «${row.slug}» (изображение)`
  if (row.mobile_image_file_id === fileId) return `баннер «${row.slug}» (мобильное изображение)`
  return null
}

function homeUsage(row: ContentHomeRow, fileId: string, url: string | undefined): string | null {
  if (readString(row.hero, "imageFileId") === fileId) return "главная страница (hero)"
  const blocks = Array.isArray(row.blocks) ? row.blocks : undefined
  if (blocks) {
    for (const block of blocks) {
      if (readString(block, "imageFileId") === fileId) return "главная страница (блок image)"
      if (readString(block, "type") === "text" && bodyUsesUrl(readString(block, "text"), url)) {
        return "главная страница (изображение в тексте блока)"
      }
    }
  }
  return null
}

function settingsUsage(row: SiteSettingsRow, fileId: string): string | null {
  if (row.logo_file_id === fileId) return "настройки сайта (логотип)"
  if (row.favicon_file_id === fileId) return "настройки сайта (favicon)"
  if (readString(row.seo, "ogFileId") === fileId) return "настройки сайта (OG-изображение)"
  return null
}

export async function guardUploadDelete(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  const fileId = (req as DeleteUploadRequest).params?.id
  if (!fileId) {
    next()
    return
  }

  const scope = req.scope
  if (fileId.startsWith("private-") && fileId.includes("-form-")) {
    const connection = scope.resolve<PgConnectionLike>(ContainerRegistrationKeys.PG_CONNECTION)
    const result = await connection.raw(`select s.id from form_submission s, lateral jsonb_each(s."values") f where s.deleted_at is null and f.value->>'file_id' = ? limit 1`, [fileId])
    if (rawRows<{ id: string }>(result).length) {
      res.status(409).json({ type: "conflict", message: "Файл используется ответом формы. Удалите ответ для удаления вложений." })
      return
    }
  }
  const fileModule = scope.resolve<FileModuleLike>(Modules.FILE)

  let url: string | undefined
  try {
    url = (await fileModule.retrieveFile(fileId)).url
  } catch {
    // Файл не существует — штатный 404 маршрута ядра.
    next()
    return
  }

  const service: ContentModuleService = resolveContentService(scope)
  const [pages, news, banners, homes, settings] = await Promise.all([
    service.listContentPages(),
    service.listContentNews(),
    service.listBanners(),
    service.listContentHomes(),
    service.listSiteSettings(),
  ])

  const usages: string[] = []
  for (const row of pages) {
    const usage = pageUsage(row, fileId, url)
    if (usage) usages.push(usage)
  }
  for (const row of news) {
    const usage = newsUsage(row, fileId, url)
    if (usage) usages.push(usage)
  }
  for (const row of banners) {
    const usage = bannerUsage(row, fileId)
    if (usage) usages.push(usage)
  }
  for (const row of homes) {
    const usage = homeUsage(row, fileId, url)
    if (usage) usages.push(usage)
  }
  for (const row of settings) {
    const usage = settingsUsage(row, fileId)
    if (usage) usages.push(usage)
  }
  // url определен: файл существует (retrieveFile выше), TS не сужает тип
  // после присвоения в try — проверка для типобезопасности.
  if (url !== undefined) {
    usages.push(...(await commerceSeoUsages(scope, fileId, url)))
  }

  if (usages.length > 0) {
    const listed = usages.slice(0, MAX_LISTED_USAGES).join("; ")
    const suffix = usages.length > MAX_LISTED_USAGES ? ` и еще ${usages.length - MAX_LISTED_USAGES}` : ""
    const message = `Файл используется контентом (${usages.length}): ${listed}${suffix}. Сначала удалите или замените его в перечисленных материалах`
    /**
     * Штатный error-handler Medusa подменяет сообщение MedusaError.Types.CONFLICT
     * генерической строкой (проверено по исходникам framework 2.23) — для понятной
     * ошибки отвечаем напрямую, сохраняя стандартную форму ошибок Medusa
     * (409, code invalid_state_error, type conflict).
     */
    res.status(409).json({
      code: "invalid_state_error",
      type: "conflict",
      message,
    })
    return
  }

  next()
}
