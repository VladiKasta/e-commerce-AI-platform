import { computed, nextTick, ref, toValue, type MaybeRefOrGetter } from "vue"
import type { OrderTracking } from "#shared/types/private-commerce"
import { usePrivateCommerce, useIdentityRevision, privateError } from "~/utils/private-commerce"
import { usePublicCommerceQuery } from "~/utils/commerce-query"
export function useOrderTracking(orderId: MaybeRefOrGetter<string> = "") {
  const api = usePrivateCommerce()
  const identity = useIdentityRevision()
  const selected = ref("")
  const state = usePublicCommerceQuery("private:tracking", () => ({ id: toValue(orderId) || selected.value, identity: identity.value }), async ({ id }, signal) => id
    ? await api.request<OrderTracking>(`orders/${encodeURIComponent(id)}/tracking`, { signal }) : { order_id: "", fulfillments: [] } as OrderTracking)
  return { data: state.data, pending: state.pending, error: computed(() => state.error.value ? privateError(state.error.value) : null),
    refresh: () => state.refresh(), tracking: async (id: string) => {
      selected.value = id
      await nextTick()
      await state.execute({ dedupe: "defer" })
      return state.data.value
    } }
}
export type UseOrderTrackingReturn = ReturnType<typeof useOrderTracking>
