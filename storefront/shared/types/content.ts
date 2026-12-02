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
 * SEO-метаданные контентной записи. Единый тип SEO для локального
 * источника и Content Module Medusa (этап 7.5), выровненный с будущим
 * `metadata.seo` Medusa (этап 8): Medusa-модуль хранит OG-изображение
 * как file_id+alt и резолвится в `ogImage` публичным Store API.
 * Все поля опциональны: витрина наследует глобальные SEO-шаблоны (этап 9).
 */
export interface ContentSeo {
  metaTitle?: string
  metaDescription?: string
  /** Пользовательский H1 (Content Module, этап 7.4/7.5). */
  h1?: string
  ogImage?: ContentMedia
  canonicalUrl?: string
  robotsIndex?: boolean
  robotsFollow?: boolean
}

/**
 * Коммерческий SEO (этап 8.4): ContentSeo + SEO-текст товаров/категорий/
 * коллекций. Источник — `metadata.seo` Medusa, публичная выдача — через
 * allowlist-маршруты GET /store/{products|product-categories|collections}/
 * :handle/seo (документация — docs/api.md, этапы 8.4/9).
 *
 * `seoText` — Markdown (диалект 7.6; рендер — ТОЛЬКО конвейер
 * renderMarkdown/sanitize-html, сырой HTML в v-html не передается);
 * `seoTextPosition` сервер материализует: отсутствие значения означает
 * "after" (после основного содержимого).
 */
export interface CommerceSeo extends ContentSeo {
  seoText?: string
  seoTextPosition?: "before" | "after"
}

/** Информационная страница (например, «О компании», «Доставка»). */
export interface ContentPage {
  formSlugs?: string[]
  /** Уникальный slug kebab-case; адрес страницы витрины строится из него (этапы 9–10). */
  slug: string
  title: string
  /** Тело страницы в Markdown. Рендер — единый конвейер этапа 7.5/9 с санитизацией; в 7.2 HTML не рендерится. */
  body: string
  /**
   * Шаблон отображения (этап 7.9, решение №48): стабильный идентификатор
   * реестра (стартовые V1: default/sidebar/full-width/landing). Всегда
   * заполнен: отсутствие явного значения означает "default". Значение
   * может ссылаться на шаблон, удаленный из реестра/сборки — витрина
   * (этап 10) fallback-ит на default без изменения данных.
   */
  template: string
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
  formSlugs?: string[]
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
  /** Опциональное мобильное изображение (Content Module, этап 7.4). */
  mobileImage?: ContentMedia
  /** Текст поверх баннера (Content Module, этап 7.4). */
  text?: string
  /** http(s)-URL или путь от корня сайта (`/…`). */
  linkUrl?: string
  /** Подпись кнопки-ссылки (Content Module, этап 7.4). */
  linkLabel?: string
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
export type HomeBlockType = "text" | "image" | "link"

/** Текстовый блок главной. */
export interface HomeTextBlock {
  type: "text"
  heading?: string
  /** Markdown; контракт тот же, что у `ContentPage.body`. */
  text: string
}

/** Изображение-блок главной (Content Module, этап 7.4). */
export interface HomeImageBlock {
  type: "image"
  image: ContentMedia
  /** Опциональная ссылка поверх изображения. */
  url?: string
  caption?: string
}

/** Ссылочный блок главной, включая ссылки на категории/коллекции каталога (Content Module, этап 7.4). */
export interface HomeLinkBlock {
  type: "link"
  label: string
  url: string
  note?: string
}

/** Фиксированный блок главной (закрытый набор типов). */
export type HomeBlock = HomeTextBlock | HomeImageBlock | HomeLinkBlock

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
  blocks: HomeBlock[]
}

/** Пункт навигации (меню шапки/подвала; максимум один уровень вложенности). */
export interface NavItem {
  label: string
  /** http(s)-URL (внешняя ссылка) или путь от корня сайта (внутренняя). */
  url: string
  /** Подпункты (только у пунктов верхнего уровня). */
  children?: NavItem[]
}

/** Меню навигации сайта (Content Module, этап 7.4). */
export interface SiteNavigation {
  location: "header" | "footer"
  /** Упорядоченный список пунктов верхнего уровня. */
  items: NavItem[]
}

/** Публичные контакты из настроек сайта (презентационные поля, без секретов). */
export interface SiteContacts {
  phone?: string
  email?: string
  address?: string
}

/** Социальная сеть из настроек сайта. */
export interface SiteSocialLink {
  platform: string
  url: string
}

/**
 * Глобальные настройки сайта (Content Module, этап 7.4). Хранятся ТОЛЬКО
 * презентационные поля: отображаемое имя магазина витрина получает из
 * штатного Store Module Medusa (без дублирования), секреты исключены.
 */
export interface SiteSettings {
  logo?: ContentMedia
  favicon?: ContentMedia
  contacts?: SiteContacts
  /** График работы (презентационная строка). */
  hours?: string
  socials?: SiteSocialLink[]
  /** Юридическая информация — демонстрационные реквизиты, не секреты. */
  legal?: {
    legalName?: string
    legalAddress?: string
    inn?: string
    note?: string
  }
  /** Глобальные SEO-шаблоны (этапы 9–10 наследуют при отсутствии индивидуальных). */
  seo?: {
    metaTitleTemplate?: string
    metaDescription?: string
    ogImage?: ContentMedia
  }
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

/** Browser-safe ContentSource failures, preserved by the Nitro bridge. */
export type ContentErrorKind = "unavailable" | "timeout" | "invalid_response" | "invalid_request" | "configuration"
export interface ContentPageResponse { page: ContentPage | null; bodyHtml: string | null }
export interface ContentArticleResponse { article: NewsArticle | null; bodyHtml: string | null }
