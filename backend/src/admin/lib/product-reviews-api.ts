import { adminFetch } from "./admin-fetch"
export type ReviewStatus = "pending" | "published" | "unpublished" | "rejected"
export type ReviewRow = { id: string; product_id: string; customer_id: string; verified_order_id: string; rating: number; title: string; body: string; status: ReviewStatus; store_reply: string | null; published_at: string | null; created_at: string }
export type ReviewStatistics = { count: number; average: number; distribution: Record<string, number>; pending_count: number; total_count: number }
export const reviewStatusLabels: Record<ReviewStatus, string> = { pending: "На модерации", published: "Опубликован", unpublished: "Снят с публикации", rejected: "Отклонен" }
export const reviewsApi = {
  list: (query: string) => adminFetch<{ reviews: ReviewRow[]; count: number }>(`/admin/product-reviews?${query}`),
  get: (id: string) => adminFetch<{ review: ReviewRow }>(`/admin/product-reviews/${encodeURIComponent(id)}`),
  update: (id: string, body: { status?: ReviewStatus; store_reply?: string | null }) => adminFetch<{ review: ReviewRow }>(`/admin/product-reviews/${encodeURIComponent(id)}`, { method: "POST", body }),
  remove: (id: string) => adminFetch(`/admin/product-reviews/${encodeURIComponent(id)}`, { method: "DELETE" }),
  stats: (productId: string) => adminFetch<{ stats: ReviewStatistics }>(`/admin/products/${encodeURIComponent(productId)}/review-stats`),
}
