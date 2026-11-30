/**
 * DTO контракта информационного контента (этап 7.2; решения №45/№46 в docs/PROGRESS.md).
 *
 * Типы описывают информационный контент витрины; их заполняет локальный источник
 * (Markdown/JSON в репозитории витрины) — единственный источник в V1: решение №46
 * отменило подключение внешней CMS. DTO не содержат специфичных для CMS структур,
 * служебных полей и форматов ответов конкретного API.
 *
 * Согласованность:
 * - `ContentSeo` выровнен с пространством `metadata.seo` товаров/категорий
 *   Medusa (этап 8): контент несет собственные SEO-поля того же формата,
 *   SEO коммерческих сущностей остается в Medusa и не дублируется.
 * - Серверный слой витрины поверх локального источника (контракт для
 *   `useContent()` этапа 9) фиксируется пересматриваемым подэтапом этапа 7
 *   поверх этих DTO (решение №46).
 */

/** Медиа-файл контента. В локальном режиме `url` — путь от корня витрины (`/content/**`). */
export interface ContentMedia {
  /** http(s)-URL или путь от корня сайта (`/…`). */
  url: string
  /** Альтернативный текст. Обязателен на уровне схемы источника. */
  alt: string
  width?: number
  height?: number
}

/**
 * SEO-метаданные контентной записи. Имена полей выровнены с `metadata.seo` этапа 8.
 * Все поля опциональны: витрина наследует глобальные SEO-шаблоны (этап 9).
 */
export interface ContentSeo {
  metaTitle?: string
  metaDescription?: string
  ogImage?: ContentMedia
  canonicalUrl?: string
  robotsIndex?: boolean
  robotsFollow?: boolean
}

/** Информационная страница (например, «О компании», «Доставка»). */
export interface ContentPage {
  /** Уникальный slug kebab-case; адрес страницы витрины строится из него (этапы 9–10). */
  slug: string
  title: string
  /** Тело страницы в Markdown. Рендер — единый конвейер этапа 7.5/9 с санитизацией; в 7.2 HTML не рендерится. */
  body: string
  seo?: ContentSeo
  /** ISO 8601 UTC (`2026-11-24T00:00:00.000Z`). */
  publishedAt: string
  /** ISO 8601 UTC; у локального источника по умолчанию равна `publishedAt`. */
  updatedAt: string
}

/** Категория (рубрика) новостей. */
export interface NewsCategory {
  slug: string
  title: string
}

/** Новость/статья. */
export interface NewsArticle {
  slug: string
  title: string
  /** Краткий анонс для списков; если отсутствует, витрина использует начало `body` (этап 9). */
  excerpt?: string
  /** Markdown; контракт тот же, что у `ContentPage.body`. */
  body: string
  cover?: ContentMedia
  /** Рубрика, разрешенная источником; null/undefined — нерубрицированная новость. */
  category?: NewsCategory
  seo?: ContentSeo
  /** ISO 8601 UTC. */
  publishedAt: string
  /** ISO 8601 UTC; у локального источника по умолчанию равна `publishedAt`. */
  updatedAt: string
}

/** Баннер с фиксированным размещением и расписанием показа. */
export interface Banner {
  slug: string
  title?: string
  image: ContentMedia
  /** http(s)-URL или путь от корня сайта (`/…`). */
  linkUrl?: string
  /** Слот витрины (kebab-case, например `home-top`); набор слотов фиксирует витрина (этапы 9–10). */
  placement: string
  /** Порядок внутри слота (по возрастанию); по умолчанию 0. */
  sortOrder?: number
  /** ISO 8601 UTC, включительно; отсутствует — не ограничено. */
  activeFrom?: string
  /** ISO 8601 UTC, включительно; отсутствует — не ограничено. */
  activeTo?: string
}

/** Типы фиксированных блоков главной. Набор закрыт: визуальный конструктор исключен (решение №45). */
export type HomeBlockType = "text"

/** Текстовый блок главной. */
export interface HomeTextBlock {
  type: HomeBlockType
  heading?: string
  /** Markdown; контракт тот же, что у `ContentPage.body`. */
  text: string
}

/** Первый экран главной страницы. Все поля опциональны. */
export interface HomeHero {
  title?: string
  subtitle?: string
  image?: ContentMedia
  /** http(s)-URL или путь от корня сайта (`/…`). */
  ctaUrl?: string
  ctaLabel?: string
}

/** Контент главной страницы: hero + фиксированные блоки. */
export interface HomeContent {
  hero?: HomeHero
  /** Может быть пустым: главная без дополнительных блоков. */
  blocks: HomeTextBlock[]
}

/** Страница списка контента с серверной пагинацией. */
export interface PaginatedContent<T> {
  items: T[]
  /** Всего опубликованных записей по фильтру (без учета пагинации). */
  total: number
  /** Примененные limit/offset (нормализованные сервером). */
  limit: number
  offset: number
}
