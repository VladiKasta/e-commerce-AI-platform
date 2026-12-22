import type { HttpTypes } from '@medusajs/types'
import type { ProductReviewStatistics } from '#shared/types/product-reviews'

/** Keep configured value order, but show only values used by actual variants. */
export function productVariantOptions(product: HttpTypes.StoreProduct) {
  return (product.options ?? []).map(option => ({
    ...option,
    values: (option.values ?? []).filter(value =>
      product.variants?.some(variant => variant.options?.some(
        item => item.option_id === option.id && item.value === value.value,
      )),
    ),
  })).filter(option => option.values.length > 0)
}

/** Presentation only: all amounts and availability come from Medusa/useProductVariants. */
export function productStructuredData(product: HttpTypes.StoreProduct, selected: HttpTypes.StoreProductVariant | null, inStock: boolean | null, url: string, stats?: ProductReviewStatistics) {
  const price = selected?.calculated_price
  const amount = price?.calculated_amount
  const currency = price?.currency_code
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: product.title, description: product.description ?? undefined,
    image: product.images?.length ? product.images.map(image => image.url) : product.thumbnail ? [product.thumbnail] : undefined,
    sku: selected?.sku ?? undefined, url,
    offers: typeof amount === 'number' && Number.isFinite(amount) && currency ? {
      '@type': 'Offer', price: amount, priceCurrency: currency.toUpperCase(), url,
      availability: inStock === null ? undefined : inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    } : undefined,
    aggregateRating: stats && stats.count > 0 && stats.average >= 1 && stats.average <= 5 ? { '@type': 'AggregateRating', ratingValue: stats.average, reviewCount: stats.count, bestRating: 5, worstRating: 1 } : undefined,
  }
}
export function reviewSubmissionError(status?: number): string {
  if (status === 401) return 'Для отправки отзыва войдите в аккаунт покупателя.'
  if (status === 403) return 'Отзыв доступен только покупателю с подтверждённой покупкой этого товара.'
  if (status === 409) return 'Ваш отзыв об этом товаре уже существует.'
  if (status === 429) return 'Слишком много попыток. Попробуйте позже.'
  if (status === 400) return 'Проверьте оценку, заголовок и текст отзыва.'
  return 'Не удалось отправить отзыв. Попробуйте ещё раз.'
}
