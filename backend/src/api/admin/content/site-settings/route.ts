import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpsertSiteSettingsType } from "../validators"
import {
  assertFilesExist,
  resolveContentService,
  siteSettingsFileIds,
  unwrapRecord,
  type SiteSettingsRow,
} from "../utils"
import type { AdminSiteSettingsResponse } from "../../../../types/content-api"

/**
 * GET /admin/content/site-settings — публичные настройки сайта
 * (singleton; до первого сохранения — { site_settings: null }).
 *
 * POST /admin/content/site-settings — upsert настроек (только
 * презентационные поля: логотип/favicon с alt, контакты, график,
 * соцсети, реквизиты, глобальные SEO-шаблоны; контракт строгий —
 * секреты и неизвестные поля отвергаются). Отображаемое имя магазина
 * витрина берет из штатного Store Module (не дублируется).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminSiteSettingsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const settings = (await service.getSiteSettings()) as SiteSettingsRow | null
  res.json({ site_settings: settings })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpsertSiteSettingsType>,
  res: MedusaResponse<AdminSiteSettingsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody as Record<string, unknown>

  await assertFilesExist(req.scope, siteSettingsFileIds(body), "Настройки сайта")

  const settings = unwrapRecord<SiteSettingsRow>(
    await service.upsertSiteSettings(body)
  )
  res.json({ site_settings: settings })
}
