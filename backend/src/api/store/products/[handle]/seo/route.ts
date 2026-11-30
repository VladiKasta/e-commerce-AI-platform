import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { projectCommerceSeo, resolveFileModule } from "../../../content/utils"
import type {
  StoreCommerceSeoResponse,
} from "../../../../../types/content-api"

/**
 * GET /store/products/:handle/seo — публичный SEO товара (этап 8.4).
 *
 * Read-only allowlist-проекция `metadata.seo` (решение №49 / аудит 8.1:
 * штатный `fields=+metadata` раскрывает ВЕСЬ metadata со всеми ключами —
 * маршруты SEO отдают только поля контракта StoreCommerceSeo). Сущность
 * для витрины читается штатными Store API как раньше — это не параллельный
 * каталог.
 *
 * Видимость серверно воспроизводит правила ШТАТНОГО Store API Medusa 2.23
 * (маршруты /store/products: applyDefaultFilters status=published +
 * filterByValidSalesChannels + applyCrossModuleFilter sales_channels.id):
 * - publishable API key обязателен и валидируется глобальным middleware
 *   фреймворка на всем /store/* (отсутствующий/невалидный → 400 not_allowed);
 * - товар фильтруется по sales channel-ам ключа; ключ без каналов — тот же
 *   ответ, что у штатного маршрута (400 invalid_data);
 * - draft/неопубликованный товар, товар вне каналов ключа, soft-deleted и
 *   несуществующий — ОДИНАКОВЫЙ 404 (отличить невозможно).
 *
 * Ответ: `{ seo: StoreCommerceSeo | null }` — отсутствие/невалидность
 * индивидуального SEO не ошибка: `seo: null`, fallback-цепочка (штатные
 * поля товара → глобальные SiteSettings) — на витрине (composables 9).
 * Query-параметры фильтром не являются и на выборку не влияют.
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
  const salesChannelIds = req.publishable_key_context.sales_channel_ids
  if (salesChannelIds.length === 0) {
    // Штатный ответ /store/products для publishable key без каналов
    // (filterByValidSalesChannels ядра) — не изобретаем свой.
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Publishable key needs to have a sales channel configured"
    )
  }

  const query = req.scope.resolve<QueryGraphLike>(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "metadata"],
    filters: {
      handle: req.params.handle,
      status: "published",
      sales_channels: { id: salesChannelIds },
    },
  })

  const product = data[0]
  if (product === undefined) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with handle: ${req.params.handle} was not found`
    )
  }

  const fileModule = resolveFileModule(req.scope)
  res.json({ seo: await projectCommerceSeo(fileModule, product.metadata) })
}
