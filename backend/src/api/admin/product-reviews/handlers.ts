import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { PRODUCT_REVIEWS_MODULE, type ProductReviewsModuleService } from "../../../modules/product-reviews"
import { moderateReviewSchema, reviewStatuses } from "../../../modules/product-reviews/utils/validation"
import { reviewStatistics } from "../../../modules/product-reviews/utils/statistics"
const service = (req: AuthenticatedMedusaRequest) => req.scope.resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
const filtersSchema = z.object({ product_id: z.string().max(100).optional(), rating: z.coerce.number().int().min(1).max(5).optional(), status: z.enum(reviewStatuses).optional(), q: z.string().max(200).optional(), date_from: z.string().datetime().optional(), date_to: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0) }).strict()
export async function list(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const parsed = filtersSchema.safeParse(req.query)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректные фильтры")
  const q = parsed.data
  const where: Record<string, unknown> = {}
  if (q.product_id) where.product_id = q.product_id
  if (q.rating) where.rating = q.rating
  if (q.status) where.status = q.status
  if (q.q) where.$or = [{ title: { $ilike: `%${q.q}%` } }, { body: { $ilike: `%${q.q}%` } }]
  if (q.date_from || q.date_to) where.created_at = { ...(q.date_from ? { $gte: new Date(q.date_from) } : {}), ...(q.date_to ? { $lte: new Date(q.date_to) } : {}) }
  const [reviews, count] = await service(req).listAndCountProductReviews(where, { take: q.limit, skip: q.offset, order: { created_at: "DESC", id: "ASC" } })
  res.setHeader("Cache-Control", "private, no-store"); res.json({ reviews, count, limit: q.limit, offset: q.offset })
}
export async function get(req: AuthenticatedMedusaRequest, res: MedusaResponse) { res.setHeader("Cache-Control", "private, no-store"); res.json({ review: await service(req).retrieveProductReview(req.params.id) }) }
export async function update(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const input = moderateReviewSchema.safeParse(req.body)
  if (!input.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректная модерация")
  const s = service(req), previous = await s.retrieveProductReview(req.params.id)
  const review = await req.scope.resolve(Modules.LOCKING).execute(`reviews:${previous.product_id}`, async () => {
    const current = await s.retrieveProductReview(previous.id)
    return await s.updateProductReviews({ id: current.id, ...input.data, ...(input.data.status === "published" && !current.published_at ? { published_at: new Date() } : {}) })
  }, { timeout: 10 })
  res.setHeader("Cache-Control", "private, no-store"); res.json({ review })
}
export async function remove(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const s = service(req), row = await s.retrieveProductReview(req.params.id)
  await req.scope.resolve(Modules.LOCKING).execute(`reviews:${row.product_id}`, () => s.deleteProductReviews(row.id), { timeout: 10 })
  res.json({ id: row.id, deleted: true })
}
export async function stats(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const result = await req.scope.resolve(Modules.LOCKING).execute(`reviews:${req.params.id}`, () => reviewStatistics(service(req), req.params.id, true), { timeout: 10 })
  res.setHeader("Cache-Control", "private, no-store"); res.json({ stats: result })
}
