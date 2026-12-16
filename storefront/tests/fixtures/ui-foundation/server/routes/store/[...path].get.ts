import { catalogQueryFromUrl } from '~/utils/catalog-query'
import type { LocationQuery } from 'vue-router'
import { createCommerceClient } from '#shared/utils/commerce-client'
// Same-origin GET-only bridge for browser tests. Never mounted in the real app.
export default defineEventHandler(event => {
  const config = useRuntimeConfig()
  const client = createCommerceClient({ baseUrl: config.medusaUrl, publishableKey: config.public.medusaPublishableKey })
  const path = getRouterParam(event, 'path')
  if (path === 'products') return client.products.list(getQuery(event))
  if (path === 'catalog') return client.catalog.list({ ...catalogQueryFromUrl(getQuery(event) as LocationQuery, 12), offset: Number(getQuery(event).offset ?? 0) })
  if (path === 'product-categories') return client.categories.list(getQuery(event))
  if (path === 'available-collections') return client.collections.list({ ...getQuery(event), has_products: true })
  if (path === 'collections') return client.collections.list(getQuery(event))
  const review = /^products\/([^/]+)\/reviews$/.exec(path ?? '')
  if (review) return client.reviews.list(review[1]!, getQuery(event))
  if (path === 'search') return client.search.list({ ...catalogQueryFromUrl(getQuery(event) as LocationQuery, 12), q: String(getQuery(event).q ?? ''), offset: Number(getQuery(event).offset ?? 0) })
  if (path === 'search/suggestions') return client.search.suggestions({ q: String(getQuery(event).q ?? '') })
  if (path === 'regions') return client.regions.list()
  if (path === 'forms/contact') return client.forms.get('contact')
  throw createError({ statusCode: 404 })
})
