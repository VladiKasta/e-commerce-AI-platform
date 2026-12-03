<script setup lang="ts">
import StoreForm from '../../../../app/components/StoreForm.vue'
const slug = ref('store-form-component-preview')
</script>
<template>
  <main style="max-width: 40rem; margin: 2rem auto; padding: 1rem">
    <h1>StoreForm acceptance fixture</h1>
    <label>Slug <input v-model="slug"></label>
    <StoreForm :slug="slug" />
  </main>
</template>
