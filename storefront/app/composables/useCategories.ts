import type { CommerceCategoryListParams, CommerceRequestOptions } from '#shared/types/commerce'
import type { MaybeRefOrGetter } from 'vue'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
export type UseCategoriesParams = Omit<CommerceCategoryListParams, keyof CommerceRequestOptions>
export function useCategories(
	params: MaybeRefOrGetter<UseCategoriesParams> = {},
	options: CommerceQueryOptions = {}
) {
	const commerce = useCommerce()
	return usePublicCommerceQuery(
		'categories',
		params,
		(value, signal) => commerce.categories.list({ ...value, signal }),
		options
	)
}
export type UseCategoriesReturn = ReturnType<typeof useCategories>
