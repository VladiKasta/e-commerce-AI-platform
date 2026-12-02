/**
 * Контракты HTTP API Content Module (этап 7.5).
 *
 * Публичные (Store) DTO зеркалируют контракт витрины
 * storefront/shared/types/content.ts (camelCase, медиа разрешены в URL,
 * без внутренних file_id): аддитивные расширения этапа 7.4 сделали оба
 * источника совместимыми. Объявления типов дублируются сознательно:
 * backend и storefront — независимые пакеты (тот же паттерн, что
 * types/order-tracking.ts).
 *
 * Admin-ответы возвращают записи моделей как есть (это редактируемые
 * сущности; file_id — штатная ссылка на File Module, URL администратор
 * получает через GET /admin/uploads/:id).
 */

import type {
  ContentPageRow,
  ContentNewsRow,
  NewsCategoryRow,
  BannerRow,
  ContentHomeRow,
  NavigationItemRow,
  SiteSettingsRow,
} from "../api/admin/content/utils"

// ── Admin API ───────────────────────────────────────────────────────────────

export type AdminContentPageResponse = { content_page: ContentPageRow }
export type AdminContentPagesListResponse = {
  content_pages: ContentPageRow[]
  count: number
  limit: number
  offset: number
}
export type AdminContentPageDeleteResponse = {
  id: string
  object: "content_page"
  deleted: boolean
}

export type AdminContentNewsResponse = { content_news: ContentNewsRow }
export type AdminContentNewsListResponse = {
  content_news: ContentNewsRow[]
  count: number
  limit: number
  offset: number
}
export type AdminContentNewsDeleteResponse = {
  id: string
  object: "content_news"
  deleted: boolean
}

export type AdminNewsCategoryResponse = { news_category: NewsCategoryRow }
export type AdminNewsCategoriesListResponse = {
  news_categories: NewsCategoryRow[]
  count: number
  limit: number
  offset: number
}
export type AdminNewsCategoryDeleteResponse = {
  id: string
  object: "news_category"
  deleted: boolean
}

export type AdminBannerResponse = { banner: BannerRow }
export type AdminBannersListResponse = {
  banners: BannerRow[]
  count: number
  limit: number
  offset: number
}
export type AdminBannerDeleteResponse = {
  id: string
  object: "banner"
  deleted: boolean
}

export type AdminContentHomeResponse = { home: ContentHomeRow | null }
export type AdminNavigationItemResponse = { navigation_item: NavigationItemRow }
export type AdminNavigationItemsListResponse = {
  navigation_items: NavigationItemRow[]
  count: number
  limit: number
  offset: number
}
export type AdminNavigationItemDeleteResponse = {
  id: string
  object: "navigation_item"
  deleted: boolean
}
export type AdminSiteSettingsResponse = { site_settings: SiteSettingsRow | null }

// ── Реестр шаблоны страниц (этап 7.9; источник — modules/content/page-templates.ts) ──

export type AdminPageTemplate = {
  id: string
  label: string
  description: string
}

export type AdminPageTemplatesListResponse = {
  page_templates: AdminPageTemplate[]
  count: number
}

// ── Store API: публичные DTO (контракт storefront/shared/types/content.ts) ──

export type StoreContentMedia = {
  url: string
  alt: string
}

export type StoreContentSeo = {
  metaTitle?: string
  metaDescription?: string
  h1?: string
  canonicalUrl?: string
  robotsIndex?: boolean
  robotsFollow?: boolean
  ogImage?: StoreContentMedia
}

/**
 * Коммерческий SEO (этап 8.4): StoreContentSeo + SEO-текст. Публичная
 * проекция `metadata.seo` товаров/категорий/коллекций через allowlist-маршруты
 * GET /store/{products|product-categories|collections}/:handle/seo.
 * `seoText` — Markdown (рендер — единственный конвейер 7.6 на витрине);
 * `seoTextPosition` материализуется серверно: отсутствие значения в
 * хранилище означает "after".
 */
export type StoreCommerceSeo = StoreContentSeo & {
  seoText?: string
  seoTextPosition?: "before" | "after"
}

/** Ответ allowlist-маршрутов SEO: сущность доступна, индивидуального SEO нет — `seo: null` (fallback — витрина). */
export type StoreCommerceSeoResponse = {
  seo: StoreCommerceSeo | null
}

export type StoreContentPage = {
  formSlugs?: string[]
  slug: string
  title: string
  body: string
  /**
   * Шаблон отображения (этап 7.9): стабильный идентификатор реестра
   * page-templates.ts. Может ссылаться на шаблон, удаленный из реестра, —
   * витрина (этап 10) использует default как fallback, значение в БД
   * не перезаписывается.
   */
  template: string
  seo?: StoreContentSeo
  publishedAt: string
  updatedAt: string
}

export type StoreNewsCategory = {
  slug: string
  title: string
}

export type StoreNewsArticle = {
  formSlugs?: string[]
  slug: string
  title: string
  excerpt?: string
  body: string
  cover?: StoreContentMedia
  /** Отсутствует у нерубрицированных новостей и новостей скрытой рубрики. */
  category?: StoreNewsCategory
  seo?: StoreContentSeo
  publishedAt: string
  updatedAt: string
}

export type StoreBanner = {
  slug: string
  title?: string
  image: StoreContentMedia
  mobileImage?: StoreContentMedia
  text?: string
  linkUrl?: string
  linkLabel?: string
  placement: string
  sortOrder?: number
  activeFrom?: string
  activeTo?: string
}

export type StoreHomeHero = {
  title?: string
  subtitle?: string
  image?: StoreContentMedia
  ctaUrl?: string
  ctaLabel?: string
}

export type StoreHomeBlock =
  | { type: "text"; heading?: string; text: string }
  | { type: "image"; image: StoreContentMedia; url?: string; caption?: string }
  | { type: "link"; label: string; url: string; note?: string }

export type StoreHomeContent = {
  hero?: StoreHomeHero
  blocks: StoreHomeBlock[]
}

export type StoreNavItem = {
  label: string
  url: string
  children?: StoreNavItem[]
}

export type StoreSiteNavigation = {
  location: "header" | "footer"
  items: StoreNavItem[]
}

export type StoreSiteSettings = {
  logo?: StoreContentMedia
  favicon?: StoreContentMedia
  contacts?: { phone?: string; email?: string; address?: string }
  hours?: string
  socials?: Array<{ platform: string; url: string }>
  legal?: {
    legalName?: string
    legalAddress?: string
    inn?: string
    note?: string
  }
  seo?: {
    metaTitleTemplate?: string
    metaDescription?: string
    ogImage?: StoreContentMedia
  }
}

export type StorePaginatedContent<T> = {
  items: T[]
  total: number
  limit: number
  offset: number
}

export type StoreContentPagesResponse = StorePaginatedContent<StoreContentPage>
export type StoreContentNewsResponse = StorePaginatedContent<StoreNewsArticle>
