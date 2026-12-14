<script setup lang="ts">
const auth = useAuth()
const route = useRoute()
const email = ref(''), password = ref(''), confirmation = ref('')
const hasLink = ref(Boolean(route.query.token)), captured = ref(false)
let token = ''
const busy = ref(false), failure = ref(''), success = ref(false)
onMounted(async () => {
  token = typeof route.query.token === 'string' ? route.query.token : ''
  captured.value = true
  if (route.query.token || route.query.email) {
    const { token: _token, email: _email, ...query } = route.query
    await navigateTo({ path: '/reset-password', query }, { replace: true })
  }
})
onBeforeUnmount(() => { token = ''; password.value = ''; confirmation.value = '' })
async function submit() {
  if (busy.value || auth.pending.value) return
  failure.value = ''
  if (hasLink.value && password.value !== confirmation.value) { failure.value = 'Пароли не совпадают.'; return }
  if (hasLink.value && !token) { failure.value = 'Ссылка недействительна. Запросите новое письмо.'; return }
  busy.value = true
  try {
    if (hasLink.value) { await auth.resetPassword(token, password.value); token = '' }
    else await auth.requestPasswordReset(email.value.trim())
    success.value = true
  } catch {
    failure.value = auth.error.value?.statusCode === 429 ? 'Слишком много попыток. Попробуйте позже.' : hasLink.value ? 'Не удалось изменить пароль. Ссылка могла истечь или уже использована. Запросите новое письмо.' : 'Сервис временно недоступен. Попробуйте позже.'
  } finally { busy.value = false; password.value = ''; confirmation.value = '' }
}
if (import.meta.server) {
  useResponseHeader('referrer-policy').value = 'no-referrer'
  // Nuxt otherwise serializes the full request URL, including the reset proof.
  // The client reads the original URL once on mount and replaces its history entry.
  useNuxtApp().payload.path = route.path
}
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })
useSeoContent().compose({ title: 'Восстановление пароля', path: '/reset-password', seo: { robotsIndex: false, robotsFollow: false } })
</script>
<template>
  <main class="mx-auto w-full max-w-lg flex-1 space-y-5 px-4 py-10">
    <h1 class="text-3xl font-semibold">{{ hasLink ? 'Новый пароль' : 'Восстановление пароля' }}</h1>
    <UiFeedback v-if="success" tone="success">{{ hasLink ? 'Пароль изменён. Теперь можно войти с новым паролем.' : 'Если аккаунт существует, мы отправили письмо с инструкцией. Проверьте почту.' }}</UiFeedback>
    <form v-else class="space-y-4 rounded-card border border-line bg-surface p-5" @submit.prevent="submit">
      <fieldset :disabled="busy || auth.pending.value || (hasLink && !captured)" class="min-w-0 space-y-4">
        <template v-if="hasLink"><label class="block text-sm">Новый пароль<input v-model="password" type="password" autocomplete="new-password" required class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label><label class="block text-sm">Повторите пароль<input v-model="confirmation" type="password" autocomplete="new-password" required class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label></template>
        <label v-else class="block text-sm">Email<input v-model="email" type="email" autocomplete="email" required maxlength="254" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
        <UiFeedback v-if="failure" tone="error">{{ failure }}</UiFeedback>
        <UiButton type="submit" :pending="busy || auth.pending.value">{{ hasLink ? 'Сохранить новый пароль' : 'Отправить инструкцию' }}</UiButton>
      </fieldset>
    </form>
    <div class="flex flex-wrap gap-4"><NuxtLink to="/login" class="store-text-link">Войти</NuxtLink><NuxtLink v-if="hasLink" to="/reset-password" external class="store-text-link">Запросить новое письмо</NuxtLink></div>
  </main>
</template>
