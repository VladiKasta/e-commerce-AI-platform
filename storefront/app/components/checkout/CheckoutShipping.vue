<script setup lang="ts">
const props = defineProps<{ ready: boolean; dirty: boolean; disabled: boolean }>()
const emit = defineEmits<{ pending: [value: boolean] }>()
const cart = useCart()
const shipping = useShipping()
const { formatPrice } = useStore()
const pending = ref(false), failure = ref('')
const selected = computed(() => shipping.selectedOption.value)
const available = computed(() => selected.value && shipping.data.value.some(option => option.id === selected.value?.shipping_option_id))
async function select(id: string) {
  if (!props.ready || props.dirty || props.disabled || pending.value) return
  const revision = cart.revision.value
  const option = shipping.data.value.find(option => option.id === id)
  if (!option) return
  pending.value = true; emit('pending', true); failure.value = ''
  try {
    if (option.price_type === 'calculated') await shipping.calculate(id)
    if (cart.revision.value !== revision || props.dirty) { failure.value = 'Корзина или адрес изменились. Обновите способы доставки.'; return }
    await shipping.select(id)
    await shipping.refresh()
  } catch { failure.value = 'Не удалось выбрать доставку. Обновите способы и попробуйте снова.' }
  finally { pending.value = false; emit('pending', false) }
}
</script>
<template>
  <section class="space-y-4 rounded-card border border-line bg-surface p-5" aria-label="Способы доставки">
    <h2 class="text-xl font-semibold">Доставка</h2>
    <p v-if="!ready || dirty" class="text-sm text-muted">Сохраните контактные данные и адрес, чтобы выбрать доставку.</p>
    <template v-else>
      <p v-if="shipping.pending.value" role="status">Обновляем способы доставки…</p>
      <UiFeedback v-if="failure || shipping.error.value" tone="error">{{ failure || 'Не удалось загрузить способы доставки.' }} <UiButton variant="secondary" :disabled="disabled || pending" @click="failure = ''; shipping.refresh()">Повторить</UiButton></UiFeedback>
      <p v-else-if="!shipping.pending.value && !shipping.data.value.length" role="status">Для этого адреса и состава корзины доставка недоступна.</p>
      <p v-if="selected && !available && !shipping.pending.value && !shipping.error.value && !failure" role="status" class="text-sm text-warning">Ранее выбранная доставка больше не доступна для текущего адреса. Выберите другой способ. Итог пока содержит прежний расчёт магазина.</p>
      <p v-else-if="selected && available" role="status" class="text-sm">Выбрано: {{ selected.name }} · {{ formatPrice(cart.data.value?.shipping_total, cart.data.value?.currency_code) }}</p>
      <ul class="space-y-3"><li v-for="option in shipping.data.value" :key="option.id" class="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line p-3">
        <div class="min-w-0"><p class="break-words font-semibold">{{ option.name }}</p><p class="text-sm text-muted">{{ option.price_type === 'calculated' ? 'Стоимость рассчитывается при выборе' : formatPrice(option.amount, cart.data.value?.currency_code) }}</p></div>
        <UiButton variant="secondary" :disabled="disabled || pending || shipping.pending.value" :aria-pressed="selected?.shipping_option_id === option.id" :aria-label="`Выбрать доставку ${option.name}`" @click="select(option.id)">{{ selected?.shipping_option_id === option.id ? 'Выбрано' : 'Выбрать' }}</UiButton>
      </li></ul>
    </template>
  </section>
</template>
