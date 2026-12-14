import { describe, expect, it } from 'vitest'
import { searchTextFromUrl, searchCanonicalPath, suggestionIndex } from '../../app/utils/search-presentation'
describe('search presentation', () => {
  it('reads normalized first URL value without treating null/arrays as strings', () => {
    expect(searchTextFromUrl([' Медуза ', 'ignored'])).toBe('Медуза')
    for (const value of [null, undefined, [], [null, 'ignored'], '  ']) expect(searchTextFromUrl(value)).toBe('')
  })
  it('creates a deterministic own canonical with search, filters and pagination', () => {
    expect(searchCanonicalPath({ q: ' sku ', filter: { size: ['S'] }, in_stock: false, price_min: 0, offset: 24, limit: 24 })).toBe('/search?filter%5Bsize%5D=S&in_stock=false&limit=24&page=2&price_min=0&q=sku')
    expect(searchCanonicalPath({ q: ' ' })).toBe('/search')
  })
  it('wraps keyboard navigation and never selects an absent suggestion', () => {
    expect(suggestionIndex(-1, 1, 0)).toBe(-1)
    expect(suggestionIndex(-1, 1, 3)).toBe(0)
    expect(suggestionIndex(-1, -1, 3)).toBe(2)
    expect(suggestionIndex(2, 1, 3)).toBe(0)
    expect(suggestionIndex(0, -1, 3)).toBe(2)
  })
})
