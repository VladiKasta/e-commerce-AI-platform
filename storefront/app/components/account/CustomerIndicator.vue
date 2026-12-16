<script setup lang="ts">
import { useSessionCustomer } from '~/utils/private-commerce'
import { authReturnPath } from '~/utils/auth-navigation'
const auth = useAuth()
const route = useRoute()
const busy = ref(false), failure = ref('')
await useSessionCustomer()
async function logout() {
  if (busy.value) return
  busy.value = true; failure.value = ''
  try { await auth.logout(); await navigateTo('/login') }
  catch { failure.value = 'Не удалось выйти. Попробуйте снова.' }
  finally { busy.value = false }
}
</script>
<template>
  <span v-if="auth.pending.value && !auth.loggedIn.value" role="status">Проверяем вход…</span>
  <span v-else-if="auth.error.value && auth.error.value.statusCode !== 401" role="status">Сессия недоступна <button type="button" class="store-text-link" @click="auth.refresh()">Повторить</button></span>
  <div v-else-if="auth.loggedIn.value" class="inline-flex min-h-11 items-center overflow-hidden rounded-control border border-line">
    <NuxtLink to="/account" class="inline-flex min-h-11 items-center px-3 text-sm text-ink transition-colors hover:bg-subtle">Личный кабинет</NuxtLink>
    <button type="button" :disabled="busy" class="min-h-11 border-l border-line px-3 text-sm text-muted transition-colors enabled:hover:bg-subtle disabled:opacity-50" @click="logout">Выйти</button>
  </div>
  <NuxtLink v-else :to="{ path: '/login', query: { return: authReturnPath(route.fullPath) } }" class="inline-flex min-h-11 items-center justify-center rounded-control border border-line px-3 text-sm text-ink transition-colors hover:bg-subtle">Войти</NuxtLink>
  <span v-if="failure" role="alert">{{ failure }}</span>
</template>
