import { writeContentUrl } from "../../../../../utils/url-redirects"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpdateContentPageType } from "../../validators"
import {
  assertFilesExist,
  assertRegisteredForms,
  pageFileIds,
  resolveContentService,
  unwrapRecord,
  type ContentPageRow,
} from "../../utils"
import type {
  AdminContentPageDeleteResponse,
  AdminContentPageResponse,
} from "../../../../../types/content-api"

/**
 * GET /admin/content/pages/:id — страница по ID.
 *
 * POST /admin/content/pages/:id — редактирование (частичное; существующее
 * соглашение Medusa — обновление через POST). Правка опубликованной
 * страницы применяется сразу (published_at не меняется; предупреждение
 * в Admin UI — этап 7.7).
 *
 * DELETE /admin/content/pages/:id — soft delete (MedusaService); slug
 * освобождается для повторного использования (частичный уникальный
 * индекс учитывает только неудаленные записи).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentPageResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const page = await service.retrieveContentPage(req.params.id)
  res.json({ content_page: page })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpdateContentPageType>,
  res: MedusaResponse<AdminContentPageResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody

  await service.retrieveContentPage(req.params.id)
  await assertRegisteredForms(req.scope, (body as Record<string, unknown>).form_slugs)
  await assertFilesExist(req.scope, pageFileIds(body as Record<string, unknown>), "Страница")

  const page = await writeContentUrl(req.scope, "page", body.slug, req.params.id, async () => unwrapRecord<ContentPageRow>(await service.updatePage(req.params.id, body as Record<string, unknown>)))
  res.json({ content_page: page })
}

export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentPageDeleteResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  await service.retrieveContentPage(id)
  await service.deleteContentPages(id)
  res.json({ id, object: "content_page", deleted: true })
}
