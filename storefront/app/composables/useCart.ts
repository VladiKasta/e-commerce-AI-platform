import { computed } from "vue"
import { useState } from "#app"
import type { HttpTypes } from "@medusajs/types"
import type { CartResult, OrderView } from "#shared/types/private-commerce"
import { usePublicCommerceQuery } from "~/utils/commerce-query"
import { usePrivateCommerce, usePrivateAction, useIdentityRevision, privateError } from "~/utils/private-commerce"
import { useStore } from "./useStore"
export function useCart() {
  const api = usePrivateCommerce()
  const action = usePrivateAction("cart")
  const identity = useIdentityRevision()
  const { regionId } = useStore()
  const completedOrder = useState<OrderView | null>("private:checkout:order", () => null)
  const revision = useState("private:cart:revision", () => 0)
  const state = usePublicCommerceQuery("private:cart", () => ({ identity: identity.value }), (_params, signal) => api.request<CartResult>("cart", { signal }))
  function accept(result: CartResult) { state.clear(); state.data.value = result; revision.value++; return result.cart }
  const data = computed(() => state.data.value?.cart ?? null)
  async function mutate(path: string, body: Record<string, unknown>, method: "POST" | "DELETE" = "POST") {
    return await action.run(async () => accept(await api.request<CartResult>(path, { method, body })))
  }
  async function getOrCreate() {
    if (data.value) return data.value
    completedOrder.value = null
    return await mutate("cart/create", { region_id: regionId.value ?? undefined })
  }
  return { data, revision, pending: computed(() => state.pending.value || action.pending.value),
    error: computed(() => action.error.value ?? (state.error.value ? privateError(state.error.value) : null)),
    refresh: () => state.refresh(), getOrCreate,
    update: (input: HttpTypes.StoreUpdateCart) => mutate("cart", { ...input }),
    updateContact: (email: string, shipping_address?: HttpTypes.StoreUpdateCart["shipping_address"], billing_address?: HttpTypes.StoreUpdateCart["billing_address"]) => mutate("cart", { email, shipping_address, billing_address }),
    addItem: async (variant_id: string, quantity = 1) => { await getOrCreate(); return await mutate("cart/items", { variant_id, quantity }) },
    updateItem: (id: string, quantity: number) => mutate(`cart/items/${encodeURIComponent(id)}`, { quantity }),
    removeItem: (id: string) => mutate(`cart/items/${encodeURIComponent(id)}`, {}, "DELETE"),
    promotions: { apply: (promo_codes: string[]) => mutate("cart/promotions", { promo_codes }), remove: (promo_codes: string[]) => mutate("cart/promotions", { promo_codes }, "DELETE") },
    claim: () => mutate("cart/claim", {}), recalculateTaxes: () => mutate("cart/taxes", {}),
    // A successful complete clears the public snapshot; the private proof stays only in the BFF session.
    clear: () => accept({ cart: null }),
  }
}
export type UseCartReturn = ReturnType<typeof useCart>
