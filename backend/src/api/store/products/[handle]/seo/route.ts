import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { visibleProduct } from "../../visible-product"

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

export async function GET(req: MedusaStoreRequest, res: MedusaResponse<StoreCommerceSeoResponse>): Promise<void> {
  const product = await visibleProduct(req, { handle: req.params.handle }, ["id", "metadata"], `Product with handle: ${req.params.handle} was not found`)
  const fileModule = resolveFileModule(req.scope)
  res.json({ seo: await projectCommerceSeo(fileModule, product.metadata) })
}
