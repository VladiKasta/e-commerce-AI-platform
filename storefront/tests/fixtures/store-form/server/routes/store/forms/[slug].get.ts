import { createCommerceClient } from '../../../../../../../shared/utils/commerce-client'
// Read-only same-origin bridge for hydration on the test-only browser origin.
export default defineEventHandler(event => {
  const config = useRuntimeConfig()
  return createCommerceClient({ baseUrl: config.medusaUrl, publishableKey: config.public.medusaPublishableKey })
    .forms.get(getRouterParam(event, 'slug') ?? '')
})
