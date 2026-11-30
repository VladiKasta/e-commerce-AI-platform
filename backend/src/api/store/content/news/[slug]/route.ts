import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  projectNews,
  resolveFileModule,
  resolveContentService,
} from "../../utils"
import type { StoreNewsArticle } from "../../../../../types/content-api"

/**
 * GET /store/content/news/:slug — опубликованная новость по slug.
 *
 * Черновики, удаленные (soft delete) и несуществующие новости отвечают
 * ОДИНАКОВЫМ 404. Новости скрытой рубрики доступны по прямой ссылке;
 * данные самой рубрики (category) при этом не раскрываются.
 */
export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreNewsArticle>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)
  const slug = req.params.slug

  const rows = (await service.listContentNews({
    slug,
    status: "published",
  } as never)) as Array<Record<string, unknown>>

  const row = rows[0]
  if (row === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Новость "${slug}" не найдена`)
  }

  // Рубрика раскрывается только существующая и видимая.
  let visibleCategory: { slug: string; title: string } | null = null
  if (typeof row.category_id === "string") {
    const categories = (await service.listNewsCategories({
      id: row.category_id,
    } as never)) as Array<{ slug: string; title: string; is_visible: boolean }>
    const category = categories[0]
    if (category !== undefined && category.is_visible) {
      visibleCategory = { slug: category.slug, title: category.title }
    }
  }

  res.json(await projectNews(fileModule, row, visibleCategory))
}
