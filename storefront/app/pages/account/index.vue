<script setup lang="ts">
const customer = useCustomer()
const draft = reactive({
  first_name: customer.data.value?.first_name ?? '',
  last_name: customer.data.value?.last_name ?? '',
  phone: customer.data.value?.phone ?? '',
})
const fields = [
  ['first_name', 'Имя', 'given-name'],
  ['last_name', 'Фамилия', 'family-name'],
  ['phone', 'Телефон', 'tel'],
] as const
const saved = ref(false), error = ref('')
async function save() {
  if (customer.pending.value) return
  saved.value = false
  error.value = ''
  if (!draft.first_name || !draft.last_name) { error.value = 'Введите имя и фамилию.'; return }
  if (draft.phone && (!/^\+?[\d ()-]+$/.test(draft.phone) || draft.phone.replace(/\D/g, '').length < 5)) { error.value = 'Проверьте телефон.'; return }
  try {
    await customer.update({ ...draft })
    saved.value = true
  } catch {
    if (customer.error.value?.statusCode === 401) await customer.refresh()
    else error.value = 'Не удалось сохранить профиль. Проверьте данные и повторите попытку.'
  }
}
</script>
<template>
  <div class="max-w-2xl space-y-5">
    <h2 class="text-2xl font-semibold">Профиль</h2>
    <form class="space-y-5 rounded-card border border-line bg-surface p-5" @submit.prevent="save" @input="saved = false; error = ''">
      <p class="text-sm text-muted">Email<br><span class="text-base text-ink">{{ customer.data.value?.email }}</span></p>
      <fieldset :disabled="customer.pending.value" class="grid min-w-0 gap-4 sm:grid-cols-2">
        <label v-for="[key, label, autocomplete] in fields" :key="key" class="min-w-0 text-sm">{{ label }}
          <input v-model.trim="draft[key]" :autocomplete="autocomplete" :type="key === 'phone' ? 'tel' : 'text'" :required="key !== 'phone'" maxlength="100" class="mt-1 min-h-11 w-full rounded-control border border-line px-3">
        </label>
      </fieldset>
      <UiFeedback v-if="error" tone="error">{{ error }}</UiFeedback>
      <UiFeedback v-if="saved" tone="success">Профиль сохранён.</UiFeedback>
      <UiButton type="submit" :pending="customer.pending.value">Сохранить</UiButton>
    </form>
    <NuxtLink class="store-text-link" to="/reset-password">Восстановить пароль</NuxtLink>
  </div>
</template>
