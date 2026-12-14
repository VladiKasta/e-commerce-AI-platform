<script setup lang="ts">
import { authReturnPath } from '~/utils/auth-navigation'
const props = defineProps<{ mode: 'login' | 'register' }>()
const auth = useAuth()
const route = useRoute()
const email = ref(''), password = ref(''), confirmation = ref(''), firstName = ref(''), lastName = ref('')
const busy = ref(false), failure = ref('')
const destination = computed(() => authReturnPath(route.query.return))
async function submit() {
  if (busy.value || auth.pending.value) return
  failure.value = ''
  if (props.mode === 'register' && password.value !== confirmation.value) { failure.value = 'Пароли не совпадают.'; return }
  busy.value = true
  try {
    if (props.mode === 'register') await auth.register({ email: email.value.trim(), password: password.value, first_name: firstName.value.trim(), last_name: lastName.value.trim() })
    else await auth.login(email.value.trim(), password.value)
    password.value = ''; confirmation.value = ''
    await navigateTo(destination.value)
  } catch {
    failure.value = auth.error.value?.statusCode === 429 ? 'Слишком много попыток. Попробуйте позже.' : props.mode === 'login' ? 'Не удалось войти. Проверьте email и пароль или попробуйте позже.' : 'Не удалось зарегистрироваться. Попробуйте войти, восстановить доступ или повторите позже.'
  } finally { busy.value = false; password.value = ''; confirmation.value = '' }
}
</script>
<template>
  <section class="mx-auto max-w-lg space-y-5">
    <h1 class="text-3xl font-semibold">{{ mode === 'login' ? 'Вход' : 'Регистрация' }}</h1>
    <form class="space-y-4 rounded-card border border-line bg-surface p-5" @submit.prevent="submit">
      <fieldset :disabled="busy || auth.pending.value" class="min-w-0 space-y-4">
        <label v-if="mode === 'register'" class="block text-sm">Имя<input v-model="firstName" autocomplete="given-name" maxlength="255" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <label v-if="mode === 'register'" class="block text-sm">Фамилия<input v-model="lastName" autocomplete="family-name" maxlength="255" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <label class="block text-sm">Email<input v-model="email" type="email" autocomplete="username" required maxlength="254" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <label class="block text-sm">Пароль<input v-model="password" type="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" required class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <label v-if="mode === 'register'" class="block text-sm">Повторите пароль<input v-model="confirmation" type="password" autocomplete="new-password" required class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <UiFeedback v-if="failure" tone="error">{{ failure }}</UiFeedback>
        <UiButton type="submit" :pending="busy || auth.pending.value">{{ mode === 'login' ? 'Войти' : 'Зарегистрироваться' }}</UiButton>
      </fieldset>
    </form>
    <div class="flex flex-wrap gap-4 text-sm"><NuxtLink :to="{ path: mode === 'login' ? '/register' : '/login', query: { return: destination } }" class="store-text-link">{{ mode === 'login' ? 'Создать аккаунт' : 'Уже есть аккаунт' }}</NuxtLink><NuxtLink to="/reset-password" class="store-text-link">Забыли пароль?</NuxtLink></div>
  </section>
</template>
