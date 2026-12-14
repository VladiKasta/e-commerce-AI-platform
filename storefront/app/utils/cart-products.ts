import type { CommerceClient } from '#shared/types/commerce'
import type { HttpTypes } from '@medusajs/types'
/** Shared public label/variant enrichment for cart and checkout; never computes totals. */
export async function fetchCartProducts(client: CommerceClient, ids: string[], region: string | null | undefined, signal: AbortSignal) {
  const products: HttpTypes.StoreProduct[] = []
  for (let start = 0; start < ids.length; start += 100) {
    const result = await client.products.list({ id: ids.slice(start, start + 100), limit: 100, region_id: region ?? undefined, signal })
    products.push(...result.products)
  }
  return { products }
}
