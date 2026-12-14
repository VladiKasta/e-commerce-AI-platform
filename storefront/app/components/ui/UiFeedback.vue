<script setup lang="ts">
withDefaults(defineProps<{
  tone?: 'info' | 'success' | 'warning' | 'error'
}>(), { tone: 'info' })
const tones = {
  info: 'border-line bg-subtle text-muted',
  success: 'border-success/30 bg-success/5 text-success',
  warning: 'border-warning/30 bg-warning/5 text-warning',
  error: 'border-danger/30 bg-danger/5 text-danger',
}
</script>

<template>
  <div
    :role="tone === 'error' ? 'alert' : 'status'"
    class="rounded-card border p-4 text-sm leading-relaxed"
    :class="tones[tone]"
  >
    <slot />
  </div>
</template>
