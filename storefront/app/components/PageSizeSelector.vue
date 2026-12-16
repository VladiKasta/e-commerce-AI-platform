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
	<div class="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-wrap">
		<button
			v-for="size in props.options"
			:key="size"
			type="button"
			class="min-h-11 min-w-0 rounded-control border border-line px-2 py-2 text-sm font-medium tabular-nums transition-colors sm:px-4 hover:border-neutral-500 disabled:pointer-events-none disabled:opacity-50"
			:class="size === props.modelValue ? 'border-neutral-900 bg-neutral-200' : ''"
			:disabled="props.disabled"
      :aria-pressed="size === props.modelValue"
			@click="emit('change', size)"
		>
			{{ size }} на странице
		</button>
	</div>
</template>
