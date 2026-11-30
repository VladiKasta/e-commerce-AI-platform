import { z } from "@medusajs/framework/zod"
import { BannerPlacements } from "../../../modules/content"

/**
 * Zod-схемы query Store API контента (этап 7.5).
 *
 * Схемы СТРОГИЕ: неизвестные query-параметры → 400. Фильтр публикации
 * НЕ параметризуется — статусы `draft`/`published` захардкожены в
 * обработчиках серверным фильтром, клиент не может их изменить.
 */

const limitSchema = z.coerce.number().int().min(1).max(100).default(10)
const offsetSchema = z.coerce.number().int().min(0).default(0)

/** GET /store/content/pages */
export const StoreListContentPagesParams = z
  .object({
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type StoreListContentPagesParamsType = z.infer<typeof StoreListContentPagesParams>

/** GET /store/content/news */
export const StoreListContentNewsParams = z
  .object({
    /** Slug рубрики (контракт локального источника 7.2). */
    category: z.string().max(128).optional(),
    limit: limitSchema,
    offset: offsetSchema,
  })
  .strict()

export type StoreListContentNewsParamsType = z.infer<typeof StoreListContentNewsParams>

/**
 * GET /store/content/banners — placement из закрытого набора слотов;
 * без параметра — активные баннеры всех слотов (контракт ContentSource 7.8,
 * семантика локального источника 7.2).
 */
export const StoreListBannersParams = z
  .object({
    placement: z.enum(BannerPlacements).optional(),
  })
  .strict()

export type StoreListBannersParamsType = z.infer<typeof StoreListBannersParams>
