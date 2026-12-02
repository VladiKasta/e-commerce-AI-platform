import { useRoute, useRouter } from '#app'
import type { CatalogQuery } from '#shared/types/catalog'
import { computed, watch } from 'vue'
import type { LocationQueryRaw } from 'vue-router'
import { catalogQueryFromUrl, catalogQueryToUrl } from '~/utils/catalog-query'
import { useStore } from './useStore'
export interface UseFiltersOptions {
	limit?: number
}
export function useFilters(options: UseFiltersOptions = {}) {
	const route = useRoute()
	const router = useRouter()
	const { regionId } = useStore()
	const query = computed(() => catalogQueryFromUrl(route.query, options.limit))
	let planned: LocationQueryRaw | undefined
	async function commit(value: CatalogQuery): Promise<void> {
		const next = catalogQueryToUrl(planned ?? route.query, value, options.limit)
		planned = next
		try {
			await router.replace({ query: next })
		} finally {
			if (planned === next) planned = undefined
		}
	}
	function set(patch: Partial<CatalogQuery>): Promise<void> {
		const current = planned
			? catalogQueryFromUrl(planned as typeof route.query, options.limit)
			: query.value
		return commit({ ...current, ...patch, offset: patch.offset ?? 0 })
	}
	function setFilter(code: string, values: string[]): Promise<void> {
		const current = planned
			? catalogQueryFromUrl(planned as typeof route.query, options.limit)
			: query.value
		return set({ filter: { ...current.filter, [code]: values } })
	}
	watch(regionId, () => {
		void set({ offset: 0 })
	})
	return {
		query,
		set,
		setFilter,
		setPage: (page: number) =>
			set({ offset: (Math.max(1, Math.floor(page)) - 1) * (query.value.limit ?? 24) }),
		reset: () => commit({ limit: options.limit ?? 24, offset: 0 }),
	}
}
export type UseFiltersReturn = ReturnType<typeof useFilters>
