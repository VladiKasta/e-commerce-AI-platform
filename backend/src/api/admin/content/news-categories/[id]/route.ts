import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpsertNewsCategoryType } from "../../validators"
import {
  newsCategoryLockKey,
  resolveContentService,
  unwrapRecord,
  withContentLock,
  type NewsCategoryRow,
} from "../../utils"
import type {
  AdminNewsCategoryDeleteResponse,
  AdminNewsCategoryResponse,
} from "../../../../../types/content-api"

/**
 * GET /admin/content/news-categories/:id — категория по ID.
 *
 * POST /admin/content/news-categories/:id — редактирование (частичное):
 * title/description/rank/is_visible/slug.
 *
 * DELETE /admin/content/news-categories/:id — удаление запрещено, пока в
 * категории есть новости в ЛЮБОМ статусе (черновики считаются) — 400
 * NOT_ALLOWED. Сама проверка+удаление сериализована advisory-локом
 * Locking Module против конкурентного создания/переноса новостей в эту
 * категорию (TOCTOU этапа 7.5: без локов между проверкой «категория
 * пуста» и soft delete проскакивает POST новости в неё).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminNewsCategoryResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const category = await service.retrieveNewsCategory(req.params.id)
  res.json({ news_category: category })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpsertNewsCategoryType>,
  res: MedusaResponse<AdminNewsCategoryResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const category = unwrapRecord<NewsCategoryRow>(
    await service.updateNewsCategory(
      req.params.id,
      req.validatedBody as Record<string, unknown>
    )
  )
  res.json({ news_category: category })
}

export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminNewsCategoryDeleteResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  await service.retrieveNewsCategory(id)
  await withContentLock(req.scope, newsCategoryLockKey(id), async () => {
    await service.deleteNewsCategory(id)
  })
  res.json({ id, object: "news_category", deleted: true })
}
