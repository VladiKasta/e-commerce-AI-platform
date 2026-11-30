import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { projectCommerceSeo, resolveFileModule } from "../../../content/utils"
import type {
  StoreCommerceSeoResponse,
} from "../../../../../types/content-api"

/**
 * GET /store/collections/:handle/seo — публичный SEO коллекции (этап 8.4).
 *
 * Read-only allowlist-проекция `metadata.seo` (контракт StoreCommerceSeo).
 *
 * Видимость повторяет ШТАТНЫЙ Store API коллекций Medusa 2.23: скоупинга
 * каналом/ключом у коллекций НЕТ (аудит 8.1 §2 №22 — видна без привязок),
 * publishable API key обязателен глобальным middleware /store/*.
 * Soft-deleted и несуществующая коллекция — ОДИНАКОВЫЙ 404.
 *
 * Ответ: `{ seo: StoreCommerceSeo | null }`; отсутствие индивидуального SEO —
 * не ошибка (fallback: штатный title коллекции → глобальные SiteSettings —
 * витрина; штатного поля description у коллекций нет — модель 2.23).
 * Query-параметры фильтром не являются.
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
    entity: "product_collection",
    fields: ["id", "metadata"],
    filters: {
      handle: req.params.handle,
    },
  })

  const collection = data[0]
  if (collection === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Collection with handle: ${req.params.handle} was not found`
    )
  }

  const fileModule = resolveFileModule(req.scope)
  res.json({ seo: await projectCommerceSeo(fileModule, collection.metadata) })
}
