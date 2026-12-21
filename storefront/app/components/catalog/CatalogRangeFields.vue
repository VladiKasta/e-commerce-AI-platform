<script setup lang="ts">
import { catalogBounds } from '~/utils/catalog-presentation'

const props = defineProps<{ minimum?: string; maximum?: string; price?: boolean }>()
const emit = defineEmits<{ apply: [min?: number, max?: number] }>()
const error = ref(false)
watch([() => props.minimum, () => props.maximum], () => { error.value = false })

function submit(event: Event) {
  const data = new FormData(event.currentTarget as HTMLFormElement)
  const bounds = catalogBounds(String(data.get('min')), String(data.get('max')), !!props.price)
  error.value = !bounds
  if (bounds) emit('apply', bounds.min, bounds.max)
}
</script>

<template>
  <form class="min-w-0 space-y-3" :class="price ? 'rounded-card border border-line p-4' : 'store-filter-group'" @submit.prevent="submit">
    <fieldset class="min-w-0 space-y-3">
      <slot />
      <div class="grid grid-cols-2 gap-3">
        <label class="min-w-0 text-sm">От<input name="min" :value="minimum" type="number" :min="price ? 0 : undefined" step="any" inputmode="decimal" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <label class="min-w-0 text-sm">До<input name="max" :value="maximum" type="number" :min="price ? 0 : undefined" step="any" inputmode="decimal" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
      </div>
    </fieldset>
    <p v-if="error" role="alert" class="text-sm text-danger">Значение «От» должно быть меньше или равно «До».</p>
    <UiButton variant="secondary" type="submit">{{ price ? 'Применить цену' : 'Применить' }}</UiButton>
  </form>
</template>
