<script setup lang="ts">
import { useTemplateRef } from 'vue'
withDefaults(defineProps<{
  type?: 'button' | 'submit' | 'reset'
  variant?: 'primary' | 'secondary'
  disabled?: boolean
  pending?: boolean
}>(), { type: 'button', variant: 'primary', disabled: false, pending: false })
const button = useTemplateRef<HTMLButtonElement>('button')
defineExpose({ focus: () => button.value?.focus() })
</script>

<template>
  <button
    ref="button"
    :type="type"
    :disabled="disabled || pending"
    :aria-busy="pending || undefined"
    class="inline-flex shrink-0 max-w-full min-h-11 min-w-11 items-center justify-center gap-2 rounded-control border px-4 py-2 text-sm font-medium leading-5 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50"
    :class="variant === 'primary'
      ? 'border-primary bg-primary text-white enabled:hover:bg-primary-hover'
      : 'border-line bg-surface text-ink enabled:hover:bg-subtle'"
  >
    <slot />
    <span v-if="pending" class="sr-only">Выполняется…</span>
  </button>
</template>
