import type { HttpTypes } from "@medusajs/types"
import { ADDRESS_PUBLIC_FIELDS, CART_PUBLIC_FIELDS, ITEM_PUBLIC_FIELDS, ORDER_PUBLIC_FIELDS } from "#shared/types/private-commerce"
import type { CartView, CustomerView, OrderView } from "#shared/types/private-commerce"
function pick<T, K extends keyof T>(value: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map(key => [key, value[key]])) as Pick<T, K>
}
const address = (value: HttpTypes.StoreCartAddress | null | undefined) => value ? pick(value, ADDRESS_PUBLIC_FIELDS) : null
export function projectCart(value: HttpTypes.StoreCart): CartView {
  return {
    ...pick(value, CART_PUBLIC_FIELDS),
    items: (value.items ?? []).map(item => pick(item, ITEM_PUBLIC_FIELDS)),
    shipping_address: address(value.shipping_address), billing_address: address(value.billing_address),
    promotions: (value.promotions ?? []).map(item => ({ code: item.code, is_automatic: item.is_automatic })),
    shipping_methods: (value.shipping_methods ?? []).map(item => pick(item, ["id", "name", "amount", "shipping_option_id"])),
    payment: (value.payment_collection?.payment_sessions ?? []).map(item => ({ provider_id: item.provider_id, status: item.status })),
  }
}
export function projectOrder(value: HttpTypes.StoreOrder): OrderView {
  return { ...pick(value, ORDER_PUBLIC_FIELDS), items: (value.items ?? []).map(item => pick(item, ITEM_PUBLIC_FIELDS)), shipping_address: address(value.shipping_address), billing_address: address(value.billing_address) }
}
export function projectCustomer(value: HttpTypes.StoreCustomer): CustomerView {
  return { ...pick(value, ["id", "email", "first_name", "last_name", "phone"]),
    addresses: (value.addresses ?? []).map(item => ({ ...pick(item, ADDRESS_PUBLIC_FIELDS), id: item.id, is_default_shipping: item.is_default_shipping, is_default_billing: item.is_default_billing })) }
}
