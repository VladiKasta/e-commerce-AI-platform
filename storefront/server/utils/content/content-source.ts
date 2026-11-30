/**
 * Единый контракт источников информационного контента (этап 7.8).
 *
 * Контракт описывает «как витрина получает контент», не привязываясь к
 * формату хранения: LocalContentSource (Markdown/JSON в репозитории витрины,
 * этап 7.2) и MedusaContentSource (Store API `/store/content/*` Content Module,
 * этапы 7.4–7.5) реализуют один интерфейс и возвращают одни и те же DTO
 * (`#shared/types/content`). Composable `useContent()` (этап 9) и страницы
 * витрины (этап 10) работают только с этим контрактом.
 *
 * Согласованная семантика (решение №47, этапы 7.2/7.5/7.8):
 *
 * - **Отсутствующий материал** (`getPage`/`getNewsArticle`/`getHomeContent`/
 *   `getSiteSettings`/`getNavigation` по несуществующему или неопубликованному
 *   slug) — `null` (404-семантика этапа 9). Черновик, снятый с публикации,
 *   удаленный и несуществующий материал неотличимы.
 * - **Пустой список** — легальное состояние: `items: []` с корректным `total`.
 * - **Ошибки источника** — типизированная ошибка `ContentSourceError`, а НЕ
 *   `null`: ошибка источника никогда не превращается в ложный 404. Витрина
 *   решает по `kind`, отвечать ли 503 `content_unavailable` (обязательный
 *   контент) или деградировать (необязательные блоки).
 * - **Пагинация и фильтры** нормализуются источником: `limit` 1–100
 *   (по умолчанию 10), `offset ≥ 0`; некорректные значения заменяются
 *   значениями по умолчанию.
 *
 * Server-only: реализация контракта использует серверные адреса и `node:fs`;
 * в клиентский код не импортируется.
 */

import type {
  Banner,
  ContentPage,
  HomeContent,
  NewsArticle,
  NewsCategory,
  PaginatedContent,
  SiteNavigation,
  SiteSettings,
} from "#shared/types/content"

// ── Параметры методов (переиспользуются обоими источниками) ──────────────────

export interface ContentListParams {
  limit?: number
  offset?: number
}

export interface NewsListParams extends ContentListParams {
  /** Slug категории (фильтр); некорректный slug → пустой результат. */
  category?: string
}

export interface BannerListParams {
  /** Слот показа; отсутствует → активные баннеры всех слотов. */
  placement?: string
}

export type NavigationLocation = SiteNavigation["location"]

// ── Типизированные ошибки источника ──────────────────────────────────────────

export type ContentSourceErrorKind =
  /** Источник недоступен: сеть, 5xx — витрина отвечает 503. */
  | "unavailable"
  /** Источник не ответил за таймаут — витрина отвечает 503. */
  | "timeout"
  /** Источник ответил некорректным телом (не по контракту DTO). */
  | "invalid_response"
  /** Источник отклонил запрос (400) — ошибка на нашей стороне, не «нет материала». */
  | "invalid_request"
  /** Ошибка конфигурации источника (CONTENT_SOURCE, ключи, адреса). */
  | "configuration"

export interface ContentSourceErrorOptions {
  cause?: unknown
}

/**
 * Ошибка источника контента. `null` и `ContentSourceError` — разные исхода:
 * `null` = материала нет (404), ошибка = источник не смог ответить.
 */
export class ContentSourceError extends Error {
  readonly kind: ContentSourceErrorKind

  constructor(kind: ContentSourceErrorKind, message: string, options: ContentSourceErrorOptions = {}) {
    super(message, { cause: options.cause })
    this.name = "ContentSourceError"
    this.kind = kind
  }
}

// ── Контракт ────────────────────────────────────────────────────────────────

/**
 * Источник информационного контента витрины. Методы и семантика совпадают
 * для локального (7.2) и Medusa (7.8) источников; расширение контракта —
 * только аддитивно через PROGRESS.md.
 */
export interface ContentSource {
  /** Идентификатор источника для диагностики («local» | «medusa»). */
  readonly kind: "local" | "medusa"

  /** Страница по slug; `null` — нет страницы, черновик или некорректный slug. */
  getPage(slug: string): Promise<ContentPage | null>

  listPages(params?: ContentListParams): Promise<PaginatedContent<ContentPage>>

  /** Новость по slug; `null` — нет новости, черновик или некорректный slug. */
  getNewsArticle(slug: string): Promise<NewsArticle | null>

  listNews(params?: NewsListParams): Promise<PaginatedContent<NewsArticle>>

  /** Публичный рубрикатор: только видимые категории. */
  listNewsCategories(): Promise<NewsCategory[]>

  /** Активные по расписанию баннеры (сортировка sortOrder ASC, slug ASC). */
  getBanners(params?: BannerListParams): Promise<Banner[]>

  /** Контент главной; `null` — не настроен. */
  getHomeContent(): Promise<HomeContent | null>

  /**
   * Меню навигации; `null` — меню не настроено (у локального источника —
   * файла нет, у Medusa — контент еще не сохранялся). Пустой `items` —
   * меню настроено, но не содержит видимых пунктов.
   */
  getNavigation(location: NavigationLocation): Promise<SiteNavigation | null>

  /** Глобальные настройки сайта; `null` — не настроены. */
  getSiteSettings(): Promise<SiteSettings | null>
}
