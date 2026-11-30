import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  resolveContentService,
  unwrapRecord,
  type ContentPageRow,
} from "../../../utils"
import type { AdminContentPageResponse } from "../../../../../../types/content-api"

/**
 * POST /admin/content/pages/:id/publish — публикация страницы.
 *
 * published_at фиксируется ПЕРВОЙ публикацией и дальше не меняется:
 * снятие с публикации дату не сбрасывает, повторная публикация
 * возвращает исходную, правки меняют только updated_at
 * (семантика этапа 7.4, решение №47). Повторная публикация
 * уже опубликованной — no-op (возвращает запись без изменений).
 */
export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentPageResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const page = unwrapRecord<ContentPageRow>(
    await service.publishContentPage(req.params.id)
  )
  res.json({ content_page: page })
}
