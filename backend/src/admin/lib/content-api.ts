/**
 * Типы и API-клиент Admin API Content Module для расширений Medusa Admin
 * (этап 7.7).
 *
 * Транспорт — общий lib/admin-fetch.ts (session cookie, тот же origin);
 * контракты зеркалируют docs/api.md (маршруты 65–98) и строки моделей
 * модуля (snake_case, как их возвращает Admin API 7.5). Союзные типы
 * значений (статусы, placement, location) объявлены локально — бандл
 * админки не должен тянуть серверные модули.
 *
 * Редакторская семантика: publish/unpublish — отдельные маршруты;
 * published_at — редакционная дата, фиксируется первой публикацией
 * (интерфейс не позволяет изменить её у опубликованного материала).
 */

import { adminFetch } from "./admin-fetch"

export type ContentPublicationStatus = "draft" | "published"
export type BannerPlacement = "home-top"
export type NavigationLocation = "header" | "footer"

export const BANNER_PLACEMENTS: BannerPlacement[] = ["home-top"]
export const NAVIGATION_LOCATIONS: NavigationLocation[] = ["header", "footer"]

export const STATUS_LABELS: Record<ContentPublicationStatus, string> = {
  draft: "Черновик",
  published: "Опубликовано",
}

// ── Строки моделей (Admin API возвращает их как есть) ───────────────────────

import type { SeoJson } from "./content-form-utils"

export interface ContentPageRow {
  form_slugs?: string[] | null
  id: string
  slug: string
  title: string
  body: string
  status: ContentPublicationStatus
  published_at: string | null
  /** Шаблон отображения (7.9): идентификатор реестра page-templates.ts. */
  template: string
  seo: SeoJson | null
  created_at: string
  updated_at: string
}

export interface ContentNewsRow {
  form_slugs?: string[] | null
  id: string
  slug: string
  title: string
  excerpt: string | null
  body: string
  cover_file_id: string | null
  cover_alt: string | null
  category_id: string | null
  status: ContentPublicationStatus
  published_at: string | null
  seo: SeoJson | null
  created_at: string
  updated_at: string
}

export interface NewsCategoryRow {
  id: string
  slug: string
  title: string
  description: string | null
  rank: number
  is_visible: boolean
  created_at: string
  updated_at: string
}

export interface BannerRow {
  id: string
  slug: string
  title: string | null
  image_file_id: string
  image_alt: string
  mobile_image_file_id: string | null
  mobile_image_alt: string | null
  text: string | null
  link_url: string | null
  link_label: string | null
  placement: BannerPlacement
  sort_order: number
  starts_at: string | null
  ends_at: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface HomeHeroJson {
  title?: string
  subtitle?: string
  imageFileId?: string
  imageAlt?: string
  ctaUrl?: string
  ctaLabel?: string
}

export type HomeBlockJson =
  | { type: "text"; heading?: string; text: string }
  | { type: "image"; imageFileId: string; imageAlt: string; url?: string; caption?: string }
  | { type: "link"; label: string; url: string; note?: string }

export interface ContentHomeRow {
  id: string
  hero: HomeHeroJson | null
  blocks: HomeBlockJson[] | null
  created_at: string
  updated_at: string
}

export interface NavigationItemRow {
  id: string
  location: NavigationLocation
  label: string
  url: string
  sort_order: number
  is_visible: boolean
  parent_id: string | null
  created_at: string
  updated_at: string
}

export interface SiteContactsJson {
  phone?: string
  email?: string
  address?: string
}

export interface SiteSocialJson {
  platform: string
  url: string
}

export interface SiteLegalJson {
  legalName?: string
  legalAddress?: string
  inn?: string
  note?: string
}

export interface SiteSeoDefaultsJson {
  metaTitleTemplate?: string
  metaDescription?: string
  ogFileId?: string
  ogFileAlt?: string
}

export interface SiteSettingsRow {
  id: string
  logo_file_id: string | null
  logo_alt: string | null
  favicon_file_id: string | null
  favicon_alt: string | null
  contacts: SiteContactsJson | null
  hours: string | null
  socials: SiteSocialJson[] | null
  legal: SiteLegalJson | null
  seo: SiteSeoDefaultsJson | null
  created_at: string
  updated_at: string
}

// ── Ответы списков (маршруты 65–88) ─────────────────────────────────────────

export interface ListParams {
  q?: string
  limit?: number
  offset?: number
}

export interface ContentPagesListResponse {
  content_pages: ContentPageRow[]
  count: number
  limit: number
  offset: number
}

export interface ContentNewsListResponse {
  content_news: ContentNewsRow[]
  count: number
  limit: number
  offset: number
}

export interface NewsCategoriesListResponse {
  news_categories: NewsCategoryRow[]
  count: number
  limit: number
  offset: number
}

export interface BannersListResponse {
  banners: BannerRow[]
  count: number
  limit: number
  offset: number
}

export interface NavigationItemsListResponse {
  navigation_items: NavigationItemRow[]
  count: number
  limit: number
  offset: number
}

export interface DeleteResponse {
  id: string
  object: string
  deleted: boolean
}

// ── Реестр шаблонов страниц (этап 7.9; источник — page-templates.ts) ───────

export interface PageTemplateRow {
  id: string
  label: string
  description: string
}

export interface PageTemplatesListResponse {
  page_templates: PageTemplateRow[]
  count: number
}

// ── Клиент ───────────────────────────────────────────────────────────────────

type Query = Record<string, string | number | boolean | undefined>

function toQuery(params: Query): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value))
    }
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ""
}

export const contentApi = {
  // Реестр шаблонов страниц (маршрут 99, read-only; 7.9)
  pageTemplates: {
    list: () => adminFetch<PageTemplatesListResponse>("/admin/content/page-templates"),
  },

  // Информационные страницы (маршруты 65–70)
  pages: {
    list: (params: ListParams & { status?: ContentPublicationStatus }) =>
      adminFetch<ContentPagesListResponse>(
        `/admin/content/pages${toQuery({ ...params })}`
      ),
    retrieve: (id: string) =>
      adminFetch<{ content_page: ContentPageRow }>(`/admin/content/pages/${id}`),
    create: (body: Record<string, unknown>) =>
      adminFetch<{ content_page: ContentPageRow }>(`/admin/content/pages`, {
        method: "POST",
        body,
      }),
    update: (id: string, body: Record<string, unknown>) =>
      adminFetch<{ content_page: ContentPageRow }>(`/admin/content/pages/${id}`, {
        method: "POST",
        body,
      }),
    remove: (id: string) =>
      adminFetch<DeleteResponse>(`/admin/content/pages/${id}`, { method: "DELETE" }),
    publish: (id: string) =>
      adminFetch<{ content_page: ContentPageRow }>(`/admin/content/pages/${id}/publish`, {
        method: "POST",
        body: {},
      }),
    unpublish: (id: string) =>
      adminFetch<{ content_page: ContentPageRow }>(`/admin/content/pages/${id}/unpublish`, {
        method: "POST",
        body: {},
      }),
  },

  // Новости (маршруты 71–76)
  news: {
    list: (
      params: ListParams & {
        status?: ContentPublicationStatus
        category_id?: string
      }
    ) =>
      adminFetch<ContentNewsListResponse>(`/admin/content/news${toQuery({ ...params })}`),
    retrieve: (id: string) =>
      adminFetch<{ content_news: ContentNewsRow }>(`/admin/content/news/${id}`),
    create: (body: Record<string, unknown>) =>
      adminFetch<{ content_news: ContentNewsRow }>(`/admin/content/news`, {
        method: "POST",
        body,
      }),
    update: (id: string, body: Record<string, unknown>) =>
      adminFetch<{ content_news: ContentNewsRow }>(`/admin/content/news/${id}`, {
        method: "POST",
        body,
      }),
    remove: (id: string) =>
      adminFetch<DeleteResponse>(`/admin/content/news/${id}`, { method: "DELETE" }),
    publish: (id: string) =>
      adminFetch<{ content_news: ContentNewsRow }>(`/admin/content/news/${id}/publish`, {
        method: "POST",
        body: {},
      }),
    unpublish: (id: string) =>
      adminFetch<{ content_news: ContentNewsRow }>(`/admin/content/news/${id}/unpublish`, {
        method: "POST",
        body: {},
      }),
  },

  // Категории новостей (маршруты 77–79)
  newsCategories: {
    list: (params: ListParams = {}) =>
      adminFetch<NewsCategoriesListResponse>(
        `/admin/content/news-categories${toQuery({ limit: 100, ...params })}`
      ),
    create: (body: Record<string, unknown>) =>
      adminFetch<{ news_category: NewsCategoryRow }>(`/admin/content/news-categories`, {
        method: "POST",
        body,
      }),
    update: (id: string, body: Record<string, unknown>) =>
      adminFetch<{ news_category: NewsCategoryRow }>(`/admin/content/news-categories/${id}`, {
        method: "POST",
        body,
      }),
    remove: (id: string) =>
      adminFetch<DeleteResponse>(`/admin/content/news-categories/${id}`, {
        method: "DELETE",
      }),
  },

  // Баннеры (маршруты 80–82)
  banners: {
    list: (
      params: ListParams & { placement?: BannerPlacement; is_active?: boolean }
    ) => adminFetch<BannersListResponse>(`/admin/content/banners${toQuery({ ...params })}`),
    retrieve: (id: string) => adminFetch<{ banner: BannerRow }>(`/admin/content/banners/${id}`),
    create: (body: Record<string, unknown>) =>
      adminFetch<{ banner: BannerRow }>(`/admin/content/banners`, {
        method: "POST",
        body,
      }),
    update: (id: string, body: Record<string, unknown>) =>
      adminFetch<{ banner: BannerRow }>(`/admin/content/banners/${id}`, {
        method: "POST",
        body,
      }),
    remove: (id: string) =>
      adminFetch<DeleteResponse>(`/admin/content/banners/${id}`, { method: "DELETE" }),
  },

  // Главная страница (маршруты 83–84, singleton upsert)
  home: {
    retrieve: () => adminFetch<{ home: ContentHomeRow | null }>(`/admin/content/home`),
    save: (body: Record<string, unknown>) =>
      adminFetch<{ home: ContentHomeRow }>(`/admin/content/home`, {
        method: "POST",
        body,
      }),
  },

  // Навигация (маршруты 85–88)
  navigation: {
    list: (params: ListParams & { location?: NavigationLocation } = {}) =>
      adminFetch<NavigationItemsListResponse>(
        `/admin/content/navigation${toQuery({ limit: 100, ...params })}`
      ),
    create: (body: Record<string, unknown>) =>
      adminFetch<{ navigation_item: NavigationItemRow }>(`/admin/content/navigation`, {
        method: "POST",
        body,
      }),
    update: (id: string, body: Record<string, unknown>) =>
      adminFetch<{ navigation_item: NavigationItemRow }>(`/admin/content/navigation/${id}`, {
        method: "POST",
        body,
      }),
    remove: (id: string) =>
      adminFetch<DeleteResponse>(`/admin/content/navigation/${id}`, { method: "DELETE" }),
  },

  // Настройки сайта (маршруты 89–90, singleton upsert)
  siteSettings: {
    retrieve: () =>
      adminFetch<{ site_settings: SiteSettingsRow | null }>(`/admin/content/site-settings`),
    save: (body: Record<string, unknown>) =>
      adminFetch<{ site_settings: SiteSettingsRow }>(`/admin/content/site-settings`, {
        method: "POST",
        body,
      }),
  },

  // Штатный Upload API: URL загруженного файла (preview в формах)
  files: {
    retrieve: (id: string) =>
      adminFetch<{ file: { id: string; url: string } }>(`/admin/uploads/${id}`),
  },

  // Штатный Store Module: отображаемое имя магазина (не дублируется в контенте)
  store: {
    retrieve: () =>
      adminFetch<{ stores: Array<{ id: string; name: string }> }>(`/admin/stores`),
  },
}

/** URL файла File Module по id (для preview существующих изображений в формах). */
export async function fetchFileUrl(fileId: string): Promise<string> {
  const { file } = await contentApi.files.retrieve(fileId)
  return file.url
}

/**
 * Существующая медиа-ссылка модели (file_id + alt) → значение MediaField;
 * URL резолвится через штатный GET /admin/uploads/:id. Отсутствующий файл →
 * null (та же деградация, что у Store API 7.5): поле показывается пустым,
 * сохранение формы уберет битую ссылку.
 */
export async function resolveMediaValue(
  fileId: string | null | undefined,
  alt: string | null | undefined
): Promise<{ fileId: string; url: string; alt: string } | null> {
  if (!fileId || !alt) {
    return null
  }
  const url = await fetchFileUrl(fileId).catch(() => "")
  if (url === "") {
    return null
  }
  return { fileId, url, alt }
}
