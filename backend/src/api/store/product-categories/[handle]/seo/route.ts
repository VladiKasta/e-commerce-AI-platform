import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { projectCommerceSeo, resolveFileModule } from "../../../content/utils"
import type {
  StoreCommerceSeoResponse,
} from "../../../../../types/content-api"

/**
 * GET /store/product-categories/:handle/seo — публичный SEO категории (этап 8.4).
 *
 * Read-only allowlist-проекция `metadata.seo` (контракт StoreCommerceSeo;
 * полный metadata штатными fields не запрашивается — аудит 8.1 §1.2).
 *
 * Видимость серверно воспроизводит правила ШТАТНОГО Store API категорий
 * Medusa 2.23 (applyCategoryFilters: is_active=true, is_internal=false):
 * - publishable API key обязателен (глобальный middleware /store/*);
 * - неактивная, внутренняя, soft-deleted и несуществующая категория —
 *   ОДИНАКОВЫЙ 404.
 *
 * Ответ: `{ seo: StoreCommerceSeo | null }`; отсутствие индивидуального SEO —
 * не ошибка (fallback: штатные name/description → глобальные SiteSettings —
 * витрина). Query-параметры фильтром не являются.
 */

interface QueryGraphLike {
  graph: (input: {
    entity: string
    fields: string[]
    filters?: Record<string, unknown>
  }) => Promise<{ data: Array<Record<string, unknown>> }>
}

export async function GET(
  req: MedusaStoreRequest,
  res: MedusaResponse<StoreCommerceSeoResponse>
): Promise<void> {
  const query = req.scope.resolve<QueryGraphLike>(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_category",
    fields: ["id", "metadata"],
    filters: {
      handle: req.params.handle,
      is_active: true,
      is_internal: false,
    },
  })

  const category = data[0]
  if (category === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product category with handle: ${req.params.handle} was not found`
    )
  }

  const fileModule = resolveFileModule(req.scope)
  res.json({ seo: await projectCommerceSeo(fileModule, category.metadata) })
}
