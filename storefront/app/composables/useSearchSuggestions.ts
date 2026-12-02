import { computed, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { usePublicCommerceQuery, type CommerceQueryOptions } from '~/utils/commerce-query'
import { useCommerce } from './useCommerce'
import { useStore } from './useStore'
export interface SearchSuggestionsOptions extends CommerceQueryOptions {
	debounceMs?: number
}
export function useSearchSuggestions(
	q: MaybeRefOrGetter<string>,
	options: SearchSuggestionsOptions = {}
) {
	const commerce = useCommerce()
	const { regionId } = useStore()
	const text = computed(() => toValue(q).trim())
	const settled = ref(text.value)
	let timer: ReturnType<typeof setTimeout> | undefined
	watch(
		text,
		(value, _old, cleanup) => {
			timer = setTimeout(
				() => {
					settled.value = value
				},
				Math.max(0, options.debounceMs ?? 200)
			)
			cleanup(() => clearTimeout(timer))
		},
		{ flush: 'sync' }
	)
	onScopeDispose(() => clearTimeout(timer))
	// Immediately switches away from an outdated key; only the settled query performs I/O.
	const query = computed(() => ({
		q: text.value === settled.value ? text.value : '',
		region_id: regionId.value ?? undefined,
	}))
	return usePublicCommerceQuery(
		'suggestions',
		query,
		(value, signal) =>
			value.q
				? commerce.search.suggestions({ ...value, signal })
				: Promise.resolve({ suggestions: [] }),
		options
	)
}
export type UseSearchSuggestionsReturn = ReturnType<typeof useSearchSuggestions>
