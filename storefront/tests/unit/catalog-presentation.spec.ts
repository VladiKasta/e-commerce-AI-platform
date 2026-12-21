import { describe, expect, it } from 'vitest'
import { catalogCanonicalPath, catalogIsFiltered, catalogSelectedFilters, catalogSortLabels, catalogBounds } from '../../app/utils/catalog-presentation'
import type { CatalogFacet } from '#shared/types/catalog'

describe('catalog presentation policy', () => {
  it('keeps canonical deterministic, excludes external query parameters and preserves zero/false', () => {
    expect(catalogCanonicalPath({ category: 'телефоны', filter: { color: ['Чёрный'] }, price_min: 0, in_stock: false, limit: 24, offset: 24 })).toBe('/catalog?category=%D1%82%D0%B5%D0%BB%D0%B5%D1%84%D0%BE%D0%BD%D1%8B&filter%5Bcolor%5D=%D0%A7%D1%91%D1%80%D0%BD%D1%8B%D0%B9&in_stock=false&limit=24&page=2&price_min=0')
    expect(catalogCanonicalPath({ limit: 12, offset: 0 })).toBe('/catalog')
  })
  it('indexes only the base catalog or one unfiltered category/collection', () => {
    for (const query of [{}, { category: 'a' }, { collection: 'b' }, { limit: 12, offset: 0 }]) expect(catalogIsFiltered(query)).toBe(false)
    for (const query of [{ price_min: 0 }, { in_stock: false }, { sort: 'newest' as const }, { category: 'a', collection: 'b' }, { filter: { size: ['S'] } }, { offset: 12 }, { limit: 24 }, { q: 'a' }]) expect(catalogIsFiltered(query)).toBe(true)
  })
  it('removes one selection without losing siblings and renders backend labels without computing counts', () => {
    const facets: CatalogFacet[] = [{ code: 'color', label: 'Цвет', type: 'color', options: [{ value: 'black', label: 'Чёрный', selected: true, count: 2 }] }]
    const query = { price_min: 0, in_stock: false, filter: { color: ['black', 'white'], missing: ['legacy'] } }
    const selected = catalogSelectedFilters(query, facets)
    expect(selected.find(item => item.key === 'color:black')).toMatchObject({ label: 'Цвет: Чёрный', code: 'color', values: ['white'] })
    expect(selected.find(item => item.key === 'missing:legacy')?.label).toBe('missing: legacy')
    expect(selected.find(item => item.key === 'price_min')?.patch).toEqual({ price_min: undefined })
    expect(selected.find(item => item.key === 'in_stock')?.patch).toEqual({ in_stock: undefined })
    expect(query.filter.color).toEqual(['black', 'white'])
    expect(Object.keys(catalogSortLabels)).toHaveLength(5)
  })
})

describe('price boundary validation', () => {
  it('removes empty boundaries and preserves free/decimal prices', () => {
    expect(catalogBounds('-2.5', '0', false)).toEqual({ min: -2.5, max: 0 })
    expect(catalogBounds('300', '280', false)).toBeNull()
    expect(catalogBounds('', ' ', true)).toEqual({ min: undefined, max: undefined })
    expect(catalogBounds('0', '12.5', true)).toEqual({ min: 0, max: 12.5 })
    expect(catalogBounds('5', '5', true)).toEqual({ min: 5, max: 5 })
  })
  it('rejects negative, nonfinite, malformed and reversed ranges', () => {
    for (const [min, max] of [['-1', ''], ['abc', ''], ['', 'Infinity'], ['10', '5']]) expect(catalogBounds(min!, max!, true)).toBeNull()
  })
})
