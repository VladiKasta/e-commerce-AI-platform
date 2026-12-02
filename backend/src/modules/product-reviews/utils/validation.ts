import { z } from "@medusajs/framework/zod"
export const reviewStatuses = ["pending", "published", "unpublished", "rejected"] as const
const plain = (max: number) => z.string().trim().min(1).max(max).regex(/^[^<>]*$/, "HTML не поддерживается")
export const createReviewSchema = z.object({ rating: z.number().int().min(1).max(5), title: plain(150), body: plain(5000) }).strict()
export const moderateReviewSchema = z.object({ status: z.enum(reviewStatuses).optional(), store_reply: plain(5000).nullable().optional() }).strict()
export type ReviewInput = z.infer<typeof createReviewSchema>
export function isVerifiedPurchase(order: { customer_id?: string | null; is_draft_order?: boolean; status: string; payment_status?: string; fulfillment_status?: string; items?: Array<{ product_id?: string | null; quantity: number }> }, customerId: string, productId: string): boolean {
  return order.customer_id === customerId && !order.is_draft_order && order.status !== "canceled" && order.items?.some(item => item.product_id === productId && Number(item.quantity) > 0) === true && (["captured", "partially_refunded", "refunded"].includes(order.payment_status ?? "") || order.fulfillment_status === "delivered")
}
export function projectReview(row: { id: string; rating: number; title: string; body: string; store_reply?: string | null; published_at?: string | Date | null }) {
  return { id: row.id, rating: row.rating, title: row.title, body: row.body, store_reply: row.store_reply ?? null, published_at: row.published_at ? new Date(row.published_at).toISOString() : null, verified_purchase: true as const }
}
export function ratingSummary(distribution: Record<string, number>) {
  const count = Object.values(distribution).reduce((sum, value) => sum + value, 0)
  const weighted = Object.entries(distribution).reduce((sum, [rating, value]) => sum + Number(rating) * value, 0)
  return { count, average: count ? weighted / count : 0, distribution }
}
