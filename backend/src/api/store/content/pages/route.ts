import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { StoreListContentPagesParamsType } from "../validators"
import {
  byPublishedAtDescSlugAsc,
  projectPage,
  resolveFileModule,
  resolveContentService,
} from "../utils"
import type { StoreContentPagesResponse } from "../../../../types/content-api"

/**
 * GET /store/content/pages — опубликованные информационные страницы
 * (черновики исключены серверным фильтром status="published").
 *
 * Пагинация limit/offset (10/100 по умолчанию/максимуму контракта 7.2),
 * сортировка publishedAt DESC (при равенстве slug ASC), total — по фильтру.
 * Ответ — DTO витрины (PaginatedContent<ContentPage>), без внутренних
 * полей моделей (status, id, file_id).
 */
export async function GET(
  req: MedusaStoreRequest<never, StoreListContentPagesParamsType>,
  res: MedusaResponse<StoreContentPagesResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)
  const { limit, offset } = req.validatedQuery

  const rows = (await service.listContentPages({
    status: "published",
  } as never)) as Array<Record<string, unknown>>

  const sorted = rows.sort(byPublishedAtDescSlugAsc)
  const page = sorted.slice(offset, offset + limit)

  res.json({
    items: await Promise.all(page.map((row) => projectPage(fileModule, row))),
    total: sorted.length,
    limit,
    offset,
  })
}
