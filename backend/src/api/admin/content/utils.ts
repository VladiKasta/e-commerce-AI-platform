import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  CONTENT_MODULE,
  type ContentModuleService,
} from "../../../modules/content"

/**
 * Общие помощники Admin API Content Module (этап 7.5).
 *
 * Ошибки — MedusaError: глобальный error-handler Medusa превращает их в
 * стандартный контракт {type, message} (400/404/409).
 */

export function resolveContentService(
  scope: { resolve<T>(key: string): T }
): ContentModuleService {
  return scope.resolve<ContentModuleService>(CONTENT_MODULE)
}

/** Тип строки модели (сгенерированные методы MedusaService типизированы). */
type ContentService = InstanceType<typeof ContentModuleService>
export type ContentPageRow = Awaited<ReturnType<ContentService["listContentPages"]>>[number]
export type ContentNewsRow = Awaited<ReturnType<ContentService["listContentNews"]>>[number]
export type NewsCategoryRow = Awaited<ReturnType<ContentService["listNewsCategories"]>>[number]
export type BannerRow = Awaited<ReturnType<ContentService["listBanners"]>>[number]
export type ContentHomeRow = Awaited<ReturnType<ContentService["listContentHomes"]>>[number]
export type NavigationItemRow = Awaited<ReturnType<ContentService["listNavigationItems"]>>[number]
export type SiteSettingsRow = Awaited<ReturnType<ContentService["listSiteSettings"]>>[number]

/**
 * MedusaService возвращает и одиночные записи, и массивы — нормализуем
 * к одной записи (форма ответа Admin API: {entity: record}).
 */
export function unwrapRecord<T>(value: unknown): T {
  return (Array.isArray(value) ? value[0] : value) as T
}

// ── Файлы штатного File Module ───────────────────────────────────────────────

/**
 * В Medusa 2.23 id файла File Module = его fileKey (нет отдельной таблицы
 * файлов), retrieveFile проверяет фактическое существование файла и
 * возвращает публичный URL. Существование проверяется при записи —
 * ссылка на удаленный/несуществующий файл не сохраняется.
 */
interface FileModuleLike {
  retrieveFile(id: string): Promise<{ id: string; url: string }>
}

export async function assertFilesExist(
  scope: { resolve<T>(key: string): T },
  ids: Array<string | undefined | null>,
  entity: string
): Promise<void> {
  const defined = [
    ...new Set(
      ids.filter((id): id is string => typeof id === "string" && id.length > 0)
    ),
  ]
  if (defined.length === 0) {
    return
  }
  const fileModule = scope.resolve<FileModuleLike>(Modules.FILE)
  const missing: string[] = []
  await Promise.all(
    defined.map(async (id) => {
      try {
        await fileModule.retrieveFile(id)
      } catch {
        missing.push(id)
      }
    })
  )
  if (missing.length > 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${entity}: файл(ы) не найдены в File Module (загрузите через POST /admin/uploads): ${missing.join(", ")}`
    )
  }
}

type Body = Record<string, unknown>

function readString(source: unknown, key: string): string | undefined {
  if (source == null || typeof source !== "object") {
    return undefined
  }
  const value = (source as Body)[key]
  return typeof value === "string" && value.length > 0 ? value : undefined
}

/** SEO-блок: ogFileId (страницы/новости). */
function seoFileIds(body: Body): string[] {
  return [readString(body.seo, "ogFileId")].filter((id): id is string => id !== undefined)
}

export function pageFileIds(body: Body): string[] {
  return seoFileIds(body)
}

export function newsFileIds(body: Body): string[] {
  return [
    readString(body, "cover_file_id"),
    ...seoFileIds(body),
  ].filter((id): id is string => id !== undefined)
}

export function bannerFileIds(body: Body): string[] {
  return [
    readString(body, "image_file_id"),
    readString(body, "mobile_image_file_id"),
  ].filter((id): id is string => id !== undefined)
}

export function homeFileIds(body: Body): string[] {
  const ids: string[] = []
  const heroImage = readString(body.hero, "imageFileId")
  if (heroImage !== undefined) {
    ids.push(heroImage)
  }
  const blocks = body.blocks
  if (Array.isArray(blocks)) {
    for (const block of blocks) {
      const imageId = readString(block, "imageFileId")
      if (imageId !== undefined) {
        ids.push(imageId)
      }
    }
  }
  return ids
}

export function siteSettingsFileIds(body: Body): string[] {
  return [
    readString(body, "logo_file_id"),
    readString(body, "favicon_file_id"),
    readString(body.seo, "ogFileId"),
  ].filter((id): id is string => id !== undefined)
}

// ── Сериализация конкурентных операций (штатный Locking Module) ──────────────

const LOCK_TIMEOUT_SECONDS = 10

/** Минимальный контракт штатного Locking Module (execute — advisory-лок). */
interface LockingModuleLike {
  execute<T>(
    keys: string | string[],
    job: (signal?: AbortSignal) => Promise<T>,
    args?: { timeout?: number }
  ): Promise<T>
}

/**
 * Гонки вида «проверка → запись» (TOCTOU) между двумя Admin-операциями
 * сериализуются транзакционным advisory-локом штатного Locking Module
 * (провайдер locking-postgres — тот же механизм, что 4.5/5.2.1). Ключи:
 * - `content:news-category:<id>` — удаление категории ↔ создание/перенос
 *   новости в неё (иначе между проверкой «категория пуста/существует» и
 *   записью проскакивает противоположная операция);
 * - `content:navigation-structure` — все структурные изменения навигации
 *   (удаление родителя ↔ создание подпункта, перенос между меню).
 */
export async function withContentLock<T>(
  scope: { resolve<T>(key: string): T },
  key: string,
  fn: () => Promise<T>
): Promise<T> {
  const locking = scope.resolve<LockingModuleLike>(Modules.LOCKING)
  try {
    return await locking.execute(key, async () => fn(), {
      timeout: LOCK_TIMEOUT_SECONDS,
    })
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("Timed-out acquiring lock")
    ) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "Конкурентная операция с тем же контентом выполняется — повторите запрос"
      )
    }
    throw error
  }
}

export const newsCategoryLockKey = (categoryId: string): string =>
  `content:news-category:${categoryId}`

export const NAVIGATION_LOCK_KEY = "content:navigation-structure"

/** References only; rendering is a storefront concern, never executable CMS markup. */
export async function assertRegisteredForms(scope: { resolve<T>(key: string): T }, slugs: unknown): Promise<void> {
  if (slugs === undefined) return
  const requested = slugs as string[]
  if (!requested.length) return
  const forms = scope.resolve<import("../../../modules/forms/service").default>("forms")
  const rows = await forms.listStoreForms({ slug: requested }, { take: 100, select: ["id", "slug"] })
  if (rows.length !== requested.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Можно вставлять только зарегистрированные формы")
}
