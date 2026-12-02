import { computed, toValue, type MaybeRefOrGetter } from "vue"
import type { SiteNavigation } from "#shared/types/content"
import { useContentQuery } from "~/utils/content-query"
import type { CommerceQueryOptions } from "~/utils/commerce-query"
export function useNavigation(location: MaybeRefOrGetter<"header" | "footer"> = "header", options: CommerceQueryOptions = {}) {
  return useContentQuery<Record<string, never>, { navigation: SiteNavigation | null }>(computed(() => `navigation/${toValue(location)}`), {}, options)
}
export type UseNavigationReturn = ReturnType<typeof useNavigation>
