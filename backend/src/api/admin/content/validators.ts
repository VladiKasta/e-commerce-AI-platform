import { z } from "@medusajs/framework/zod"
import {
  BannerPlacements,
  ContentPublicationStatuses,
  NavigationLocations,
} from "../../../modules/content"

/**
 * Zod-схемы Admin API Content Module (этап 7.5).
 *
 * Схемы тел запросов ПЕРЕИСПОЛЬЗУЮТСЯ из модуля (7.4:
 * modules/content/utils/validation.ts — тот же контракт применяет сервис
 * при записи; двойная проверка одной и той же схемой — не дублирование
 * бизнес-логики, а штатный middleware-контур validateAndTransformBody,
 * как у ядра Medusa и модуля catalog-attributes).
 *
 * Схемы query строгие: неизвестные параметры отвергаются (400), набор
 * фильтров закрыт (произвольного конструктора запросов нет).
 */

const limitSchema = z.coerce.number().int().min(1).max(100).default(20)
const offsetSchema = z.coerce.number().int().min(0).default(0)

/** GET /admin/content/pages */
export const AdminListContentPagesParams = z
  .object({
    q: z.string().max(255).optional(),
    status: z.enum(ContentPublicationStatuses).optional(),
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type AdminListContentPagesParamsType = z.infer<typeof AdminListContentPagesParams>

/** GET /admin/content/news */
export const AdminListContentNewsParams = z
  .object({
    q: z.string().max(255).optional(),
    status: z.enum(ContentPublicationStatuses).optional(),
    category_id: z.string().min(1).optional(),
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type AdminListContentNewsParamsType = z.infer<typeof AdminListContentNewsParams>

/** GET /admin/content/news-categories */
export const AdminListNewsCategoriesParams = z
  .object({
    q: z.string().max(255).optional(),
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type AdminListNewsCategoriesParamsType = z.infer<typeof AdminListNewsCategoriesParams>

/** GET /admin/content/banners */
export const AdminListBannersParams = z
  .object({
    q: z.string().max(255).optional(),
    placement: z.enum(BannerPlacements).optional(),
    is_active: z.coerce.boolean().optional(),
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type AdminListBannersParamsType = z.infer<typeof AdminListBannersParams>

/** GET /admin/content/navigation */
export const AdminListNavigationItemsParams = z
  .object({
    location: z.enum(NavigationLocations).optional(),
    parent_id: z.string().min(1).nullable().optional(),
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type AdminListNavigationItemsParamsType = z.infer<typeof AdminListNavigationItemsParams>

// ── Тела запросов: схемы модуля (единственный контракт записи) ─────────────

import {
  contentHomeSchema,
  createBannerSchema,
  createContentNewsSchema,
  createContentPageSchema,
  navigationItemSchema,
  newsCategorySchema,
  siteSettingsSchema,
  updateBannerSchema,
  updateContentNewsSchema,
  updateContentPageSchema,
  updateNavigationItemSchema,
} from "../../../modules/content"

export const AdminCreateContentPage = createContentPageSchema
export const AdminUpdateContentPage = updateContentPageSchema
export const AdminCreateContentNews = createContentNewsSchema
export const AdminUpdateContentNews = updateContentNewsSchema
export const AdminUpsertNewsCategory = newsCategorySchema
export const AdminCreateBanner = createBannerSchema
export const AdminUpdateBanner = updateBannerSchema
export const AdminUpsertHome = contentHomeSchema
export const AdminCreateNavigationItem = navigationItemSchema
export const AdminUpdateNavigationItem = updateNavigationItemSchema
export const AdminUpsertSiteSettings = siteSettingsSchema

export type AdminCreateContentPageType = z.infer<typeof AdminCreateContentPage>
export type AdminUpdateContentPageType = z.infer<typeof AdminUpdateContentPage>
export type AdminCreateContentNewsType = z.infer<typeof AdminCreateContentNews>
export type AdminUpdateContentNewsType = z.infer<typeof AdminUpdateContentNews>
export type AdminUpsertNewsCategoryType = z.infer<typeof AdminUpsertNewsCategory>
export type AdminCreateBannerType = z.infer<typeof AdminCreateBanner>
export type AdminUpdateBannerType = z.infer<typeof AdminUpdateBanner>
export type AdminUpsertHomeType = z.infer<typeof AdminUpsertHome>
export type AdminCreateNavigationItemType = z.infer<typeof AdminCreateNavigationItem>
export type AdminUpdateNavigationItemType = z.infer<typeof AdminUpdateNavigationItem>
export type AdminUpsertSiteSettingsType = z.infer<typeof AdminUpsertSiteSettings>
