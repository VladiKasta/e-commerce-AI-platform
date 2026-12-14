import { CATALOG_LIMITS, type CatalogPagination } from '../types/catalog'
/** Count is exact; only the window reachable through the engine/API is page-addressable. */
export function catalogPagination(total: number, limit: number, offset: number, returned: number, maxTotalHits?: number): CatalogPagination {
  const engineLimit = typeof maxTotalHits === 'number' && Number.isSafeInteger(maxTotalHits) && maxTotalHits >= 0 ? maxTotalHits : total
  const apiWindow = (Math.floor(CATALOG_LIMITS.maxOffset / limit) + 1) * limit
  const accessibleTotal = Math.min(total, engineLimit, apiWindow)
  return { total, accessibleTotal, limit, offset, hasMore: returned > 0 && offset + returned < accessibleTotal }
}
