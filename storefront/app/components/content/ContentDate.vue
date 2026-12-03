<script setup lang="ts">
import { contentDate } from '~/utils/cms'
defineProps<{ value: string }>()
</script>
<template><time :datetime="value" class="text-sm text-neutral-500">{{ contentDate(value) }}</time></template>
