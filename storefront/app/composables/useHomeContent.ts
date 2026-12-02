import type { HomeContent } from "#shared/types/content"
import { useContentQuery } from "~/utils/content-query"
import type { CommerceQueryOptions } from "~/utils/commerce-query"
export function useHomeContent(options: CommerceQueryOptions = {}) { return useContentQuery<Record<string, never>, { home: HomeContent | null }>("home", {}, options) }
export type UseHomeContentReturn = ReturnType<typeof useHomeContent>
