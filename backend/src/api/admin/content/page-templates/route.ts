import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PAGE_TEMPLATES } from "../../../../modules/content"
import type { AdminPageTemplatesListResponse } from "../../../../types/content-api"

/**
 * GET /admin/content/page-templates — реестр шаблонов информационных
 * страниц (этап 7.9, решение №48), read-only.
 *
 * Единственный источник идентификаторов — modules/content/page-templates.ts
 * (он же валидирует записи при создании/обновлении страниц). Маршрут не
 * конфликтует с динамическим /admin/content/pages/:id: статический сегмент
 * page-templates лежит на другом уровне (pages ≠ page-templates), тот же
 * паттерн сосуществования, что pages/create рядом с pages/:id.
 *
 * Авторизация — штатная для всех /admin/* (Medusa 2.23): анонимно и с JWT
 * покупателя — 401. Query-параметров нет; реестр не кешируется (это
 * административный ответ конфигурации, не публичный контент).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminPageTemplatesListResponse>
): Promise<void> {
  res.json({
    page_templates: PAGE_TEMPLATES.map((template) => ({ ...template })),
    count: PAGE_TEMPLATES.length,
  })
}
