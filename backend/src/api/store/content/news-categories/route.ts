import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { resolveContentService } from "../utils"
import type { StoreNewsCategory } from "../../../../types/content-api"

/**
 * GET /store/content/news-categories — публичный рубрикатор.
 *
 * Только видимые категории (is_visible=true — скрытые не выводятся,
 * решение №47); сортировка rank ASC, slug ASC. DTO — NewsCategory
 * контракта витрины (slug, title) — без id и служебных полей.
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreNewsCategory[]>
): Promise<void> {
  const service = resolveContentService(req.scope)

  const rows = (await service.listNewsCategories({
    is_visible: true,
  } as never)) as Array<{ slug: string; title: string; rank: number }>

  const sorted = rows.sort(
    (a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.slug.localeCompare(b.slug)
  )

  res.json(sorted.map((row) => ({ slug: row.slug, title: row.title })))
}
