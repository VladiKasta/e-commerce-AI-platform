import type { StoreForm } from '#shared/types/forms'
import { toCommerceError } from '#shared/utils/commerce-error'
import { toValue, type MaybeRefOrGetter } from 'vue'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
export function useForm(slug: MaybeRefOrGetter<string>, options: CommerceQueryOptions = {}) {
	const commerce = useCommerce()
	return usePublicCommerceQuery(
		'form',
		() => ({ slug: toValue(slug) }),
		async ({ slug }, signal): Promise<{ form: StoreForm | null }> => {
			if (!slug) return { form: null }
			try {
				return await commerce.forms.get(slug, { signal })
			} catch (cause) {
				if (toCommerceError(cause).statusCode === 404) return { form: null }
				throw cause
			}
		},
		options
	)
}
export type UseFormReturn = ReturnType<typeof useForm>
