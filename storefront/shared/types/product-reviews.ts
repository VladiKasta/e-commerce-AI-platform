export type ProductReviewStatus = "pending" | "published" | "unpublished" | "rejected"
export interface ProductReview {
  id: string; rating: number; title: string; body: string; store_reply: string | null
  published_at: string | null; verified_purchase: true
}
export interface ProductReviewStatistics { count: number; average: number; distribution: Record<string, number> }
export interface ProductReviewsResponse { reviews: ProductReview[]; count: number; limit: number; offset: number; stats: ProductReviewStatistics }
export interface ProductReviewInput { rating: number; title: string; body: string }
export interface ProductReviewSubmissionResult { review: { id: string; status: ProductReviewStatus } }
