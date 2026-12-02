import type { HttpTypes } from '@medusajs/types'
import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
/** Selection only: calculated prices/inventory are supplied and validated by Medusa. */
export function useProductVariants(
	product: MaybeRefOrGetter<HttpTypes.StoreProduct | null | undefined>
) {
	const selectedOptions = ref<Record<string, string>>({})
	const variants = computed(() => toValue(product)?.variants ?? [])
	watch(
		() => toValue(product)?.id,
		() => {
			selectedOptions.value = {}
		},
		{ flush: 'sync' }
	)
	const selectedVariant = computed(() => {
		const options = toValue(product)?.options ?? []
		if (!options.length) return variants.value.length === 1 ? variants.value[0]! : null
		if (options.some(option => !selectedOptions.value[option.id])) return null
		return (
			variants.value.find(variant =>
				options.every(option =>
					variant.options?.some(
						value =>
							value.option_id === option.id && value.value === selectedOptions.value[option.id]
					)
				)
			) ?? null
		)
	})
	const price = computed(() => selectedVariant.value?.calculated_price ?? null)
	const inStock = computed(() => {
		const variant = selectedVariant.value
		if (!variant) return null
		if (variant.manage_inventory === false || variant.allow_backorder) return true
		return typeof variant.inventory_quantity === 'number' ? variant.inventory_quantity > 0 : null
	})
	function selectOption(id: string, value: string): void {
		const option = toValue(product)?.options?.find(option => option.id === id)
		if (option?.values?.some(item => item.value === value))
			selectedOptions.value = { ...selectedOptions.value, [id]: value }
	}
	return {
		variants,
		selectedOptions,
		selectedVariant,
		price,
		inStock,
		selectOption,
		reset: () => {
			selectedOptions.value = {}
		},
	}
}
export type UseProductVariantsReturn = ReturnType<typeof useProductVariants>
