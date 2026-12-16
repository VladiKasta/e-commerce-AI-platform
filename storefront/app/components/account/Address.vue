<script setup lang="ts">
import type { CommerceAddress, CustomerView } from '#shared/types/private-commerce'
defineProps<{ address: CommerceAddress | CustomerView['addresses'][number] }>()
</script>
<template>
  <address class="space-y-1 not-italic">
    <p class="font-medium">{{ address.first_name }} {{ address.last_name }}</p>
    <p>{{ [address.company, address.postal_code, address.country_code?.toUpperCase(), address.province, address.city, address.address_1, address.address_2].filter(Boolean).join(', ') }}</p>
    <p v-if="address.phone" class="text-muted">{{ address.phone }}</p>
  </address>
</template>
