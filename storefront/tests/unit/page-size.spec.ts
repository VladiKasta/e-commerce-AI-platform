import { describe, expect, it } from 'vitest'
import { isPageSize, pageSizeFromQuery } from '~/utils/page-size'

describe('Catalog page sizes', () => {
	it.each([12, 24, 48])('accepts %s and its URL representation', (size) => {
		expect(isPageSize(size)).toBe(true)
		expect(pageSizeFromQuery(String(size))).toBe(size)
	})
	it.each([undefined, null, '', '13', '0', '-12', 'NaN', ['12', '24'], '100'])('defaults invalid query %s to 12', (value) => {
		expect(pageSizeFromQuery(value)).toBe(12)
	})
	it('does not narrow strings or unsupported numbers to PageSize', () => {
		expect(isPageSize('24')).toBe(false)
		expect(isPageSize(13)).toBe(false)
	})
})
