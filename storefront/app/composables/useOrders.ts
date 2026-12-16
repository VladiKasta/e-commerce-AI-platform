import { computed, toValue, type MaybeRefOrGetter } from "vue"
import { useState } from "#app"
import type { OrderResult, OrdersResult, OrderView } from "#shared/types/private-commerce"
import { usePublicCommerceQuery } from "~/utils/commerce-query"
import { usePrivateCommerce, usePrivateAction, useIdentityRevision, privateError } from "~/utils/private-commerce"
export function useOrders(params: MaybeRefOrGetter<{ limit?: number; offset?: number }> = {}, options: { detailOnly?: boolean } = {}) {
  const api = usePrivateCommerce()
  const identity = useIdentityRevision()
  const action = usePrivateAction("orders", { local: options.detailOnly })
  const selectedOrder = useState<OrderView | null>("private:orders:selected", () => null)
  const state = usePublicCommerceQuery("private:orders", () => ({ ...toValue(params), identity: identity.value }), ({ identity: _identity, ...query }, signal) => api.request<OrdersResult>("orders", { query, signal }), { immediate: !options.detailOnly })
  return { data: state.data, selectedOrder, pending: computed(() => state.pending.value || action.pending.value),
    error: computed(() => action.error.value ?? (state.error.value ? privateError(state.error.value) : null)), refresh: () => state.refresh(), list: () => state.refresh(),
    get: (id: string) => action.run(async () => {
      const revision = identity.value
      const { order } = await api.request<OrderResult>(`orders/${encodeURIComponent(id)}`)
      if (revision === identity.value) selectedOrder.value = order
      return order
    }),
    transfer: (id: string, operation: "request" | "cancel" | "accept" | "decline", input: { token?: string; description?: string; update_order_email?: boolean } = {}) => action.run(async () => {
      const result = await api.request<{ success: boolean }>(`orders/${encodeURIComponent(id)}/transfer/${operation}`, { method: "POST", body: { ...input } })
      await state.refresh()
      return result
    }),
  }
}
export type UseOrdersReturn = ReturnType<typeof useOrders>
