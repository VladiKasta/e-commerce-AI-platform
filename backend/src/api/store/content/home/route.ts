import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { cachedResponse, contentCacheKeys, contentCacheTtlSeconds } from "../cache"
import {
  projectHome,
  resolveFileModule,
  resolveContentService,
} from "../utils"
import type { StoreHomeContent } from "../../../../types/content-api"

/**
 * GET /store/content/home — контент главной страницы (singleton).
 *
 * Контент главной всегда публичен (черновиков у singleton нет — решение
 * №47). До первого сохранения — 404 (адаптер 7.8 трактует как null,
 * семантика отсутствия home.json в локальном источнике). Ответ — DTO
 * HomeContent: hero с изображением по URL, блоки text|image|link.
 *
 * Кеш (7.8): singleton читается на каждом рендере главной; инвалидация —
 * подписчик content-events по событию content.content-home.*.
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreHomeContent>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)

  // Кеш (7.8): singleton читается на каждом рендере главной; инвалидация —
  // событие content.content-home.*. До первого сохранения 404 не кешируется.
  const home = await cachedResponse(
    req.scope,
    contentCacheKeys.home,
    contentCacheTtlSeconds(),
    async () => {
      const row = (await service.getHome()) as Record<string, unknown> | null
      if (row === null) {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "Контент главной страницы не задан")
      }
      return projectHome(fileModule, row)
    }
  )

  res.json(home)
}
