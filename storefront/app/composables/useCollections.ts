import type { CommerceCollectionListParams, CommerceRequestOptions } from '#shared/types/commerce'
import type { MaybeRefOrGetter } from 'vue'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
export type UseCollectionsParams = Omit<CommerceCollectionListParams, keyof CommerceRequestOptions>
export function useCollections(
	params: MaybeRefOrGetter<UseCollectionsParams> = {},
	options: CommerceQueryOptions = {}
) {
	const commerce = useCommerce()
	return usePublicCommerceQuery(
		'collections',
		params,
		(value, signal) => commerce.collections.list({ ...value, signal }),
		options
	)
}
export type UseCollectionsReturn = ReturnType<typeof useCollections>
