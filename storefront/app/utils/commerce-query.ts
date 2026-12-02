import { createError, useAsyncData } from '#app'
import type { CommerceErrorData } from '#shared/types/commerce'
import { serializeCommerceError, toCommerceError } from '#shared/utils/commerce-error'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'

export interface CommerceQueryOptions {
	key?: string
	lazy?: boolean
	immediate?: boolean
}

/** Stable keys for serializable public query parameters, never credentials. */
export function commerceQueryKey(domain: string, value: unknown): string {
	return `${domain}:${JSON.stringify(value, (_key, item: unknown) => {
		if (item && typeof item === 'object' && !Array.isArray(item)) {
			return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
		}

		return item
	})}`
}

/** Returns Nuxt's original thenable AsyncData; no custom cache or request lifecycle. */
export function usePublicCommerceQuery<P, T>(
	domain: string,
	params: MaybeRefOrGetter<P>,
	load: (params: P, signal: AbortSignal) => Promise<T>,
	options: CommerceQueryOptions = {}
) {
	const key = computed(() =>
		commerceQueryKey(options.key ? `${domain}:${options.key}` : domain, toValue(params))
	)
	return useAsyncData<T, CommerceErrorData>(
		key,
		async (_app, { signal }) => {
			try {
				return await load(toValue(params), signal)
			} catch (cause) {
				const error = serializeCommerceError(toCommerceError(cause))
				throw createError({ statusCode: error.statusCode, message: error.message, data: error })
			}
		},
		{ lazy: options.lazy, immediate: options.immediate, dedupe: 'cancel' }
	)
}
