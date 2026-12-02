import type { HttpTypes } from "@medusajs/types"

// Explicit projections: cart proof, tokens, metadata and payment secrets never enter SSR payload.
export const CART_PUBLIC_FIELDS = ["email", "currency_code", "region_id", "total", "subtotal", "tax_total", "discount_total", "shipping_total", "item_total"] as const
export const ORDER_PUBLIC_FIELDS = ["id", "display_id", "email", "currency_code", "status", "payment_status", "fulfillment_status", "created_at", "total", "subtotal", "tax_total", "discount_total", "shipping_total", "item_total"] as const
export const ITEM_PUBLIC_FIELDS = ["id", "title", "quantity", "unit_price", "total", "subtotal", "thumbnail", "variant_id", "product_id"] as const
export const ADDRESS_PUBLIC_FIELDS = ["first_name", "last_name", "company", "address_1", "address_2", "city", "province", "postal_code", "country_code", "phone"] as const
export type CommerceAddress = Pick<HttpTypes.StoreCartAddress, typeof ADDRESS_PUBLIC_FIELDS[number]>
export type CartItem = Pick<HttpTypes.StoreCartLineItem, typeof ITEM_PUBLIC_FIELDS[number]>
export interface CartView extends Pick<HttpTypes.StoreCart, typeof CART_PUBLIC_FIELDS[number]> {
  items: CartItem[]
  shipping_address: CommerceAddress | null
  billing_address: CommerceAddress | null
  promotions: Array<{ code: string | undefined; is_automatic: boolean | undefined }>
  shipping_methods: Array<Pick<HttpTypes.StoreCartShippingMethod, "id" | "name" | "amount" | "shipping_option_id">>
  payment: Array<{ provider_id: string; status: string }>
}
export interface OrderView extends Pick<HttpTypes.StoreOrder, typeof ORDER_PUBLIC_FIELDS[number]> {
  items: Array<Pick<HttpTypes.StoreOrderLineItem, typeof ITEM_PUBLIC_FIELDS[number]>>
  shipping_address: CommerceAddress | null
  billing_address: CommerceAddress | null
}
export interface CustomerView extends Pick<HttpTypes.StoreCustomer, "id" | "email" | "first_name" | "last_name" | "phone"> {
  addresses: Array<Pick<HttpTypes.StoreCustomerAddress, typeof ADDRESS_PUBLIC_FIELDS[number] | "id" | "is_default_shipping" | "is_default_billing">>
}
export interface CustomerSession { customer: CustomerView | null }
export interface CartResult { cart: CartView | null }
export interface OrderResult { order: OrderView }
export interface OrdersResult { orders: OrderView[]; count: number; limit: number; offset: number }
export interface OrderTracking {
  order_id: string
  fulfillments: Array<{
    id: string
    status: "fulfilled" | "shipped" | "delivered" | "canceled"
    created_at: string | null
    packed_at: string | null
    shipped_at: string | null
    delivered_at: string | null
    canceled_at: string | null
    requires_shipping: boolean
    items: Array<{ line_item_id: string | null; title: string; quantity: number; sku: string | null }>
    labels: Array<{ tracking_number: string; tracking_url: string | null }>
  }>
}
