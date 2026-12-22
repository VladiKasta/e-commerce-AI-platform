import { describe, expect, it } from 'vitest'
import type { HttpTypes } from '@medusajs/types'
import { productStructuredData, productVariantOptions, reviewSubmissionError } from '../../app/utils/product-presentation'
import { jsonLd } from '../../app/utils/cms'

// Only the fields consumed by presentation are relevant; no Medusa implementation is mocked here.
const product = { title: '</script>Phone', description: 'Description', images: [], thumbnail: null } as HttpTypes.StoreProduct
const variant = { sku: 'PHONE', calculated_price: { calculated_amount: 0, original_amount: 10, currency_code: 'rub' } } as HttpTypes.StoreProductVariant

describe('product option presentation', () => {
  it('hides unused sizes, preserves order and includes existing out-of-stock variants', () => {
    const source = {
      options: [{ id: 'size', values: ['L', 'M', 'S', 'XL'].map(value => ({ value })) }],
      variants: [
        { options: [{ option_id: 'size', value: 'M' }], inventory_quantity: 0 },
        { options: [{ option_id: 'size', value: 'XL' }] },
        { options: [{ option_id: 'other', value: 'L' }] },
      ],
    } as HttpTypes.StoreProduct
    expect(productVariantOptions(source)[0]?.values.map(item => item.value)).toEqual(['M', 'XL'])
    expect(source.options?.[0]?.values).toHaveLength(4)
    source.variants = []
    expect(productVariantOptions(source)).toEqual([])
  })
})

describe('product structured presentation', () => {
  it('omits unknown prices, availability and ratings rather than fabricating them', () => {
    const result = productStructuredData(product, null, null, 'https://store.test/product/phone')
    expect(result.offers).toBeUndefined(); expect(result.aggregateRating).toBeUndefined(); expect(result.image).toBeUndefined()
  })
  it('preserves zero prices and uses only actual variant availability', () => {
    expect(productStructuredData(product, variant, false, '/phone').offers).toMatchObject({ price: 0, priceCurrency: 'RUB', availability: 'https://schema.org/OutOfStock' })
    expect(productStructuredData(product, variant, null, '/phone').offers?.availability).toBeUndefined()
    expect(productStructuredData(product, variant, true, '/phone').offers?.availability).toBe('https://schema.org/InStock')
  })
  it('emits aggregateRating only from nonempty valid published statistics and escapes script text', () => {
    const empty = { count: 0, average: 0, distribution: {} }
    expect(productStructuredData(product, variant, true, '/phone', empty).aggregateRating).toBeUndefined()
    const result = productStructuredData(product, variant, true, '/phone', { count: 3, average: 4.5, distribution: {} })
    expect(result.aggregateRating).toMatchObject({ ratingValue: 4.5, reviewCount: 3 })
    expect(jsonLd(result)).not.toContain('</script>')
    expect(JSON.parse(jsonLd(result)).name).toBe(product.title)
  })
  it('uses safe operation-specific errors instead of rendering upstream details', () => {
    expect(reviewSubmissionError(401)).toContain('войдите')
    expect(reviewSubmissionError(403)).toContain('подтверждённой')
    expect(reviewSubmissionError(409)).toContain('существует')
    expect(reviewSubmissionError(429)).toContain('позже')
    expect(reviewSubmissionError(503)).toBe('Не удалось отправить отзыв. Попробуйте ещё раз.')
  })
})
