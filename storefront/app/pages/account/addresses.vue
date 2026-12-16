<script setup lang="ts">
import type { CustomerView } from '#shared/types/private-commerce'
import { addressCountries, checkoutAddress, checkoutAddressReady } from '~/utils/checkout-presentation'
const customer = useCustomer()
const { addresses, pending } = customer
const { regions } = useStore()
const countries = computed(() => addressCountries(regions.value))
const draft = ref(checkoutAddress())
const editing = ref<string | null>(null)
const shipping = ref(false), billing = ref(false)
const error = ref(''), success = ref('')
function edit(address?: CustomerView['addresses'][number]) {
  error.value = success.value = ''
  editing.value = address?.id ?? ''
  draft.value = checkoutAddress(address)
  shipping.value = Boolean(address?.is_default_shipping)
  billing.value = Boolean(address?.is_default_billing)
}
async function submit(removeId?: string) {
  if (pending.value || (removeId && !window.confirm('Удалить этот адрес из адресной книги?'))) return
  error.value = success.value = ''
  try {
    if (removeId) await addresses.remove(removeId)
    else {
      const input = { ...draft.value, is_default_shipping: shipping.value, is_default_billing: billing.value }
      if (!checkoutAddressReady(input)) { error.value = 'Заполните обязательные поля.'; return }
      if (editing.value) await addresses.update(editing.value, input)
      else await addresses.create(input)
    }
    editing.value = null
    success.value = removeId ? 'Адрес удалён.' : 'Адрес сохранён.'
  } catch {
    if (customer.error.value?.statusCode === 401) await customer.refresh()
    else error.value = 'Не удалось изменить адресную книгу. Повторите попытку.'
  }
}
</script>
<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-2xl font-semibold">Адресная книга</h2>
      <UiButton v-if="editing === null" :disabled="pending" @click="edit()">Добавить адрес</UiButton>
    </div>
    <UiFeedback v-if="error" tone="error">{{ error }}</UiFeedback>
    <UiFeedback v-if="success" tone="success">{{ success }}</UiFeedback>
    <form v-if="editing !== null" class="space-y-4 rounded-card border border-line bg-surface p-4" @submit.prevent="submit()">
      <h3 class="font-semibold">{{ editing ? 'Редактирование адреса' : 'Новый адрес' }}</h3>
      <CheckoutAddressFields v-model="draft" prefix="shipping" :countries="countries" :disabled="pending" />
      <label class="block"><input v-model="shipping" type="checkbox" :disabled="pending"> Основной адрес доставки</label>
      <label class="block"><input v-model="billing" type="checkbox" :disabled="pending"> Основной адрес плательщика</label>
      <div class="flex flex-wrap gap-3">
        <UiButton type="submit" :pending="pending">Сохранить</UiButton>
        <UiButton variant="secondary" :disabled="pending" @click="editing = null; error = ''">Отмена</UiButton>
      </div>
    </form>
    <p v-else-if="!addresses.data.value.length">Сохранённых адресов пока нет.</p>
    <div v-else class="grid gap-4 lg:grid-cols-2">
      <article v-for="address in addresses.data.value" :key="address.id" class="min-w-0 space-y-3 rounded-card border border-line bg-surface p-4">
        <AccountAddress :address="address" />
        <p v-if="address.is_default_shipping" class="text-sm text-success">Основной адрес доставки</p>
        <p v-if="address.is_default_billing" class="text-sm text-success">Основной адрес плательщика</p>
        <div class="flex flex-wrap gap-4">
          <UiButton variant="secondary" :disabled="pending" @click="edit(address)">Изменить</UiButton>
          <button class="min-h-11 text-sm text-danger" :disabled="pending" @click="submit(address.id)">Удалить</button>
        </div>
      </article>
    </div>
  </div>
</template>
