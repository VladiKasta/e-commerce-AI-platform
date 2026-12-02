import type ProductReviewsModuleService from "../service"
import { ratingSummary } from "./validation"
/** Counts are queried from PostgreSQL; caller holds the same product lock as all writes. */
export async function reviewStatistics(service: ProductReviewsModuleService, productId: string, admin = false) {
  const distribution: Record<string, number> = {}
  await Promise.all([1, 2, 3, 4, 5].map(async rating => {
    const [, count] = await service.listAndCountProductReviews({ product_id: productId, status: "published", rating }, { take: 1, select: ["id"] })
    distribution[String(rating)] = count
  }))
  const summary = ratingSummary(distribution)
  if (!admin) return summary
  const [, pending] = await service.listAndCountProductReviews({ product_id: productId, status: "pending" }, { take: 1, select: ["id"] })
  const [, total] = await service.listAndCountProductReviews({ product_id: productId }, { take: 1, select: ["id"] })
  return { ...summary, pending_count: pending, total_count: total }
}
