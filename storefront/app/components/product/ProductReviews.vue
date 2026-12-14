<script setup lang="ts">
import type { UseProductReviewsReturn } from '~/composables/useProductReviews'
const props = defineProps<{ productId: string; reviews: UseProductReviewsReturn; page: number }>()
const emit = defineEmits<{ page: [value: number] }>()
const auth = useAuth()
const route = useRoute()
</script>
<template>
  <section class="mt-12 space-y-6 border-t border-line pt-8" aria-labelledby="product-reviews-heading">
    <h2 id="product-reviews-heading" class="text-2xl font-semibold">Отзывы покупателей</h2>
    <UiFeedback v-if="reviews.error.value" tone="error">Не удалось загрузить отзывы. <UiButton variant="secondary" @click="reviews.refresh()">Повторить</UiButton></UiFeedback>
    <p v-else-if="reviews.pending.value" role="status">Загрузка отзывов…</p>
    <template v-else-if="reviews.data.value">
      <p v-if="reviews.data.value.stats.count">Средняя оценка: {{ reviews.data.value.stats.average.toFixed(1) }} из 5 · Опубликовано отзывов: {{ reviews.data.value.stats.count }}</p>
      <p v-else>Отзывов пока нет.</p>
      <article v-for="review in reviews.data.value.reviews" :key="review.id" class="space-y-2 rounded-card border border-line bg-surface p-4">
        <h3 class="break-words font-semibold">{{ review.title }}</h3>
        <p class="text-sm text-muted">Оценка: {{ review.rating }} из 5 <span v-if="review.verified_purchase">· Подтверждённая покупка</span></p>
        <p class="whitespace-pre-line break-words">{{ review.body }}</p>
        <div v-if="review.store_reply" class="border-l-2 border-line pl-4"><p class="text-sm font-semibold">Ответ магазина</p><p class="whitespace-pre-line break-words">{{ review.store_reply }}</p></div>
      </article>
      <nav v-if="reviews.data.value.count > 20" aria-label="Пагинация отзывов" class="flex flex-wrap items-center gap-3">
        <UiButton variant="secondary" :disabled="page <= 1" @click="emit('page', props.page - 1)">Предыдущие отзывы</UiButton><span>Страница {{ page }}</span><UiButton variant="secondary" :disabled="page * 20 >= reviews.data.value.count" @click="emit('page', props.page + 1)">Следующие отзывы</UiButton>
      </nav>
    </template>
    <div class="max-w-xl space-y-4">
      <h3 class="text-lg font-semibold">Оставить отзыв</h3>
      <p v-if="auth.pending.value" role="status">Проверяем вход…</p>
      <UiFeedback v-else-if="auth.error.value && auth.error.value.statusCode !== 401" tone="warning">Не удалось проверить вход. <UiButton variant="secondary" @click="auth.refresh()">Повторить</UiButton></UiFeedback>
      <p v-else-if="!auth.loggedIn.value" class="text-muted">Для отправки отзыва <NuxtLink :to="{ path: '/login', query: { return: route.fullPath } }" class="store-text-link">войдите в аккаунт покупателя</NuxtLink>.</p>
      <ProductReviewForm v-else :key="productId" :product-id="productId" />
    </div>
  </section>
</template>
