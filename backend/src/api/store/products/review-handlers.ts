import type { MedusaStoreRequest, AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { PRODUCT_REVIEWS_MODULE, type ProductReviewsModuleService } from "../../../modules/product-reviews"
import { projectReview, createReviewSchema } from "../../../modules/product-reviews/utils/validation"
import { reviewStatistics } from "../../../modules/product-reviews/utils/statistics"
import { createProductReviewWorkflow } from "../../../workflows/reviews/create-review"
import { visibleProduct } from "./visible-product"
const listSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0) }).strict()
export async function listReviews(req: MedusaStoreRequest, res: MedusaResponse) {
  await visibleProduct(req, { id: req.params.id }, ["id"])
  const parsed = listSchema.safeParse(req.query)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректная пагинация")
  const service = req.scope.resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
  const result = await req.scope.resolve(Modules.LOCKING).execute(`reviews:${req.params.id}`, async () => {
    const [rows, count] = await service.listAndCountProductReviews({ product_id: req.params.id, status: "published" }, { take: parsed.data.limit, skip: parsed.data.offset, order: { published_at: "DESC", id: "ASC" } })
    return { reviews: rows.map(projectReview), count, ...parsed.data, stats: await reviewStatistics(service, req.params.id) }
  }, { timeout: 10 })
  res.setHeader("Cache-Control", "no-store"); res.json(result)
}
export async function submitReview(req: MedusaStoreRequest & AuthenticatedMedusaRequest, res: MedusaResponse) {
  await visibleProduct(req, { id: req.params.id }, ["id"])
  const body = createReviewSchema.safeParse(req.body)
  if (!body.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректный отзыв")
  const { result } = await createProductReviewWorkflow(req.scope).run({ input: { product_id: req.params.id, customer_id: req.auth_context.actor_id, review: body.data } })
  res.setHeader("Cache-Control", "private, no-store"); res.status(202).json({ review: result })
}
