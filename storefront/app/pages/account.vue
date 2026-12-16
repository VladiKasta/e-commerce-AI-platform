<script setup lang="ts">
import { useIdentityChange } from '~/utils/private-commerce'
definePageMeta({ middleware: 'customer' })
const auth = useAuth()
const route = useRoute()
const reset = useIdentityChange()
const failure = ref(false)
const links = [
  ['/account', 'Профиль'],
  ['/account/addresses', 'Адреса'],
  ['/account/orders', 'Заказы'],
] as const
async function logout() {
  failure.value = false
  try { await auth.logout() }
  catch { failure.value = true; return }
  await navigateTo('/login', { replace: true })
}
if (import.meta.client) {
  watch(auth.customer, (customer, previous) => {
    if (!customer && previous && !auth.pending.value) {
      reset()
      navigateTo({ path: '/login', query: { return: route.fullPath } }, { replace: true })
    }
  })
}
useSeoContent().compose({ title: 'Личный кабинет', path: route.path, seo: { robotsIndex: false, robotsFollow: false } })
</script>
<template>
  <main v-if="auth.customer.value" class="mx-auto w-full max-w-store flex-1 px-4 py-8">
    <h1 class="mb-6 text-3xl font-semibold">Личный кабинет</h1>
    <div class="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Личный кабинет" class="grid grid-cols-2 gap-1 self-start rounded-card border border-line bg-surface p-2 md:grid-cols-1">
        <NuxtLink
          v-for="[path, label] in links" :key="path" :to="path"
          :aria-current="route.path === path || route.path.startsWith(path + '/') && path !== '/account' ? 'page' : undefined"
          class="rounded-control px-3 py-3 text-sm hover:bg-subtle aria-[current=page]:bg-subtle aria-[current=page]:font-semibold">{{ label }}</NuxtLink>
        <button class="rounded-control px-3 py-3 text-left text-sm text-muted hover:bg-subtle" :disabled="auth.pending.value" @click="logout">Выйти</button>
        <UiFeedback v-if="failure" tone="error" class="col-span-full">Не удалось выйти. Попробуйте снова.</UiFeedback>
      </nav>
      <section :key="auth.customer.value.id" class="min-w-0 space-y-5 [overflow-wrap:anywhere]">
        <NuxtPage />
      </section>
    </div>
  </main>
</template>
