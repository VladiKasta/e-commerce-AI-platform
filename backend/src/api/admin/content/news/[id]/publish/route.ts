import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  resolveContentService,
  unwrapRecord,
  type ContentNewsRow,
} from "../../../utils"
import type { AdminContentNewsResponse } from "../../../../../../types/content-api"

/**
 * POST /admin/content/news/:id/publish — публикация новости.
 * published_at фиксируется первой публикацией; повторная публикация —
 * no-op с исходной датой.
 */
export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentNewsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const news = unwrapRecord<ContentNewsRow>(
    await service.publishContentNews(req.params.id)
  )
  res.json({ content_news: news })
}
