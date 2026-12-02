import type { CommerceProductParams, CommerceRequestOptions } from '#shared/types/commerce'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
import { useStore } from './useStore'

export type UseProductParams = Omit<CommerceProductParams, keyof CommerceRequestOptions | 'cart_id'>
/** Handle lookup. The envelope keeps a missing product serializable without a hydration refetch. */
export function useProduct(
	handle: MaybeRefOrGetter<string>,
	params: MaybeRefOrGetter<UseProductParams> = {},
	options: CommerceQueryOptions = {}
) {
	const commerce = useCommerce()
	const { regionId } = useStore()
	const query = computed(() => ({
		handle: toValue(handle),
		params: {
			...toValue(params),
			region_id: toValue(params).region_id ?? regionId.value ?? undefined,
			fields: [toValue(params).fields, '+variants.inventory_quantity'].filter(Boolean).join(','),
		},
	}))
	return usePublicCommerceQuery(
		'product',
		query,
		async (value, signal) => ({
			product: value.handle
				? await commerce.products.getByHandle(value.handle, { ...value.params, signal })
				: null,
		}),
		options
	)
}
export type UseProductReturn = ReturnType<typeof useProduct>
