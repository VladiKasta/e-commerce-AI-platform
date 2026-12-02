import type { CatalogQuery, CatalogSort } from '#shared/types/catalog'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'

const sorts: CatalogSort[] = ['relevance', 'price_asc', 'price_desc', 'newest', 'title_asc']
const fields = [
	'q',
	'category',
	'collection',
	'price_min',
	'price_max',
	'in_stock',
	'sort',
	'page',
	'limit',
	'offset',
]
export function positiveInteger(value: unknown, fallback: number): number {
	const number = Number(value)
	return Number.isSafeInteger(number) && number > 0 ? number : fallback
}
export function normalizeCatalogQuery(query: CatalogQuery): CatalogQuery {
	const filter = Object.fromEntries(
		Object.entries(query.filter ?? {})
			.map(([code, values]) => [code, [...new Set(values)].sort()] as const)
			.filter(([, values]) => values.length)
	)
	return { ...query, ...(Object.keys(filter).length ? { filter } : { filter: undefined }) }
}
function first(value: LocationQuery[string] | undefined): string | undefined {
	return (Array.isArray(value) ? value[0] : value) ?? undefined
}
export function catalogQueryFromUrl(query: LocationQuery, defaultLimit = 24): CatalogQuery {
	defaultLimit = Math.min(100, positiveInteger(defaultLimit, 24))
	const limit = Math.min(100, positiveInteger(first(query.limit), defaultLimit))
	const result: CatalogQuery = {
		limit,
		offset: (positiveInteger(first(query.page), 1) - 1) * limit,
	}
	for (const key of ['q', 'category', 'collection'] as const) {
		const value = first(query[key])
		if (value) result[key] = value
	}
	const sort = first(query.sort)
	if (sorts.includes(sort as CatalogSort)) result.sort = sort as CatalogSort
	for (const key of ['price_min', 'price_max'] as const) {
		const value = first(query[key])
		if (
			value !== undefined &&
			value.trim() !== '' &&
			Number.isFinite(Number(value)) &&
			Number(value) >= 0
		)
			result[key] = Number(value)
	}
	const stock = first(query.in_stock)
	if (stock === 'true' || stock === 'false') result.in_stock = stock === 'true'
	const filter: Record<string, string[]> = {}
	for (const key of Object.keys(query)) {
		const match = /^filter\[([^\]]+)\]$/.exec(key)
		if (match) {
			const values = (Array.isArray(query[key]) ? query[key] : [query[key]])
				.flatMap(value => value?.split(',') ?? [])
				.filter(Boolean)
			if (values.length) filter[match[1]!] = values
		}
	}
	return normalizeCatalogQuery({ ...result, filter })
}
export function catalogQueryToUrl(
	current: LocationQueryRaw,
	params: CatalogQuery,
	defaultLimit = 24
): LocationQueryRaw {
	defaultLimit = Math.min(100, positiveInteger(defaultLimit, 24))
	const query = Object.fromEntries(
		Object.entries(current).filter(([key]) => !fields.includes(key) && !/^filter\[/.test(key))
	)
	const value = normalizeCatalogQuery(params)
	const limit = Math.min(100, positiveInteger(value.limit, defaultLimit))
	const page = Math.floor(Math.max(0, value.offset ?? 0) / limit) + 1
	if (page > 1) query.page = page
	if (limit !== defaultLimit) query.limit = limit
	for (const key of [
		'q',
		'category',
		'collection',
		'price_min',
		'price_max',
		'in_stock',
		'sort',
	] as const) {
		if (value[key] !== undefined && value[key] !== '') query[key] = String(value[key])
	}
	for (const [code, values] of Object.entries(value.filter ?? {}))
		query[`filter[${code}]`] = values.join(',')
	return query
}
