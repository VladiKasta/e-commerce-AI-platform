import { createCommerceClient } from "../../../../../shared/utils/commerce-client"
/** Deterministic delays around real, read-only API calls for cancellation/hydration checks. */
export default defineNuxtPlugin(nuxtApp => {
  const config = useRuntimeConfig()
  const started = useState("fixture:started", () => 0)
  const cancelled = useState("fixture:cancelled", () => 0)
  const commerce = createCommerceClient({
    baseUrl: import.meta.server ? config.medusaUrl : window.location.origin,
    publishableKey: config.public.medusaPublishableKey,
  })
  nuxtApp.$commerce = { ...commerce, products: { ...commerce.products, async list(params = {}) {
    started.value++
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); cancelled.value++; reject(new DOMException("aborted", "AbortError")) }
      const timer = setTimeout(() => { params.signal?.removeEventListener("abort", abort); resolve() }, params.offset === 4 ? 1000 : 20)
      if (params.signal?.aborted) abort()
      else params.signal?.addEventListener("abort", abort, { once: true })
    })
    return commerce.products.list(params)
  } } }
})
