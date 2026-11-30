import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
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
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreHomeContent>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)

  const home = (await service.getHome()) as Record<string, unknown> | null
  if (home === null) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Контент главной страницы не задан")
  }

  res.json(await projectHome(fileModule, home))
}
