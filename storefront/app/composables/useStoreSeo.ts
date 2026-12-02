import { toValue, type MaybeRefOrGetter } from "vue"
import { useRequestFetch } from "#app"
import { usePublicCommerceQuery, type CommerceQueryOptions } from "~/utils/commerce-query"
import type { CommerceSeo } from "#shared/types/content"
export type StoreSeoEntity = "product" | "category" | "collection"
export interface StoreSeoResponse { seo: CommerceSeo | null; notFound: boolean; seoTextHtml: string }
export function useStoreSeo(entity: MaybeRefOrGetter<StoreSeoEntity>, handle: MaybeRefOrGetter<string>, options: CommerceQueryOptions = {}) {
  const request = useRequestFetch()
  return usePublicCommerceQuery("store-seo", () => ({ entity: toValue(entity), handle: toValue(handle) }), async (params, signal): Promise<StoreSeoResponse> => {
    if (!params.handle) return { seo: null, notFound: true, seoTextHtml: "" }
    return await request<StoreSeoResponse>(`/api/commerce-seo/${params.entity}/${encodeURIComponent(params.handle)}`, { signal })
  }, options)
}
export type UseStoreSeoReturn = ReturnType<typeof useStoreSeo>
