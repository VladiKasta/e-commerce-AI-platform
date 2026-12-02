import { computed, toValue, type MaybeRefOrGetter } from "vue"
import { useState } from "#app"
import type { HttpTypes } from "@medusajs/types"
import type { CartResult, OrderView } from "#shared/types/private-commerce"
import { usePublicCommerceQuery } from "~/utils/commerce-query"
import { usePrivateCommerce, usePrivateAction, privateError } from "~/utils/private-commerce"
import { useStore } from "./useStore"
import { useCart } from "./useCart"
export function usePayment(region?: MaybeRefOrGetter<string | null | undefined>) {
  const api = usePrivateCommerce()
  const cart = useCart()
  const store = useStore()
  const action = usePrivateAction("payment")
  const order = useState<OrderView | null>("private:checkout:order", () => null)
  const state = usePublicCommerceQuery("private:payment-providers", () => ({ region_id: toValue(region) ?? cart.data.value?.region_id ?? store.regionId.value ?? undefined }), (params, signal) => api.request<HttpTypes.StorePaymentProviderListResponse>("payment/providers", { query: params, signal }))
  async function mutate(path: string, body: Record<string, unknown>) {
    return await action.run(async () => {
      const result = await api.request<CartResult>(path, { method: "POST", body })
      await cart.refresh()
      return result.cart
    })
  }
  return { data: computed(() => state.data.value?.payment_providers ?? []), pending: computed(() => state.pending.value || action.pending.value),
    error: computed(() => action.error.value ?? (state.error.value ? privateError(state.error.value) : null)),
    refresh: () => state.refresh(), providers: () => state.refresh(),
    status: computed(() => order.value?.payment_status ?? cart.data.value?.payment[0]?.status ?? null),
    select: (provider_id: string, data?: Record<string, unknown>) => mutate("payment/select", { provider_id, data }),
    updateClientData: (client_data: Record<string, unknown>) => mutate("payment/update", { client_data }),
  }
}
export type UsePaymentReturn = ReturnType<typeof usePayment>
