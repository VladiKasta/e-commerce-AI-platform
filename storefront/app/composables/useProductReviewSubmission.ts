import { computed, ref, toValue, watch, type MaybeRefOrGetter } from "vue"
import type { ProductReviewInput, ProductReviewSubmissionResult } from "#shared/types/product-reviews"
import { CommerceError } from "#shared/utils/commerce-error"
import { usePrivateAction, usePrivateCommerce, useIdentityRevision } from "~/utils/private-commerce"
import { useProductReviews } from "./useProductReviews"
export function useProductReviewSubmission(productId: MaybeRefOrGetter<string | null | undefined>) {
  const api = usePrivateCommerce(), action = usePrivateAction("review-submission", { local: true }), identity = useIdentityRevision()
  const reviews = useProductReviews(productId)
  const data = ref<ProductReviewSubmissionResult | null>(null)
  function reset() { data.value = null; action.error.value = null }
  watch([() => toValue(productId), identity], reset, { flush: "sync" })
  function submit(input: ProductReviewInput) {
    const target = toValue(productId), revision = identity.value
    const review = { ...input }
    return action.run(async () => {
      if (!target || revision !== identity.value || target !== toValue(productId)) throw new CommerceError("Контекст покупателя или товара изменился", { statusCode: 409, code: "context_changed" })
      const result = await api.request<ProductReviewSubmissionResult>(`reviews/${encodeURIComponent(target)}`, { method: "POST", body: review })
      if (revision !== identity.value || target !== toValue(productId)) throw new CommerceError("Контекст покупателя или товара изменился", { statusCode: 409, code: "context_changed" })
      data.value = result
      return result
    })
  }
  return { data, pending: computed(() => action.pending.value || reviews.pending.value), error: action.error, submit, reset, refresh: () => reviews.refresh() }
}
export type UseProductReviewSubmissionReturn = ReturnType<typeof useProductReviewSubmission>
