import { computed } from "vue"
import { useNuxtApp, useState } from "#app"
import type { OrderResult, OrderView } from "#shared/types/private-commerce"
import { usePrivateCommerce, usePrivateAction } from "~/utils/private-commerce"
import { useCart } from "./useCart"
export function useCheckout() {
  const app = useNuxtApp()
  const api = usePrivateCommerce()
  const action = usePrivateAction("checkout")
  const cart = useCart()
  const data = useState<OrderView | null>("private:checkout:order", () => null)
  function complete(): Promise<OrderView> {
    if (app.$commerceComplete) return app.$commerceComplete
    const result = action.run(async () => {
      const response = await api.request<OrderResult>("checkout/complete", { method: "POST", body: {} })
      data.value = response.order
      cart.clear()
      return response.order
    })
    app.$commerceComplete = result
    void result.finally(() => { if (app.$commerceComplete === result) app.$commerceComplete = undefined }).catch(() => undefined)
    return result
  }
  return { data, pending: action.pending, error: action.error, complete,
    hasEmail: computed(() => Boolean(cart.data.value?.email?.trim())),
    refresh: async () => { if (data.value) data.value = (await api.request<OrderResult>(`orders/${encodeURIComponent(data.value.id)}`)).order },
  }
}
export type UseCheckoutReturn = ReturnType<typeof useCheckout>
