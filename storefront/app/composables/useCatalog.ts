import type { CatalogQuery } from '#shared/types/catalog'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { normalizeCatalogQuery } from '~/utils/catalog-query'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
import { useStore } from './useStore'
export function useCatalog(
	params: MaybeRefOrGetter<CatalogQuery> = {},
	options: CommerceQueryOptions = {}
) {
	const commerce = useCommerce()
	const { regionId } = useStore()
	const query = computed(() =>
		normalizeCatalogQuery({
			...toValue(params),
			region_id: toValue(params).region_id ?? regionId.value ?? undefined,
		})
	)
	return usePublicCommerceQuery(
		'catalog',
		query,
		(value, signal) => commerce.catalog.list({ ...value, signal }),
		options
	)
}
export type UseCatalogReturn = ReturnType<typeof useCatalog>
