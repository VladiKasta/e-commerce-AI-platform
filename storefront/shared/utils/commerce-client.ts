import type { StoreForm } from '../types/forms'
import type { ProductReviewsResponse } from '../types/product-reviews'
import type { FetchArgs } from '@medusajs/js-sdk'
import type { HttpTypes } from '@medusajs/types'
import type { CatalogQuery, CatalogResponse, SearchSuggestionsResponse } from '../types/catalog'
import type {
	CommerceCategoryListParams,
	CommerceCategoryParams,
	CommerceClient,
	CommerceClientOptions,
	CommerceCollectionListParams,
	CommerceCollectionParams,
	CommerceProductListParams,
	CommerceProductParams,
	CommerceRegionListParams,
	CommerceRegionParams,
	CommerceRequestOptions,
} from '../types/commerce'
import type { CommerceSeo } from '../types/content'
import { CommerceError } from '../utils/commerce-error'
import type { MedusaTransport } from '../utils/medusa-transport'
import { createMedusaTransport, splitTransportOptions } from '../utils/medusa-transport'

/**
 * Фабрика типизированного Commerce Client.
 *
 * Транспорт — официальный Medusa JS SDK (`@medusajs/js-sdk`) через общий
 * `createMedusaTransport` (времена/ошибки/отмена — единая инфраструктура
 * с MedusaContentSource, этап 7.8). Фасад добавляет то, чего нет в SDK:
 *
 * - единообразная нормализация ошибок (`CommerceError`);
 * - автоматический запрос рассчитанных цен при передаче регионального контекста.
 *
 * Клиент не содержит пользовательского состояния и безопасен
 * для создания на каждый запрос (SSR).
 */

/** Поля, которые Medusa требует для рассчитанной цены варианта в контексте региона. */
const CALCULATED_PRICE_FIELDS = '+*variants.calculated_price'

/** Query с контекстом ценообразования (region_id / country_code / cart_id). */
type PricingQuery = {
	region_id?: string | string[]
	country_code?: string | string[]
	cart_id?: string | string[]
}

/** Добавляет `+*variants.calculated_price`, если передан региональный контекст. */
function withPriceFields<T extends PricingQuery & { fields?: string }>(query: T): T {
	const hasContext =
		query.region_id !== undefined || query.country_code !== undefined || query.cart_id !== undefined

	if (!hasContext || query.fields?.includes('calculated_price')) {
		return query
	}

	return {
		...query,
		fields: query.fields ? `${query.fields},${CALCULATED_PRICE_FIELDS}` : CALCULATED_PRICE_FIELDS,
	}
}

/** Создает Commerce Client поверх Medusa JS SDK. */
export function createCommerceClient(options: CommerceClientOptions): CommerceClient {
	const transport: MedusaTransport = createMedusaTransport(options)

	/** Выполняет GET-запрос через общий транспорт (нормализация ошибок — внутри). */
	function request<T>(
		path: string,
		init: Pick<FetchArgs, 'signal' | 'query'> & {
			headers?: Record<string, string>
		},
		timeoutMs?: number
	): Promise<T> {
		return transport.get<T>(path, {
			query: init.query,
			signal: init.signal ?? undefined,
			headers: init.headers,
			timeoutMs,
		})
	}

	function catalogRequest(
		path: string,
		params: CatalogQuery & CommerceRequestOptions
	): Promise<CatalogResponse> {
		const {
			init,
			timeoutMs,
			query: { filter, ...query },
		} = splitTransportOptions(params)
		const filters = Object.fromEntries(
			Object.entries(filter ?? {})
				.filter(([, values]) => values.length > 0)
				.map(([code, values]) => [`filter[${code}]`, values.join(',')])
		)
		return request<CatalogResponse>(path, { ...init, query: { ...query, ...filters } }, timeoutMs)
	}

	return {
    redirects: { resolve: (path, options = {}) => {
      const { init, timeoutMs } = splitTransportOptions(options)
      return request('/store/url-redirects/resolve', { ...init, query: { path } }, timeoutMs)
    } },
		forms: { get: (slug, params = {}) => {
			const { init, timeoutMs } = splitTransportOptions(params)
			return request<{ form: StoreForm }>(`/store/forms/${encodeURIComponent(slug)}`, init, timeoutMs)
		} },
		reviews: { list: (productId, params = {}) => {
			const { init, timeoutMs, query } = splitTransportOptions(params)
			return request<ProductReviewsResponse>(`/store/products/${encodeURIComponent(productId)}/reviews`, { ...init, query }, timeoutMs)
		} },
		seo: {
			get: (entity, handle, params = {}) => {
				const roots = {
					product: 'products',
					category: 'product-categories',
					collection: 'collections',
				} as const
				const { init, timeoutMs } = splitTransportOptions(params)
				return request<{ seo: CommerceSeo | null }>(
					`/store/${roots[entity]}/${encodeURIComponent(handle)}/seo`,
					init,
					timeoutMs
				)
			},
		},
		catalog: { list: (params = {}) => catalogRequest('/store/catalog', params) },
		search: {
			list: params => catalogRequest('/store/search', params),
			suggestions: params => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<SearchSuggestionsResponse>(
					'/store/search/suggestions',
					{ ...init, query },
					timeoutMs
				)
			},
		},
		products: {
			list: (params: CommerceProductListParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<HttpTypes.StoreProductListResponse>(
					'/store/products',
					{ ...init, query: withPriceFields(query) },
					timeoutMs
				)
			},

			getById: (id: string, params: CommerceProductParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<HttpTypes.StoreProductResponse>(
					`/store/products/${encodeURIComponent(id)}`,
					{ ...init, query: withPriceFields(query) },
					timeoutMs
				)
			},

			getByHandle: async (handle: string, params: CommerceProductParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				const response = await request<HttpTypes.StoreProductListResponse>(
					'/store/products',
					// Штатный механизм Medusa: фильтр handle в списке товаров.
					{ ...init, query: withPriceFields({ ...query, handle, limit: 1 }) },
					timeoutMs
				)
				return response.products[0] ?? null
			},
		},

		categories: {
			list: (params: CommerceCategoryListParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<HttpTypes.StoreProductCategoryListResponse>(
					'/store/product-categories',
					{ ...init, query },
					timeoutMs
				)
			},

			getById: async (id: string, params: CommerceCategoryParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				const response = await request<HttpTypes.StoreProductCategoryResponse>(
					`/store/product-categories/${encodeURIComponent(id)}`,
					{ ...init, query },
					timeoutMs
				)
				// Особенность Medusa 2.23: несуществующая категория по ID возвращает
				// 200 с пустым телом вместо 404 — нормализуем в явный 404.
				if (!response?.product_category) {
					throw new CommerceError(`Категория с id "${id}" не найдена.`, {
						statusCode: 404,
						code: 'not_found',
					})
				}
				return response
			},

			getByHandle: async (handle: string, params: CommerceCategoryParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				const response = await request<HttpTypes.StoreProductCategoryListResponse>(
					'/store/product-categories',
					// Штатный механизм Medusa: фильтр handle в списке категорий.
					{ ...init, query: { ...query, handle, limit: 1 } },
					timeoutMs
				)
				return response.product_categories[0] ?? null
			},
		},

		collections: {
			list: (params: CommerceCollectionListParams = {}) => {
				const { has_products, ...rest } = params
				const { init, timeoutMs, query } = splitTransportOptions(rest)
				return request<HttpTypes.StoreCollectionListResponse>(
					has_products ? '/store/available-collections' : '/store/collections',
					{ ...init, query },
					timeoutMs
				)
			},

			getById: (id: string, params: CommerceCollectionParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<HttpTypes.StoreCollectionResponse>(
					`/store/collections/${encodeURIComponent(id)}`,
					{ ...init, query },
					timeoutMs
				)
			},
		},

		regions: {
			list: (params: CommerceRegionListParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<HttpTypes.StoreRegionListResponse>(
					'/store/regions',
					{ ...init, query },
					timeoutMs
				)
			},

			getById: (id: string, params: CommerceRegionParams = {}) => {
				const { init, timeoutMs, query } = splitTransportOptions(params)
				return request<HttpTypes.StoreRegionResponse>(
					`/store/regions/${encodeURIComponent(id)}`,
					{ ...init, query },
					timeoutMs
				)
			},
		},
	}
}
