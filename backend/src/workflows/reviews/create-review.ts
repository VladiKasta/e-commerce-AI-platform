import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { getOrderDetailWorkflow } from "@medusajs/medusa/core-flows"
import { PRODUCT_REVIEWS_MODULE, type ProductReviewsModuleService } from "../../modules/product-reviews"
import { createReviewSchema, isVerifiedPurchase, type ReviewInput } from "../../modules/product-reviews/utils/validation"

async function purchase(container: MedusaContainer, customerId: string, productId: string): Promise<string> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  for (let skip = 0; ; skip += 100) {
    const { data } = await query.graph({ entity: "order", fields: ["id", "items.product_id"], filters: { customer_id: customerId, is_draft_order: false }, pagination: { take: 100, skip, order: { created_at: "DESC" } } })
    const candidates = data as unknown as Array<{ id: string; items?: Array<{ product_id?: string }> }>
    for (const candidate of candidates.filter(row => row.items?.some(item => item.product_id === productId))) {
      const { result } = await getOrderDetailWorkflow(container).run({ input: { order_id: candidate.id, filters: { customer_id: customerId, is_draft_order: false }, fields: ["id", "customer_id", "is_draft_order", "status", "items.product_id", "items.quantity", "payment_status", "fulfillment_status"] } })
      if (isVerifiedPurchase(result, customerId, productId)) return result.id
    }
    if (data.length < 100) break
  }
  throw new MedusaError(MedusaError.Types.FORBIDDEN, "Подтвержденная покупка не найдена")
}
const persistReview = createStep("persist-review", async (input: { product_id: string; customer_id: string; review: ReviewInput }, { container }) => {
  const parsed = createReviewSchema.safeParse(input.review)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректный отзыв")
  const service = container.resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
  const result = await container.resolve(Modules.LOCKING).execute(`reviews:${input.product_id}`, async () => {
    const previous = (await service.listProductReviews({ product_id: input.product_id, customer_id: input.customer_id }, { take: 1 }))[0]
    if (previous) {
      if (previous.rating !== parsed.data.rating || previous.title !== parsed.data.title || previous.body !== parsed.data.body) throw new MedusaError(MedusaError.Types.CONFLICT, "Отзыв этого покупателя уже существует")
      return { id: previous.id, status: previous.status }
    }
    const orderId = await purchase(container, input.customer_id, input.product_id)
    const row = await service.createProductReviews({ ...parsed.data, product_id: input.product_id, customer_id: input.customer_id, verified_order_id: orderId })
    return { id: row.id, status: row.status }
  }, { timeout: 10 })
  return new StepResponse(result)
})
export const createProductReviewWorkflow = createWorkflow("create-product-review", (input: { product_id: string; customer_id: string; review: ReviewInput }) => new WorkflowResponse(persistReview(input)))
