<script setup lang="ts">
definePageMeta({ middleware: 'customer' })
const auth = useAuth()
useSeoContent().compose({ title: 'Личный кабинет', path: '/account', seo: { robotsIndex: false, robotsFollow: true } })
</script>
<template><main class="mx-auto w-full max-w-store flex-1 space-y-5 px-4 py-10"><h1 class="text-3xl font-semibold">Личный кабинет</h1><p v-if="auth.customer.value">Вы вошли как {{ auth.customer.value.email }}.</p><p>Профиль, адресная книга и история заказов появятся на этапе 10.9.</p><NuxtLink to="/catalog" class="store-text-link">Перейти в каталог</NuxtLink></main></template>
