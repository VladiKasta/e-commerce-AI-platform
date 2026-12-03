import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AttributeDTO, ProductWithCategoriesResponse } from '../../../backend/src/admin/lib/catalog-attributes'
const base = process.env.NUXT_MEDUSA_URL!, stamp = `scope-${Date.now()}`
let token = '', product = ''
const categories: string[] = [], attributes: string[] = []
let logic: typeof import('../../../backend/src/admin/lib/catalog-attributes')
async function admin<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  expect(r.ok, `${method} ${path}: ${r.status}`).toBe(true)
  return await r.json() as T
}
beforeAll(async () => {
  logic = await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/admin/lib/catalog-attributes`)
  token = (await admin<{ token: string }>('/auth/user/emailpass', 'POST', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).token
  for (const name of ['car', 'clothes', 'empty']) categories.push((await admin<{ product_category: { id: string } }>('/admin/product-categories', 'POST', { name: `${stamp}-${name}`, handle: `${stamp}-${name}`, is_active: true })).product_category.id)
  for (const [index, name] of ['power', 'brand'].entries()) {
    const a = (await admin<{ attribute: AttributeDTO }>('/admin/catalog-attributes', 'POST', { name: `${stamp}-${name}`, code: `${stamp.replaceAll('-', '_')}_${name}`, data_type: 'text', filter_type: 'checkbox', filterable: true })).attribute
    attributes.push(a.id)
    await admin(`/admin/catalog-attributes/${a.id}/categories`, 'POST', { category_ids: [categories[index]] })
  }
  product = (await admin<{ product: { id: string } }>('/admin/products', 'POST', { title: stamp, handle: stamp, options: [{ title: 'Default', values: ['One'] }], variants: [{ title: 'One', options: { Default: 'One' }, manage_inventory: false, prices: [{ currency_code: 'rub', amount: 10 }] }] })).product.id
})
afterAll(async () => {
  if (product) await admin(`/admin/products/${product}`, 'DELETE')
  for (const id of attributes) await admin(`/admin/catalog-attributes/${id}`, 'DELETE')
  for (const id of categories.reverse()) await admin(`/admin/product-categories/${id}`, 'DELETE')
})
async function scope(categoryIds: string[], assigned = new Map<string, Array<string | number | boolean>>()) {
  await admin(`/admin/products/${product}`, 'POST', { categories: categoryIds.map(id => ({ id })) })
  // Exactly the projection requested by the widget, not a mocked product DTO.
  const row = await admin<ProductWithCategoriesResponse>(`/admin/products/${product}?fields=+categories.id,+categories.name,+categories.handle`)
  expect(row.product.categories.map(c => c.id).sort()).toEqual([...categoryIds].sort())
  const all = (await admin<{ attributes: AttributeDTO[] }>('/admin/catalog-attributes?limit=100')).attributes
  return logic.computeAvailableAttributes(all, row.product.categories, assigned).map(a => a.id)
}
describe('Admin category scope against isolated native Medusa product API', () => {
  it('no category and an unbound category retain the existing all-attributes fallback', async () => {
    expect(await scope([])).toEqual(expect.arrayContaining(attributes))
    expect(await scope([categories[2]!])).toEqual(expect.arrayContaining(attributes))
  })
  it('one bound category excludes unrelated attributes; multiple categories form a union', async () => {
    expect(await scope([categories[0]!])).toEqual([attributes[0]])
    expect((await scope([categories[0]!, categories[1]!])).sort()).toEqual([...attributes].sort())
  })
  it('changing category does not delete already assigned values', async () => {
    await admin(`/admin/products/${product}/attribute-values`, 'POST', { values: [{ attribute_id: attributes[1], value: 'Preserved' }] })
    expect(await scope([categories[0]!], new Map([[attributes[1]!, ['Preserved']]]))).toEqual(expect.arrayContaining(attributes))
    const row = await admin<{ product_attribute_values: Array<{ attribute_id: string; text_value: string }> }>(`/admin/products/${product}/attribute-values`)
    expect(row.product_attribute_values).toEqual(expect.arrayContaining([expect.objectContaining({ attribute_id: attributes[1], text_value: 'Preserved' })]))
  })
})
