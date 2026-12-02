import { model } from "@medusajs/framework/utils"
export const ProductReview = model.define("product_review", {
  id: model.id({ prefix: "prev" }).primaryKey(),
  product_id: model.text(), customer_id: model.text(), verified_order_id: model.text(),
  rating: model.number(), title: model.text(), body: model.text(),
  status: model.enum(["pending", "published", "unpublished", "rejected"]).default("pending"),
  store_reply: model.text().nullable(), published_at: model.dateTime().nullable(),
}).indexes([
  { on: ["product_id", "customer_id"], unique: true, name: "product_review_customer_unique" },
  { on: ["product_id", "status", "created_at"], name: "product_review_public_idx" },
])
