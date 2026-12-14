/** Public search contracts. Compatibility with backend/src/types/catalog.ts is tested. */
export type CatalogSort = "relevance" | "price_asc" | "price_desc" | "newest" | "title_asc"
export interface CatalogQuery {
  q?: string
  category?: string
  collection?: string
  region_id?: string
  filter?: Record<string, string[]>
  price_min?: number
  price_max?: number
  in_stock?: boolean
  sort?: CatalogSort
  limit?: number
  offset?: number
}
export interface CatalogProduct {
  id: string
  variant_id: string | null
  title: string
  description: string
  handle: string
  sku: string
  thumbnail: string | null
  price: { amount: number; currency_code: string }
  in_stock: boolean
  category_handles: string[]
  collection_handles: string[]
  attributes: Record<string, unknown>
}
export interface FacetOption { value: string; label: string; count: number; selected: boolean }
export interface OptionsFacet {
  code: string
  label: string
  type: "checkbox" | "select" | "radio" | "color"
  unit?: string
  options: FacetOption[]
}
export interface RangeFacet { code: string; label: string; type: "range"; unit: string; min: number; max: number }
export interface BooleanFacet { code: string; label: string; type: "boolean"; options: FacetOption[] }
export type CatalogFacet = OptionsFacet | RangeFacet | BooleanFacet
export interface CatalogPagination { total: number; accessibleTotal?: number; limit: number; offset: number; hasMore: boolean }
export interface CatalogResponse {
  products: CatalogProduct[]
  pagination: CatalogPagination
  facets: CatalogFacet[]
  sortOptions: CatalogSort[]
}
export interface SearchSuggestion { text: string; product_id: string; handle: string; sku: string }
export interface SearchSuggestionsResponse { suggestions: SearchSuggestion[] }
