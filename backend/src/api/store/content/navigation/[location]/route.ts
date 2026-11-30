import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { NavigationLocations } from "../../../../../modules/content"
import {
  projectNavigationTree,
  resolveContentService,
} from "../../utils"
import type { StoreSiteNavigation } from "../../../../../types/content-api"

/**
 * GET /store/content/navigation/:location — дерево меню (header|footer).
 *
 * Только видимые пункты (is_visible=true), вложенность ≤ 1, сортировка
 * (sort_order, id). Ответ — DTO SiteNavigation контракта витрины:
 * { location, items: [{ label, url, children? }] } — без id, parent_id
 * и служебных полей. Неизвестное расположение — 400 (набор закрыт).
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreSiteNavigation>
): Promise<void> {
  const location = req.params.location
  if (!NavigationLocations.includes(location as (typeof NavigationLocations)[number])) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Расположение меню должно быть одним из: ${NavigationLocations.join(", ")}`
    )
  }

  const service = resolveContentService(req.scope)
  const tree = (await service.listNavigation(location, {
    visibleOnly: true,
  })) as Array<Record<string, unknown>>

  res.json({
    location: location as StoreSiteNavigation["location"],
    items: projectNavigationTree(tree),
  })
}
