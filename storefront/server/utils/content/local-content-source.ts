/**
 * Локальный источник информационного контента (этап 7.2) — единственный
 * источник контента V1 (решение №46 в docs/PROGRESS.md отменило внешнюю CMS).
 *
 * Читает Markdown (frontmatter) и JSON из каталога контента витрины
 * (по умолчанию `storefront/content/`), валидирует каждую запись и публикует
 * только не-черновой контент. Никакой БД, сети и CMS-сервисов: источник
 * «всегда доступен»; некорректный файл — диагностика в лог и пропуск,
 * не падение витрины (решения №45/№46 в docs/PROGRESS.md).
 *
 * Методы сознательно совпадают с проектом серверного контракта витрины
 * (getPage/listPages/getNewsArticle/listNews/getBanners/getHomeContent;
 * фиксация контракта — пересматриваемый подэтап этапа 7, решение №46);
 * `listNewsCategories` — дополнение для рубрикатора витрины. Кеширование
 * и деградация — там же; здесь каждый вызов перечитывает файлы
 * (режим разработки, KISS).
 *
 * Server-only: модуль использует node:fs и не должен импортироваться клиентом.
 * Composable `useContent()` поверх контракта — этап 9.
 */

import { readdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import type { Dirent } from "node:fs"
import type {
  Banner,
  ContentPage,
  HomeContent,
  NewsArticle,
  NewsCategory,
  PaginatedContent,
} from "#shared/types/content"
import { parseMarkdown } from "./frontmatter"
import {
  ContentFileError,
  normalizeListParams,
  validateBanner,
  validateHomeContent,
  validateNewsArticle,
  validateNewsCategory,
  validatePage,
  type ContentRecord,
} from "./validate"

/** Каталоги коллекций внутри корневого каталога контента. */
const PAGES_DIR = "pages"
const NEWS_DIR = "news"
const NEWS_CATEGORIES_DIR = "news-categories"
const BANNERS_DIR = "banners"
const HOME_FILE = "home.json"

export interface LocalContentSourceOptions {
  /** Корневой каталог контента; по умолчанию `<cwd витрины>/content`. */
  contentDir?: string
  /** Часы для расписания баннеров; по умолчанию системные. Инъекция — для тестов. */
  now?: () => Date
  /** Приемник диагностик; по умолчанию `console.warn`. */
  logger?: { warn(message: string): void }
}

export interface ContentListParams {
  limit?: number
  offset?: number
}

export interface NewsListParams extends ContentListParams {
  /** Slug категории (фильтр); некорректный slug → пустой результат. */
  category?: string
}

export interface BannerListParams {
  /** Слот показа; некорректный slug → пустой результат. */
  placement?: string
}

export interface LocalContentSource {
  /** Страница по slug; `null` — нет страницы, черновик или некорректный slug. */
  getPage(slug: string): Promise<ContentPage | null>
  listPages(params?: ContentListParams): Promise<PaginatedContent<ContentPage>>
  /** Новость по slug; `null` — нет новости, черновик или некорректный slug. */
  getNewsArticle(slug: string): Promise<NewsArticle | null>
  listNews(params?: NewsListParams): Promise<PaginatedContent<NewsArticle>>
  listNewsCategories(): Promise<NewsCategory[]>
  /** Активные по расписанию баннеры (черновики исключены), отсортированные по слоту. */
  getBanners(params?: BannerListParams): Promise<Banner[]>
  /** Контент главной; `null` — файла нет или он некорректен. */
  getHomeContent(): Promise<HomeContent | null>
}

export function createLocalContentSource(options: LocalContentSourceOptions = {}): LocalContentSource {
  const contentDir = resolve(options.contentDir ?? join(process.cwd(), "content"))
  const now = options.now ?? (() => new Date())
  const warn = options.logger?.warn?.bind(options.logger) ?? console.warn

  function report(relPath: string, error: unknown): void {
    const message =
      error instanceof ContentFileError
        ? error.message
        : error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error)
    warn(`[content] ${relPath}: ${message} — файл пропущен`)
  }

  async function readDir(relDir: string): Promise<Dirent[] | null> {
    try {
      return await readdir(join(contentDir, relDir), { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
      throw error
    }
  }

  /**
   * Загружает коллекцию: только обычные файлы нужного расширения; файлы с
   * префиксом `_` игнорируются (служебные заметки); обход в порядке имен
   * детерминирован. Каждый файл валидируется независимо; черновики
   * исключаются целиком, дубли slug — первый файл побеждает, остальные
   * пропускаются с диагностикой.
   */
  async function loadCollection<T>(
    relDir: string,
    extension: ".md" | ".json",
    parseFile: (raw: string, relPath: string) => ContentRecord<T>
  ): Promise<T[]> {
    const entries = await readDir(relDir)
    if (entries === null) {
      warn(`[content] каталог ${relDir}/ не найден — коллекция пуста`)
      return []
    }
    const names = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(extension) && !entry.name.startsWith("_"))
      .map((entry) => entry.name)
      .sort()

    const slugOwners = new Map<string, string>()
    const records: T[] = []
    for (const name of names) {
      const relPath = `${relDir}/${name}`
      try {
        const raw = await readFile(join(contentDir, relDir, name), "utf8")
        const { record, slug, draft } = parseFile(raw, relPath)
        if (draft) continue
        const owner = slugOwners.get(slug)
        if (owner !== undefined) {
          warn(`[content] ${relPath}: дублирующийся slug "${slug}" (уже используется ${owner}) — файл пропущен`)
          continue
        }
        slugOwners.set(slug, relPath)
        records.push(record)
      } catch (error) {
        report(relPath, error)
      }
    }
    return records
  }

  async function loadPages(): Promise<ContentPage[]> {
    return loadCollection(PAGES_DIR, ".md", (raw, relPath) => {
      const { frontmatter, body } = parseMarkdown(raw, relPath)
      return validatePage(frontmatter, body, relPath)
    })
  }

  async function loadNewsCategories(): Promise<NewsCategory[]> {
    return loadCollection(NEWS_CATEGORIES_DIR, ".json", (raw, relPath) =>
      validateNewsCategory(JSON.parse(raw), relPath)
    )
  }

  async function loadNews(): Promise<NewsArticle[]> {
    // Категории читаются первыми: ссылка рубрики в frontmatter новости
    // проверяется по фактическому списку (битая ссылка — некорректный файл).
    const categories = await loadNewsCategories()
    return loadCollection(NEWS_DIR, ".md", (raw, relPath) => {
      const { frontmatter, body } = parseMarkdown(raw, relPath)
      return validateNewsArticle(frontmatter, body, categories, relPath)
    })
  }

  async function loadBanners(): Promise<Banner[]> {
    return loadCollection(BANNERS_DIR, ".json", (raw, relPath) =>
      validateBanner(JSON.parse(raw), relPath)
    )
  }

  // ── Сортировки (стабильные, с детерминированным tie-break по slug) ──

  function compareByPublishedDescSlugAsc(
    a: { slug: string; publishedAt: string },
    b: { slug: string; publishedAt: string }
  ): number {
    const byDate = Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
    if (byDate !== 0) return byDate
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0
  }

  function compareBanners(a: Banner, b: Banner): number {
    const byOrder = (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    if (byOrder !== 0) return byOrder
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0
  }

  /** Окно показа баннера включительно по обеим границам; UTC-сравнение. */
  function isWithinSchedule(banner: Banner, at: Date): boolean {
    const time = at.getTime()
    if (banner.activeFrom !== undefined && time < Date.parse(banner.activeFrom)) return false
    if (banner.activeTo !== undefined && time > Date.parse(banner.activeTo)) return false
    return true
  }

  function paginate<T>(items: T[], total: number, limit: number, offset: number): PaginatedContent<T> {
    return { items: items.slice(offset, offset + limit), total, limit, offset }
  }

  return {
    async getPage(slug) {
      if (!isValidPublicSlug(slug)) return null
      const pages = await loadPages()
      return pages.find((page) => page.slug === slug) ?? null
    },

    async listNews(params) {
      const { limit, offset } = normalizeListParams(params)
      const articles = (await loadNews()).sort(compareByPublishedDescSlugAsc)
      // Фильтрация по рубрике до пагинации: total — число записей рубрики.
      // Нерубрицированные новости попадают только в список без фильтра.
      const category = params?.category
      const filtered =
        category === undefined
          ? articles
          : isValidPublicSlug(category)
            ? articles.filter((article) => article.category?.slug === category)
            : []
      return paginate(filtered, filtered.length, limit, offset)
    },

    async getNewsArticle(slug) {
      if (!isValidPublicSlug(slug)) return null
      const articles = await loadNews()
      return articles.find((article) => article.slug === slug) ?? null
    },

    async listPages(params) {
      const { limit, offset } = normalizeListParams(params)
      const pages = (await loadPages()).sort(compareByPublishedDescSlugAsc)
      return paginate(pages, pages.length, limit, offset)
    },

    async listNewsCategories() {
      const categories = await loadNewsCategories()
      return categories.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    },

    async getBanners(params) {
      const placement = params?.placement
      const at = now()
      const banners = (await loadBanners())
        .filter((banner) => isWithinSchedule(banner, at))
        .sort(compareBanners)
      if (placement === undefined) return banners
      return isValidPublicSlug(placement) ? banners.filter((banner) => banner.placement === placement) : []
    },

    async getHomeContent() {
      let raw: string
      try {
        raw = await readFile(join(contentDir, HOME_FILE), "utf8")
      } catch (error) {
        // Отсутствие home.json — легальное состояние «контент главной не настроен».
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
        report(HOME_FILE, error)
        return null
      }
      try {
        return validateHomeContent(JSON.parse(raw), HOME_FILE)
      } catch (error) {
        report(HOME_FILE, error)
        return null
      }
    },
  }
}

/** Проверка slug API-вызова: защищает от path traversal и мусорных значений. */
function isValidPublicSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 128
}
