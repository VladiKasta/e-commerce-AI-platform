import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpdateNavigationItemType } from "../../validators"
import {
  NAVIGATION_LOCK_KEY,
  resolveContentService,
  unwrapRecord,
  withContentLock,
  type NavigationItemRow,
} from "../../utils"
import type {
  AdminNavigationItemDeleteResponse,
  AdminNavigationItemResponse,
} from "../../../../../types/content-api"

/**
 * GET /admin/content/navigation/:id — пункт меню по ID.
 *
 * POST /admin/content/navigation/:id — редактирование (частичное;
 * parent_id: null — снять родителя). Перемещение пункта с родителем или
 * родителя с детьми в другое меню запрещено (структурная целостность).
 *
 * DELETE /admin/content/navigation/:id — удаление пункта с подпунктами
 * запрещено (400 NOT_ALLOWED). Обе операции сериализованы глобальным
 * advisory-локом навигации.
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminNavigationItemResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const item = await service.retrieveNavigationItem(req.params.id)
  res.json({ navigation_item: item })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpdateNavigationItemType>,
  res: MedusaResponse<AdminNavigationItemResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  const body = req.validatedBody as Record<string, unknown>

  const item = unwrapRecord<NavigationItemRow>(
    await withContentLock(req.scope, NAVIGATION_LOCK_KEY, async () =>
      service.updateNavigationItem(id, body)
    )
  )
  res.json({ navigation_item: item })
}

export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminNavigationItemDeleteResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  await service.retrieveNavigationItem(id)
  await withContentLock(req.scope, NAVIGATION_LOCK_KEY, async () => {
    await service.deleteNavigationItem(id)
  })
  res.json({ id, object: "navigation_item", deleted: true })
}
