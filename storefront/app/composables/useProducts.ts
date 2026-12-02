import type { CommerceProductListParams, CommerceRequestOptions } from '#shared/types/commerce'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
import { useStore } from './useStore'

export type UseProductsParams = Omit<
	CommerceProductListParams,
	keyof CommerceRequestOptions | 'cart_id'
>
export function useProducts(
	params: MaybeRefOrGetter<UseProductsParams> = {},
	options: CommerceQueryOptions = {}
) {
	console.log(params)
	const commerce = useCommerce()
	const { regionId } = useStore()
	const query = computed(() => ({
		...toValue(params),
		region_id: toValue(params).region_id ?? regionId.value ?? undefined,
	}))
	return usePublicCommerceQuery(
		'products',
		query,
		(value, signal) => commerce.products.list({ ...value, signal }),
		options
	)
}
export type UseProductsReturn = ReturnType<typeof useProducts>
