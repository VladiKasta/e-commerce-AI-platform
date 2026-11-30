import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  resolveContentService,
  unwrapRecord,
  type ContentNewsRow,
} from "../../../utils"
import type { AdminContentNewsResponse } from "../../../../../../types/content-api"

/**
 * POST /admin/content/news/:id/unpublish — снятие с публикации (draft).
 * Новость немедленно исчезает из Store API; published_at сохраняется.
 */
export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentNewsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const news = unwrapRecord<ContentNewsRow>(
    await service.unpublishContentNews(req.params.id)
  )
  res.json({ content_news: news })
}
