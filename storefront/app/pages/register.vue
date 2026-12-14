<script setup lang="ts">
useSeoContent().compose({ title: 'Регистрация', path: '/register', seo: { robotsIndex: false, robotsFollow: true } })
</script>
<template><main class="mx-auto w-full max-w-store flex-1 px-4 py-10"><AccountAuthForm mode="register" /></main></template>
