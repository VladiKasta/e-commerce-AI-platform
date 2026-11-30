import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type {
  AdminCreateBannerType,
  AdminListBannersParamsType,
} from "../validators"
import {
  assertFilesExist,
  bannerFileIds,
  resolveContentService,
  unwrapRecord,
  type BannerRow,
} from "../utils"
import type {
  AdminBannerResponse,
  AdminBannersListResponse,
} from "../../../../types/content-api"

/**
 * GET /admin/content/banners — список баннеров (все — включая
 * неактивные и вне окна показа: расписание управляет только публичной
 * выборкой Store API). Фильтры: q (title/slug), placement, is_active;
 * сортировка sort_order ASC, slug ASC.
 *
 * POST /admin/content/banners — создание баннера: обязательное
 * изображение (file_id File Module + alt, существование файла
 * проверяется), окно starts_at ≤ ends_at (UTC, включительно).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<never, AdminListBannersParamsType>,
  res: MedusaResponse<AdminBannersListResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const { q, placement, is_active, limit, offset } = req.validatedQuery

  const filters: Record<string, unknown> = {}
  if (placement !== undefined) {
    filters.placement = placement
  }
  if (is_active !== undefined) {
    filters.is_active = is_active
  }
  const rows = await service.listBanners(filters as never)

  const normalized = q?.trim().toLowerCase()
  const filtered = normalized
    ? rows.filter(
        (row) =>
          (row.title ?? "").toLowerCase().includes(normalized) ||
          row.slug.toLowerCase().includes(normalized)
      )
    : rows

  const sorted = [...filtered].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.slug.localeCompare(b.slug)
  )

  res.json({
    banners: sorted.slice(offset, offset + limit),
    count: sorted.length,
    limit,
    offset,
  })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminCreateBannerType>,
  res: MedusaResponse<AdminBannerResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody as Record<string, unknown>

  await assertFilesExist(req.scope, bannerFileIds(body), "Баннер")

  const banner = unwrapRecord<BannerRow>(
    await service.createBanner(body)
  )
  res.status(201).json({ banner })
}
