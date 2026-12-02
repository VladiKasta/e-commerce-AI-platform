import { createCommerceClient } from "../../../../../../shared/utils/commerce-client"
import type { CommerceProductListParams } from "../../../../../../shared/types/commerce"
/** Test fixture only: same-origin read-only access, since dev Medusa CORS excludes port 3100. */
export default defineEventHandler(event => {
  const config = useRuntimeConfig()
  return createCommerceClient({ baseUrl: config.medusaUrl, publishableKey: config.public.medusaPublishableKey })
    .products.list(getQuery(event) as CommerceProductListParams)
})
