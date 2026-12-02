import type { MaybeRefOrGetter } from "vue"
import type { Banner } from "#shared/types/content"
import { useContentQuery } from "~/utils/content-query"
import type { CommerceQueryOptions } from "~/utils/commerce-query"
export function useBanners(params: MaybeRefOrGetter<{ placement?: string }> = {}, options: CommerceQueryOptions = {}) {
  return useContentQuery<{ placement?: string }, { banners: Banner[] }>("banners", params, options)
}
export type UseBannersReturn = ReturnType<typeof useBanners>
