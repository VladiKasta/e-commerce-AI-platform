import { computed } from "vue"
import type { HttpTypes } from "@medusajs/types"
import type { CartResult } from "#shared/types/private-commerce"
import { usePublicCommerceQuery } from "~/utils/commerce-query"
import { usePrivateCommerce, usePrivateAction, useIdentityRevision, privateError } from "~/utils/private-commerce"
import { useCart } from "./useCart"
export function useShipping() {
  const api = usePrivateCommerce()
  const cart = useCart()
  const identity = useIdentityRevision()
  const action = usePrivateAction("shipping")
  const state = usePublicCommerceQuery("private:shipping", () => ({ revision: cart.revision.value, identity: identity.value }), (_params, signal) => api.request<HttpTypes.StoreShippingOptionListResponse>("shipping", { signal }))
  return { data: computed(() => state.data.value?.shipping_options ?? []),
    pending: computed(() => state.pending.value || action.pending.value),
    error: computed(() => action.error.value ?? (state.error.value ? privateError(state.error.value) : null)),
    refresh: () => state.refresh(), options: () => state.refresh(),
    shippingTotal: computed(() => cart.data.value?.shipping_total ?? 0), selectedOption: computed(() => cart.data.value?.shipping_methods[0] ?? null),
    calculate: (optionId: string, data?: Record<string, unknown>) => action.run(() => api.request<HttpTypes.StoreShippingOptionResponse>(`shipping/calculate/${encodeURIComponent(optionId)}`, { method: "POST", body: { data } })),
    select: (option_id: string, data?: Record<string, unknown>) => action.run(async () => {
      const result = await api.request<CartResult>("shipping/select", { method: "POST", body: { option_id, data } })
      await cart.refresh()
      return result.cart
    }),
  }
}
export type UseShippingReturn = ReturnType<typeof useShipping>
