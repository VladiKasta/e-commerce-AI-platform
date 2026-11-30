import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type {
  AdminCreateNavigationItemType,
  AdminListNavigationItemsParamsType,
} from "../validators"
import {
  NAVIGATION_LOCK_KEY,
  resolveContentService,
  unwrapRecord,
  withContentLock,
  type NavigationItemRow,
} from "../utils"
import type {
  AdminNavigationItemResponse,
  AdminNavigationItemsListResponse,
} from "../../../../types/content-api"

/**
 * GET /admin/content/navigation — пункты меню (плоский список для
 * таблиц админки; дерево строит UI). Фильтры: location (header|footer),
 * parent_id (null — пункты верхнего уровня); сортировка
 * (sort_order, id).
 *
 * POST /admin/content/navigation — создание пункта (один уровень
 * вложенности, родитель того же меню). Структурные изменения
 * сериализованы advisory-локом Locking Module: конкурентное удаление
 * родителя и создание подпункта не оставляют «сироту» (TOCTOU 7.5).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<never, AdminListNavigationItemsParamsType>,
  res: MedusaResponse<AdminNavigationItemsListResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const { location, parent_id, limit, offset } = req.validatedQuery

  const filters: Record<string, unknown> = {}
  if (location !== undefined) {
    filters.location = location
  }
  if (parent_id !== undefined) {
    filters.parent_id = parent_id
  }
  const rows = await service.listNavigationItems(filters as never)

  const sorted = [...rows].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id.localeCompare(b.id)
  )

  res.json({
    navigation_items: sorted.slice(offset, offset + limit),
    count: sorted.length,
    limit,
    offset,
  })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminCreateNavigationItemType>,
  res: MedusaResponse<AdminNavigationItemResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody as Record<string, unknown>

  const item = unwrapRecord<NavigationItemRow>(
    await withContentLock(req.scope, NAVIGATION_LOCK_KEY, async () =>
      service.createNavigationItem(body)
    )
  )
  res.status(201).json({ navigation_item: item })
}
