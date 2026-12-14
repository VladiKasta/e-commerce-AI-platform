import { useRoute, useRouter } from '#app'
import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue'
import { positiveInteger } from '~/utils/catalog-query'
export interface UsePaginationOptions {
	page?: number
	limit?: number
	maxLimit?: number
	syncUrl?: boolean
}
/** Page is not clamped to total while a remote total is still loading. */
export function usePagination(
	total: MaybeRefOrGetter<number> = 0,
	options: UsePaginationOptions = {}
) {
	const route = options.syncUrl ? useRoute() : undefined
	const router = options.syncUrl ? useRouter() : undefined
	const localPage = ref(positiveInteger(options.page, 1))
	const localLimit = ref(positiveInteger(options.limit, 24))
	const first = (value: unknown) => (Array.isArray(value) ? value[0] : value)
	const page = computed(() =>
		route ? positiveInteger(first(route.query.page), 1) : localPage.value
	)
	const limit = computed(() =>
		Math.min(
			options.maxLimit ?? Number.MAX_SAFE_INTEGER,
			route ? positiveInteger(first(route.query.limit), localLimit.value) : localLimit.value
		)
	)
	const offset = computed(() => (page.value - 1) * limit.value)
	const totalPages = computed(() =>
		Math.max(1, Math.ceil(Math.max(0, toValue(total)) / limit.value))
	)
	const hasPrevious = computed(() => page.value > 1)
	const hasNext = computed(() => page.value < totalPages.value)
	async function setPage(value: number): Promise<void> {
		const next = positiveInteger(value, 1)
		if (route && router)
			await router.replace({
				query: { ...route.query, page: next === 1 ? undefined : String(next) },
			})
		else localPage.value = next
	}
	async function setLimit(value: number): Promise<void> {
		localLimit.value = positiveInteger(value, 24)
		if (route && router)
			await router.replace({
				query: { ...route.query, page: undefined, limit: String(localLimit.value) },
			})
		else localPage.value = 1
	}
	return {
		page,
		limit,
		offset,
		totalPages,
		hasPrevious,
		hasNext,
		setPage,
		setLimit,
		next: () => setPage(Math.min(totalPages.value, page.value + 1)),
		previous: () => setPage(page.value - 1),
	}
}
export type UsePaginationReturn = ReturnType<typeof usePagination>
