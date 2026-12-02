import { beforeAll, describe, expect, it } from "vitest"
let logic: { createReviewSchema: { safeParse: (input: unknown) => { success: boolean } }; isVerifiedPurchase: (order: unknown, customer: string, product: string) => boolean; projectReview: (row: unknown) => Record<string, unknown>; ratingSummary: (counts: Record<string, number>) => { count: number; average: number } }
beforeAll(async () => { logic = await import(`${process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"}/modules/product-reviews/utils/validation`) })
const order = { customer_id: "cus_owner", status: "pending", is_draft_order: false, payment_status: "captured", fulfillment_status: "not_fulfilled", items: [{ product_id: "prod_bought", quantity: 1 }] }
describe("Reviews own business and privacy rules", () => {
  it("accepts only ratings 1–5, bounded plain text and trusted server identity", () => {
    expect(logic.createReviewSchema.safeParse({ rating: 5, title: "Хорошо", body: "Отзыв" }).success).toBe(true)
    for (const patch of [{ rating: 0 }, { rating: 6 }, { rating: 1.5 }, { rating: "5" }, { title: " " }, { body: "<script>alert(1)</script>" }, { customer_id: "cus_forged" }, { order_id: "order_forged" }, { status: "published" }]) expect(logic.createReviewSchema.safeParse({ rating: 5, title: "Товар", body: "Отзыв", ...patch }).success).toBe(false)
  })
  it.each(["captured", "partially_refunded", "refunded"])("accepts confirmed historical purchase with native %s status", payment_status => { expect(logic.isVerifiedPurchase({ ...order, payment_status }, "cus_owner", "prod_bought")).toBe(true) })
  it("accepts delivered COD using native fulfillment status", () => { expect(logic.isVerifiedPurchase({ ...order, payment_status: "authorized", fulfillment_status: "delivered" }, "cus_owner", "prod_bought")).toBe(true) })
  it("rejects unpaid, foreign, draft, canceled and unrelated orders", () => {
    for (const patch of [{ payment_status: "authorized" }, { customer_id: "cus_other" }, { is_draft_order: true }, { status: "canceled" }, { items: [{ product_id: "prod_other", quantity: 1 }] }, { items: [{ product_id: "prod_bought", quantity: 0 }] }]) expect(logic.isVerifiedPurchase({ ...order, ...patch }, "cus_owner", "prod_bought")).toBe(false)
  })
  it("projects only public review fields, without identity or payment/order information", () => {
    const result = logic.projectReview({ id: "prev_1", rating: 4, title: "Review", body: "Text", store_reply: "Ответ", published_at: "2026-01-01T00:00:00Z", customer_id: "cus_secret", verified_order_id: "order_secret", email: "secret@example.test", metadata: { secret: true } })
    expect(result).toEqual({ id: "prev_1", rating: 4, title: "Review", body: "Text", store_reply: "Ответ", published_at: "2026-01-01T00:00:00.000Z", verified_purchase: true })
    expect(JSON.stringify(result)).not.toMatch(/customer|order|email|metadata|secret/)
  })
  it("calculates weighted rating and handles no published reviews", () => {
    expect(logic.ratingSummary({ "1": 0, "2": 0, "3": 0, "4": 1, "5": 3 })).toMatchObject({ count: 4, average: 4.75 })
    expect(logic.ratingSummary({ "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 })).toMatchObject({ count: 0, average: 0 })
  })
})
