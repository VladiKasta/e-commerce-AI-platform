import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  resolveContentService,
  unwrapRecord,
  type ContentPageRow,
} from "../../../utils"
import type { AdminContentPageResponse } from "../../../../../../types/content-api"

/**
 * POST /admin/content/pages/:id/unpublish — снятие страницы с публикации
 * (статус draft). Страница немедленно исчезает из Store API (черновики
 * исключаются серверно). published_at НЕ сбрасывается: повторная
 * публикация сохранит исходную дату первой публикации.
 */
export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentPageResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const page = unwrapRecord<ContentPageRow>(
    await service.unpublishContentPage(req.params.id)
  )
  res.json({ content_page: page })
}
