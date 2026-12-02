import type { CatalogQuery, CatalogResponse } from '#shared/types/catalog'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { normalizeCatalogQuery } from '~/utils/catalog-query'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
import { useStore } from './useStore'
export function useSearch(
	q: MaybeRefOrGetter<string>,
	params: MaybeRefOrGetter<Omit<CatalogQuery, 'q'>> = {},
	options: CommerceQueryOptions = {}
) {
	const commerce = useCommerce()
	const { regionId } = useStore()
	const query = computed(() =>
		normalizeCatalogQuery({
			...toValue(params),
			q: toValue(q).trim(),
			region_id: toValue(params).region_id ?? regionId.value ?? undefined,
		})
	)
	return usePublicCommerceQuery(
		'search',
		query,
		(value, signal): Promise<CatalogResponse> =>
			value.q
				? commerce.search.list({ ...value, q: value.q, signal })
				: Promise.resolve({
						products: [],
						facets: [],
						sortOptions: [],
						pagination: {
							total: 0,
							limit: value.limit ?? 24,
							offset: value.offset ?? 0,
							hasMore: false,
						},
					}),
		options
	)
}
export type UseSearchReturn = ReturnType<typeof useSearch>
