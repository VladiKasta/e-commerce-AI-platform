import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpdateBannerType } from "../../validators"
import {
  assertFilesExist,
  bannerFileIds,
  resolveContentService,
  unwrapRecord,
  type BannerRow,
} from "../../utils"
import type {
  AdminBannerDeleteResponse,
  AdminBannerResponse,
} from "../../../../../types/content-api"

/**
 * GET /admin/content/banners/:id — баннер по ID.
 *
 * POST /admin/content/banners/:id — редактирование (частичное).
 *
 * DELETE /admin/content/banners/:id — soft delete.
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminBannerResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const banner = await service.retrieveBanner(req.params.id)
  res.json({ banner })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpdateBannerType>,
  res: MedusaResponse<AdminBannerResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  const body = req.validatedBody as Record<string, unknown>

  await service.retrieveBanner(id)
  await assertFilesExist(req.scope, bannerFileIds(body), "Баннер")

  const banner = unwrapRecord<BannerRow>(await service.updateBanner(id, body))
  res.json({ banner })
}

export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminBannerDeleteResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const id = req.params.id
  await service.retrieveBanner(id)
  await service.deleteBanners(id)
  res.json({ id, object: "banner", deleted: true })
}
