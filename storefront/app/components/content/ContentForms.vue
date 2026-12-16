<script setup lang="ts">
defineProps<{ slugs?: string[] }>()
</script>
<template>
	<div
		v-if="slugs?.length"
		class="space-y-8"
	>
		<StoreForm
			v-for="slug in [...new Set(slugs)]"
			:key="slug"
			:slug="slug"
		/>
	</div>
</template>
