<script setup lang="ts">
const props = withDefaults(defineProps<{ template?: string }>(), { template: 'default' })
const selected = computed(() =>
	['default', 'sidebar', 'full-width', 'landing'].includes(props.template)
		? props.template
		: 'default'
)
</script>
<template>
	<main
		class="mx-auto w-full space-y-8 px-4 py-8"
		:class="selected === 'full-width' ? 'max-w-none' : 'max-w-5xl'"
		:data-content-template="selected"
	>
		<div
			:class="
				selected === 'sidebar' ? 'grid gap-8 md:grid-cols-[minmax(0,1fr)_14rem]' : 'space-y-8'
			"
		>
			<div
				class="min-w-0 space-y-8"
				:class="selected === 'landing' ? 'rounded-xl border border-neutral-200 bg-white p-6' : ''"
			>
				<slot />
			</div>
			<ContentNavigation v-if="selected === 'sidebar'" />
		</div>
		<ContentNavigation v-if="selected !== 'sidebar'" />
	</main>
</template>
