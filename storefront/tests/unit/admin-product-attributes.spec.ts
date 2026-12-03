import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import type { AttributeDTO } from '../../../backend/src/admin/lib/catalog-attributes'

type AdminLogic = typeof import('../../../backend/src/admin/lib/catalog-attributes')
let logic: AdminLogic
let query: typeof import('../../../backend/node_modules/@tanstack/react-query')
beforeAll(async () => {
  const source = process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'
  logic = await import(`${source}/admin/lib/catalog-attributes`)
  const require = createRequire(`${source}/../package.json`)
  query = await import(require.resolve('@tanstack/react-query'))
})
const attribute = (id: string, categories: string[], position = 0, optionTitle: string | null = null): AttributeDTO => ({
  id, code: id, name: id, data_type: 'text', filter_type: 'checkbox', filterable: true, searchable: false,
  unit: null, position, option_title: optionTitle, options: [], categories: categories.map(category_id => ({ id: `${id}-${category_id}`, category_id, position: 0 })),
})
const attrs = [attribute('brand', ['clothes'], 3), attribute('power', ['car'], 1), attribute('material', ['clothes'], 2), attribute('size', ['clothes'], 0, 'Size')]
const ids = (categories: string[], assigned = new Map<string, Array<string | number | boolean>>()) => logic.computeAvailableAttributes(attrs, categories.map(id => ({ id })), assigned).map(a => a.id)
describe('Admin attribute scope: preserve the agreed category semantics', () => {
  it('no categories: all custom attributes, ordered, excluding native product options', () => {
    expect(ids([])).toEqual(['power', 'material', 'brand'])
  })
  it('one bound category: only that set; an unbound category still opens all', () => {
    expect(ids(['car'])).toEqual(['power'])
    expect(ids(['empty'])).toEqual(['power', 'material', 'brand'])
  })
  it('multiple categories: union without duplicates; any unbound category opens all', () => {
    expect(ids(['car', 'clothes', 'car'])).toEqual(['power', 'material', 'brand'])
    expect(ids(['car', 'empty'])).toEqual(['power', 'material', 'brand'])
  })
  it('category changes preserve existing values outside the new scope without mutating input', () => {
    const assigned = new Map([['brand', ['Saved brand']], ['size', ['S']]])
    expect(ids(['car'], assigned)).toEqual(['power', 'brand'])
    expect(ids(['clothes'], assigned)).toEqual(['material', 'brand'])
    expect(assigned.get('brand')).toEqual(['Saved brand'])
    expect(attrs[0]!.categories[0]!.category_id).toBe('clothes')
  })
  it('native product detail invalidation refreshes the active widget after category edits', async () => {
    const client = new query.QueryClient({ defaultOptions: { queries: { retry: false } } })
    let categories: Array<{ id: string }> = []
    let calls = 0
    const observer = new query.QueryObserver(client, {
      queryKey: logic.productCategoriesQueryKey('product'),
      queryFn: async () => { calls++; return { product: { categories: [...categories] } } },
    })
    const stop = observer.subscribe(() => {})
    try {
      await observer.refetch()
      expect(ids(observer.getCurrentResult().data!.product.categories.map(c => c.id))).toEqual(['power', 'material', 'brand'])
      categories = [{ id: 'car' }]
      await client.invalidateQueries({ queryKey: ['products', 'detail', 'product'] })
      expect(ids(observer.getCurrentResult().data!.product.categories.map(c => c.id))).toEqual(['power'])
      categories = [{ id: 'clothes' }]
      await client.invalidateQueries({ queryKey: ['products', 'detail', 'product'] })
      expect(ids(observer.getCurrentResult().data!.product.categories.map(c => c.id))).toEqual(['material', 'brand'])
      categories = []
      await client.invalidateQueries({ queryKey: ['products', 'detail', 'product'] })
      expect(observer.getCurrentResult().data!.product.categories).toEqual([])
      expect(calls).toBe(4)
      expect(logic.productCategoriesQueryKey('other')).not.toEqual(logic.productCategoriesQueryKey('product'))
    } finally { stop(); client.clear() }
  })
})
