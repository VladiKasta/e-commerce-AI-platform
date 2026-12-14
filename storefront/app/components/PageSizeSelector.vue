<script setup lang="ts">
import { PAGE_SIZES, type PageSize } from '~/utils/page-size'
const props = withDefaults(
	defineProps<{
		modelValue: PageSize
		disabled?: boolean
		options?: readonly PageSize[]
	}>(),
	{
		options: () => PAGE_SIZES,
		disabled: false,
	}
)

const emit = defineEmits<{
	change: [size: PageSize]
}>()
</script>

<template>
	<div class="flex flex-wrap gap-2">
		<button
			v-for="size in props.options"
			:key="size"
			type="button"
			class="rounded-lg border border-neutral-300 px-4 py-2 font-medium transition hover:border-neutral-500 disabled:pointer-events-none disabled:opacity-50"
			:class="size === props.modelValue ? 'border-neutral-900 bg-neutral-200' : ''"
			:disabled="props.disabled"
			@click="emit('change', size)"
		>
			{{ size }} на странице
		</button>
	</div>
</template>
