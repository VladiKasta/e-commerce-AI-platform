import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  projectPage,
  resolveFileModule,
  resolveContentService,
} from "../../utils"
import type { StoreContentPage } from "../../../../../types/content-api"

/**
 * GET /store/content/pages/:slug — опубликованная страница по slug.
 *
 * Черновики, удаленные (soft delete) и несуществующие страницы отвечают
 * ОДИНАКОВЫМ 404 (единый фильтр status="published" + soft-delete filter;
 * отличить их по ответу невозможно). Query-параметры фильтром не являются
 * и на выборку не влияют.
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreContentPage>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)
  const slug = req.params.slug

  const rows = (await service.listContentPages({
    slug,
    status: "published",
  } as never)) as Array<Record<string, unknown>>

  const row = rows[0]
  if (row === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Страница "${slug}" не найдена`)
  }

  res.json(await projectPage(fileModule, row))
}
