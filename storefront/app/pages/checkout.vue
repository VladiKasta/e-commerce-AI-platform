<script setup lang="ts">
useHead({ title: 'Оформление заказа', meta: [{ name: 'robots', content: 'noindex,follow' }] })
</script>

<template>
  <main class="w-full flex-1 py-10">
    <UiContainer class="space-y-5">
      <h1 class="text-3xl font-semibold">Оформление заказа</h1>
      <UiFeedback>Оплата пока не подключена. Оформление заказа станет доступно позже.</UiFeedback>
      <UiButton disabled>Оплата недоступна</UiButton>
      <p><NuxtLink to="/catalog" class="store-text-link">Вернуться в каталог</NuxtLink></p>
    </UiContainer>
  </main>
</template>
