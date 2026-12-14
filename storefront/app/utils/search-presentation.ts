import type { LocationQuery } from 'vue-router'
import type { CatalogQuery } from '#shared/types/catalog'
import { catalogCanonicalPath } from './catalog-presentation'
export function searchTextFromUrl(value: LocationQuery[string] | undefined): string {
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first.trim() : ''
}
export function searchCanonicalPath(query: CatalogQuery): string {
  return catalogCanonicalPath({ ...query, q: query.q?.trim() || undefined }).replace(/^\/catalog/, '/search')
}
export function suggestionIndex(current: number, direction: 1 | -1, length: number): number {
  if (!length) return -1
  return direction === 1 ? (current + 1) % length : current <= 0 ? length - 1 : current - 1
}
