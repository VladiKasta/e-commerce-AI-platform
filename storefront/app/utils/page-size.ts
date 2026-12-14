export const PAGE_SIZES = [12, 24, 48] as const
export type PageSize = (typeof PAGE_SIZES)[number]

export function isPageSize(value: unknown): value is PageSize {
	return value === 12 || value === 24 || value === 48
}

export function pageSizeFromQuery(value: unknown): PageSize {
	const parsed = typeof value === 'string' ? Number(value) : value
	return isPageSize(parsed) ? parsed : 12
}
