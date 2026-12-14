<script setup lang="ts">
import type { CommerceAddress } from '#shared/types/private-commerce'
import type { checkoutAddress } from '~/utils/checkout-presentation'
const props = defineProps<{ modelValue: ReturnType<typeof checkoutAddress>; countries: { value: string; label: string }[]; disabled: boolean; prefix: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: ReturnType<typeof checkoutAddress>] }>()
const fields: { key: keyof CommerceAddress; label: string; autocomplete: string; type?: string; required?: boolean }[] = [
  { key: 'first_name', label: 'Имя', autocomplete: 'given-name', required: true }, { key: 'last_name', label: 'Фамилия', autocomplete: 'family-name', required: true },
  { key: 'phone', label: 'Телефон', autocomplete: 'tel', type: 'tel' }, { key: 'company', label: 'Компания', autocomplete: 'organization' },
  { key: 'address_1', label: 'Улица, дом', autocomplete: 'address-line1', required: true }, { key: 'address_2', label: 'Квартира, офис', autocomplete: 'address-line2' },
  { key: 'city', label: 'Город', autocomplete: 'address-level2', required: true }, { key: 'province', label: 'Область или регион', autocomplete: 'address-level1' }, { key: 'postal_code', label: 'Почтовый индекс', autocomplete: 'postal-code' },
]
function change(key: keyof CommerceAddress, event: Event) { emit('update:modelValue', { ...props.modelValue, [key]: (event.target as HTMLInputElement | HTMLSelectElement).value }) }
</script>
<template>
  <div class="grid min-w-0 gap-4 sm:grid-cols-2">
    <label v-for="field in fields" :key="field.key" class="min-w-0 text-sm">{{ field.label }}<span v-if="field.required" aria-hidden="true"> *</span>
      <input :value="modelValue[field.key]" :type="field.type ?? 'text'" :autocomplete="`${prefix} ${field.autocomplete}`" :required="field.required" :disabled="disabled" maxlength="255" class="mt-1 min-h-11 w-full rounded-control border border-line px-3" @input="change(field.key, $event)">
    </label>
    <label class="min-w-0 text-sm">Страна *<select :value="modelValue.country_code" :autocomplete="`${prefix} country`" required :disabled="disabled" class="mt-1 min-h-11 w-full rounded-control border border-line bg-surface px-3" @change="change('country_code', $event)"><option value="" :selected="!modelValue.country_code">Выберите страну</option><option v-if="modelValue.country_code && !countries.some(country => country.value === modelValue.country_code)" :value="modelValue.country_code" selected>{{ modelValue.country_code.toUpperCase() }}</option><option v-for="country in countries" :key="country.value" :value="country.value" :selected="country.value === modelValue.country_code">{{ country.label }}</option></select></label>
  </div>
</template>
