<script setup lang="ts">
import { reviewSubmissionError } from '~/utils/product-presentation'
const props = defineProps<{ productId: string }>()
const submission = useProductReviewSubmission(() => props.productId)
const rating = ref('5'), title = ref(''), body = ref('')
const localError = ref('')
const sending = ref(false)
const statuses = { pending: 'Отзыв отправлен на модерацию. После публикации он появится на сайте.', published: 'Ваш отзыв опубликован.', unpublished: 'Ваш отзыв сейчас не опубликован.', rejected: 'Отзыв не прошёл модерацию.' }
watch(() => props.productId, () => { rating.value = '5'; title.value = ''; body.value = ''; localError.value = '' })
async function submit() {
  if (sending.value || submission.pending.value) return
  if (!title.value.trim() || !body.value.trim()) { localError.value = 'Заполните заголовок и текст отзыва.'; return }
  localError.value = ''; sending.value = true
  try { await submission.submit({ rating: Number(rating.value), title: title.value.trim(), body: body.value.trim() }) }
  catch { localError.value = reviewSubmissionError(submission.error.value?.statusCode) }
  finally { sending.value = false }
}
</script>
<template>
  <UiFeedback v-if="submission.data.value" :tone="submission.data.value.review.status === 'rejected' ? 'warning' : 'success'">{{ statuses[submission.data.value.review.status] }}</UiFeedback>
  <form v-else class="space-y-4" @submit.prevent="submit">
    <label class="block text-sm">Ваша оценка<select v-model="rating" class="mt-1 min-h-11 w-full rounded-control border border-line bg-surface px-3" required><option v-for="value in [5,4,3,2,1]" :key="value" :value="String(value)">{{ value }}</option></select></label>
    <label class="block text-sm">Заголовок<input v-model="title" type="text" required maxlength="150" class="mt-1 min-h-11 w-full rounded-control border border-line px-3"></label>
    <label class="block text-sm">Текст отзыва<textarea v-model="body" required maxlength="5000" rows="5" class="mt-1 w-full rounded-control border border-line px-3 py-2" /></label>
    <UiFeedback v-if="localError" tone="error">{{ localError }}</UiFeedback>
    <UiButton type="submit" :pending="sending || submission.pending.value">Отправить отзыв</UiButton>
    <p class="text-sm text-muted">Покупку проверяет магазин. Отзыв появится после модерации.</p>
  </form>
</template>
