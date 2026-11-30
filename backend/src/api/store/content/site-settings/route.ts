import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  projectSiteSettings,
  resolveFileModule,
  resolveContentService,
} from "../utils"
import type { StoreSiteSettings } from "../../../../types/content-api"

/**
 * GET /store/content/site-settings — публичные настройки сайта (singleton).
 *
 * Только презентационные поля DTO SiteSettings (логотип/favicon по URL,
 * контакты, график, соцсети, реквизиты, глобальные SEO-шаблоны);
 * отображаемое имя магазина витрина берет из штатного Store Module.
 * Секреты контрактом исключены (строгая zod-схема записи). До первого
 * сохранения — 404 (адаптер 7.8 трактует как null).
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreSiteSettings>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)

  const settings = (await service.getSiteSettings()) as Record<string, unknown> | null
  if (settings === null) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Настройки сайта не заданы")
  }

  res.json(await projectSiteSettings(fileModule, settings))
}
