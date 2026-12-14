<script setup lang="ts">
import { usePublicCommerceQuery } from '~/utils/commerce-query'
import { fetchCartProducts } from '~/utils/cart-products'
import { checkoutAddress, checkoutAddressReady } from '~/utils/checkout-presentation'
const cart = useCart()
await cart.refresh()
const customer = useCustomer()
await customer.me()
const commerce = useCommerce()
const details = usePublicCommerceQuery('cart-products', () => ({ ids: [...new Set((cart.data.value?.items ?? []).map(item => item.product_id).filter((id): id is string => Boolean(id)))].sort(), region: cart.data.value?.region_id }), ({ ids, region }, signal) => fetchCartProducts(commerce, ids, region, signal))
await details
const products = computed(() => new Map((details.data.value?.products ?? []).map(product => [product.id, product])))
const { regions } = useStore()
const countryOptions = computed(() => (regions.value.find(region => region.id === cart.data.value?.region_id)?.countries ?? []).flatMap(country => country.iso_2 ? [{ value: country.iso_2, label: country.display_name ?? country.name ?? country.iso_2.toUpperCase() }] : []))
const billingCountries = computed(() => {
  const countries = regions.value.flatMap(region => (region.countries ?? []).flatMap(country => country.iso_2 ? [{ value: country.iso_2, label: country.display_name ?? country.name ?? country.iso_2.toUpperCase() }] : []))
  return [...new Map(countries.map(country => [country.value, country])).values()]
})
const email = ref(cart.data.value?.email ?? '')
const shippingAddress = ref(checkoutAddress(cart.data.value?.shipping_address))
const billingAddress = ref(checkoutAddress(cart.data.value?.billing_address))
const sameBilling = ref(!cart.data.value?.billing_address || JSON.stringify(billingAddress.value) === JSON.stringify(shippingAddress.value))
if (customer.data.value) {
  const profile = customer.data.value
  if (!email.value) email.value = profile.email
  if (!cart.data.value?.shipping_address) {
    shippingAddress.value = checkoutAddress(profile.addresses.find(address => address.is_default_shipping))
    shippingAddress.value.first_name ||= profile.first_name ?? ''
    shippingAddress.value.last_name ||= profile.last_name ?? ''
    shippingAddress.value.phone ||= profile.phone ?? ''
  }
  if (!cart.data.value?.billing_address) {
    const address = profile.addresses.find(address => address.is_default_billing)
    if (address) { billingAddress.value = checkoutAddress(address); sameBilling.value = false }
  }
}
function chooseAddress(event: Event) {
  const address = customer.data.value?.addresses.find(item => item.id === (event.target as HTMLSelectElement).value)
  if (address) shippingAddress.value = checkoutAddress(address)
}
function input() { return { email: email.value.trim(), shipping: { ...shippingAddress.value }, billing: { ...(sameBilling.value ? shippingAddress.value : billingAddress.value) } } }
const saved = ref(JSON.stringify(input()))
const dirty = computed(() => JSON.stringify(input()) !== saved.value)
const busy = ref(false), failure = ref(''), notice = ref('')
const shippingBusy = ref(false)
const disabled = computed(() => busy.value || shippingBusy.value || cart.pending.value)
const ready = computed(() => Boolean(cart.data.value?.email && checkoutAddressReady(cart.data.value.shipping_address)))
function hydrate() {
  email.value = cart.data.value?.email ?? ''
  shippingAddress.value = checkoutAddress(cart.data.value?.shipping_address)
  billingAddress.value = checkoutAddress(cart.data.value?.billing_address)
  sameBilling.value = !cart.data.value?.billing_address || JSON.stringify(billingAddress.value) === JSON.stringify(shippingAddress.value)
  saved.value = JSON.stringify(input())
}
async function save() {
  if (disabled.value || !cart.data.value?.items.length) return
  busy.value = true; failure.value = ''; notice.value = ''
  const value = input()
  try { await cart.updateContact(value.email, value.shipping, value.billing); hydrate(); notice.value = 'Контактные данные и адрес сохранены.' }
  catch { failure.value = 'Не удалось сохранить данные. Проверьте email, адрес и доступность товаров. Исправьте данные и повторите попытку.' }
  finally { busy.value = false }
}
async function refresh() {
  if (busy.value) return
  busy.value = true; failure.value = ''; notice.value = ''
  const keepDraft = dirty.value
  try { await cart.refresh(); if (!keepDraft && cart.data.value) hydrate() }
  finally { busy.value = false }
}
useSeoContent().compose({ title: 'Оформление заказа', path: '/checkout', seo: { robotsIndex: false, robotsFollow: true } })
</script>
<template>
  <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
    <h1 class="text-3xl font-semibold">Оформление заказа</h1>
    <UiFeedback class="mt-5">Оплата пока не подключена. Завершение заказа недоступно — заказ не будет создан.</UiFeedback>
    <p v-if="cart.pending.value && !cart.data.value" role="status" class="mt-5">Загрузка корзины…</p>
    <UiFeedback v-if="cart.error.value && !cart.data.value" tone="error" class="mt-5">Не удалось загрузить корзину.<UiButton variant="secondary" :pending="busy" @click="refresh">Повторить</UiButton></UiFeedback>
    <div v-else-if="!cart.pending.value && !cart.data.value?.items.length" class="mt-8 space-y-4"><p>Ваша корзина пуста.</p><NuxtLink to="/catalog" class="store-text-link">Перейти в каталог</NuxtLink></div>
    <div v-else-if="cart.data.value?.items.length" class="mt-8 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div class="min-w-0 space-y-6">
        <form class="space-y-5 rounded-card border border-line bg-surface p-5" @submit.prevent="save">
          <h2 class="text-xl font-semibold">Контактные данные и адрес</h2>
          <p class="text-sm text-muted">Поля со звёздочкой обязательны. Сохраните данные, чтобы восстановить их после перезагрузки.</p>
          <label class="block text-sm">Email *<input v-model="email" type="email" autocomplete="email" required maxlength="254" :disabled="disabled" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
          <label v-if="customer.data.value?.addresses.length" class="block text-sm">Сохранённый адрес<select :disabled="disabled" class="mt-1 min-h-11 w-full rounded-control border border-line bg-surface px-3" @change="chooseAddress"><option value="">Выберите адрес</option><option v-for="address in customer.data.value.addresses" :key="address.id" :value="address.id">{{ address.city }}, {{ address.address_1 }}</option></select></label>
          <fieldset class="min-w-0 space-y-4"><legend class="mb-3 font-semibold">Адрес доставки</legend><CheckoutAddressFields v-model="shippingAddress" prefix="shipping" :countries="countryOptions" :disabled="disabled" /></fieldset>
          <p v-if="!countryOptions.length" role="status" class="text-sm text-warning">Список стран региона недоступен. Обновите страницу или повторите попытку позже.</p>
          <label class="flex min-h-11 items-center gap-3 text-sm"><input v-model="sameBilling" type="checkbox" :disabled="disabled">Адрес плательщика совпадает с адресом доставки</label>
          <fieldset v-if="!sameBilling" class="min-w-0 space-y-4"><legend class="mb-3 font-semibold">Адрес плательщика</legend><CheckoutAddressFields v-model="billingAddress" prefix="billing" :countries="billingCountries" :disabled="disabled" /></fieldset>
          <UiFeedback v-if="failure" tone="error">{{ failure }}</UiFeedback><UiFeedback v-if="notice" tone="success">{{ notice }}</UiFeedback>
          <UiButton type="submit" :pending="busy" :disabled="disabled || !countryOptions.length">Сохранить контакты и адрес</UiButton>
          <p v-if="dirty" role="status" class="text-sm text-warning">Есть несохранённые изменения. До сохранения доставка не обновляется.</p>
        </form>
        <CheckoutShipping :ready="ready" :dirty="dirty" :disabled="disabled" @pending="shippingBusy = $event" />
        <p><NuxtLink to="/cart" class="store-text-link">Изменить состав корзины</NuxtLink></p>
      </div>
      <aside class="min-w-0 space-y-5 self-start" aria-label="Текущий состав и итог">
        <section class="space-y-3" aria-label="Позиции заказа"><h2 class="text-xl font-semibold">Товары</h2>
          <UiFeedback v-if="details.error.value" tone="warning">Сведения о товарах временно недоступны. Суммы показаны по корзине.<UiButton variant="secondary" @click="details.refresh()">Повторить</UiButton></UiFeedback>
          <CartLineItem v-for="item in cart.data.value.items" :key="item.id" :item="item" :product="products.get(item.product_id ?? '')" :currency="cart.data.value.currency_code" :disabled="true" :details-pending="details.pending.value" readonly />
        </section>
        <section v-if="cart.data.value.promotions.length" class="rounded-card border border-line p-4" aria-label="Применённые промокоды"><p v-for="(promotion,index) in cart.data.value.promotions" :key="promotion.code ?? index">{{ promotion.code ?? 'Предложение магазина' }}</p></section>
        <CartSummary :cart="cart.data.value" :disabled="true" checkout />
      </aside>
    </div>
  </main>
</template>
