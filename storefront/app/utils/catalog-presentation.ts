import type { CatalogQuery, CatalogSort, CatalogFacet } from '#shared/types/catalog'
import { catalogQueryToUrl } from './catalog-query'

export const catalogSortLabels: Record<CatalogSort, string> = {
  relevance: 'По релевантности', price_asc: 'Сначала дешевле', price_desc: 'Сначала дороже', newest: 'Сначала новые', title_asc: 'По названию',
}
export function catalogCanonicalPath(query: CatalogQuery): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(catalogQueryToUrl({}, query, 12))) {
    if (value !== undefined && value !== null) params.set(key, String(value))
  }
  params.sort()
  return `/catalog${params.size ? `?${params}` : ''}`
}
export function catalogIsFiltered(query: CatalogQuery): boolean {
  return Boolean(query.q || Object.keys(query.filter ?? {}).length || query.price_min !== undefined || query.price_max !== undefined || query.in_stock !== undefined || query.sort || query.offset || (query.limit !== undefined && query.limit !== 12) || (query.category && query.collection))
}
export function catalogSelectedFilters(query: CatalogQuery, facets: CatalogFacet[]) {
  const selected: { key: string; label: string; patch?: Partial<CatalogQuery>; code?: string; values?: string[] }[] = []
  for (const field of ['q', 'category', 'collection', 'price_min', 'price_max', 'in_stock'] as const) {
    if (query[field] === undefined || query[field] === '') continue
    const labels = { q: 'Поиск', category: 'Категория', collection: 'Коллекция', price_min: 'Цена от', price_max: 'Цена до', in_stock: 'Наличие' }
    selected.push({ key: field, label: `${labels[field]}: ${field === 'in_stock' ? (query[field] ? 'В наличии' : 'Есть отсутствующие варианты') : query[field]}`, patch: { [field]: undefined } })
  }
  for (const [code, values] of Object.entries(query.filter ?? {})) {
    const facet = facets.find(item => item.code === code)
    for (const value of values) {
      let label = facet && 'options' in facet ? facet.options.find(option => option.value === value)?.label : undefined
      if (facet?.type === 'range' && value.includes('..')) {
        const [min, max] = value.split('..')
        label = [min && `от ${min}`, max && `до ${max}`, facet.unit].filter(Boolean).join(' ')
      }
      selected.push({ key: `${code}:${value}`, label: `${facet?.label ?? code}: ${label ?? value}`, code, values: values.filter(item => item !== value) })
    }
  }
  return selected
}

/** Empty boundaries remove the filter; invalid ranges never reach the API. */
export function catalogBounds(minimum: string, maximum: string, price: boolean) {
  const min = minimum.trim() ? Number(minimum) : undefined
  const max = maximum.trim() ? Number(maximum) : undefined
  if ([min, max].some(value => value !== undefined && (!Number.isFinite(value) || (price && value < 0))) || (min !== undefined && max !== undefined && min > max)) return null
  return { min, max }
}
