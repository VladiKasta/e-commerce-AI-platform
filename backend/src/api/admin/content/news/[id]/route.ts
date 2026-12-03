import { writeContentUrl } from "../../../../../utils/url-redirects"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpdateContentNewsType } from "../../validators"
import {
  assertFilesExist,
  assertRegisteredForms,
  newsCategoryLockKey,
  newsFileIds,
  resolveContentService,
  unwrapRecord,
  withContentLock,
  type ContentNewsRow,
} from "../../utils"
import type {
  AdminContentNewsDeleteResponse,
  AdminContentNewsResponse,
} from "../../../../../types/content-api"

/**
 * GET /admin/content/news/:id — новость по ID.
 *
 * POST /admin/content/news/:id — редактирование (частичное). Перенос в
 * категорию сериализуется advisory-локом против конкурентного удаления
 * этой категории.
 *
 * DELETE /admin/content/news/:id — soft delete.
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentNewsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const news = await service.retrieveContentNews(req.params.id)
  res.json({ content_news: news })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpdateContentNewsType>,
  res: MedusaResponse<AdminContentNewsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  const body = req.validatedBody as Record<string, unknown>

  await service.retrieveContentNews(id)
  await assertRegisteredForms(req.scope, (body as Record<string, unknown>).form_slugs)
  await assertFilesExist(req.scope, newsFileIds(body), "Новость")

  const update = async () => writeContentUrl(req.scope, "news", body.slug, id, async () => unwrapRecord<ContentNewsRow>(await service.updateNews(id, body)))

  const news = unwrapRecord<ContentNewsRow>(
    typeof body.category_id === "string"
      ? await withContentLock(req.scope, newsCategoryLockKey(body.category_id), update)
      : await update()
  )
  res.json({ content_news: news })
}

export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentNewsDeleteResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  await service.retrieveContentNews(id)
  await service.deleteContentNews(id)
  res.json({ id, object: "content_news", deleted: true })
}
