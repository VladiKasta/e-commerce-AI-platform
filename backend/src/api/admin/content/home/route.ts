import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpsertHomeType } from "../validators"
import {
  assertFilesExist,
  homeFileIds,
  resolveContentService,
  unwrapRecord,
  type ContentHomeRow,
} from "../utils"
import type {
  AdminContentHomeResponse,
} from "../../../../types/content-api"

/**
 * GET /admin/content/home — контент главной страницы (singleton;
 * до первого сохранения — { home: null }).
 *
 * POST /admin/content/home — upsert контента главной (hero + блоки
 * text|image|link). Единственность записи гарантирует фиксированный
 * первичный ключ (id = "home"); маршрут не принимает id — альтернативная
 * запись невозможна через API. Изображения (hero, блоки image)
 * проверяются на существование в File Module.
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminContentHomeResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const home = (await service.getHome()) as ContentHomeRow | null
  res.json({ home })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpsertHomeType>,
  res: MedusaResponse<AdminContentHomeResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody as Record<string, unknown>

  await assertFilesExist(req.scope, homeFileIds(body), "Главная страница")

  const home = unwrapRecord<ContentHomeRow>(await service.upsertHome(body))
  res.json({ home })
}
