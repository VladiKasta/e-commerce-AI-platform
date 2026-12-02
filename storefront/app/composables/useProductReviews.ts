import { toValue, type MaybeRefOrGetter } from "vue"
import type { ProductReviewsResponse } from "#shared/types/product-reviews"
import { usePublicCommerceQuery, type CommerceQueryOptions } from "~/utils/commerce-query"
import { useCommerce } from "./useCommerce"
export interface ProductReviewsParams { limit?: number; offset?: number }
export function useProductReviews(productId: MaybeRefOrGetter<string | null | undefined>, params: MaybeRefOrGetter<ProductReviewsParams> = {}, options: CommerceQueryOptions = {}) {
  const commerce = useCommerce()
  return usePublicCommerceQuery("product-reviews", () => ({ productId: toValue(productId) ?? "", limit: toValue(params).limit ?? 20, offset: toValue(params).offset ?? 0 }), async ({ productId, ...query }, signal): Promise<ProductReviewsResponse> => {
    if (!productId) return { reviews: [], count: 0, ...query, stats: { count: 0, average: 0, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } } }
    return await commerce.reviews.list(productId, { ...query, signal })
  }, options)
}
export type UseProductReviewsReturn = ReturnType<typeof useProductReviews>
