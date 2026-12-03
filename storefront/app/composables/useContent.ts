import type { ContentPage, ContentPageResponse, PaginatedContent } from '#shared/types/content'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import type { CommerceQueryOptions } from '~/utils/commerce-query'
import { useContentQuery } from '~/utils/content-query'
export interface ContentListQuery {
	limit?: number
	offset?: number
}
export function useContent() {
	return {
		getPage: (slug: MaybeRefOrGetter<string>, options: CommerceQueryOptions = {}) =>
			useContentQuery<Record<string, never>, ContentPageResponse>(
				computed(() => `pages/${encodeURIComponent(toValue(slug))}`),
				{},
				options
			),
		listPages: (
			params: MaybeRefOrGetter<ContentListQuery> = {},
			options: CommerceQueryOptions = {}
		) => useContentQuery<ContentListQuery, PaginatedContent<ContentPage>>('pages', params, options),
	}
}
export type UseContentReturn = ReturnType<typeof useContent>
