import {
	clearNuxtData,
	useNuxtApp,
	useRequestFetch,
	useRequestHeaders,
	useResponseHeader,
	useRuntimeConfig,
	useState,
} from '#app'
import type { CommerceErrorData } from '#shared/types/commerce'
import type { CustomerSession } from '#shared/types/private-commerce'
import {
	CommerceError,
	serializeCommerceError,
	toCommerceError,
} from '#shared/utils/commerce-error'
import { computed, ref } from 'vue'
import { usePublicCommerceQuery } from './commerce-query'

declare module '#app' {
	interface NuxtApp {
		$commerceWrite?: Promise<unknown>
		$commerceServerCookie?: string
		$commerceComplete?: Promise<import('#shared/types/private-commerce').OrderView>
	}
}
export function privateError(cause: unknown): CommerceErrorData {
	const outer = (
		cause as {
			data?: { data?: CommerceErrorData; message?: string; code?: string; statusCode?: number }
		}
	)?.data
	const nested = outer?.data ?? outer
	return nested && typeof nested.message === 'string'
		? { message: nested.message, code: nested.code, statusCode: nested.statusCode }
		: serializeCommerceError(toCommerceError(cause))
}
export function usePrivateCommerce() {
	const app = useNuxtApp()
	const requestFetch = useRequestFetch()
	const config = useRuntimeConfig()
	const responseCookie = import.meta.server ? useResponseHeader('set-cookie') : undefined
	const originalCookie = import.meta.server ? useRequestHeaders(['cookie']).cookie : undefined
	if (import.meta.server) {
		useResponseHeader('cache-control').value = 'private, no-store'
		const vary = useResponseHeader('vary')
		const values = String(vary.value ?? '')
			.split(',')
			.map(value => value.trim())
			.filter(Boolean)
		vary.value = [...new Set([...values, 'Cookie'])].join(', ')
	}
	async function request<T>(
		path: string,
		options: {
			method?: 'GET' | 'POST' | 'DELETE'
			body?: Record<string, unknown>
			query?: Record<string, unknown>
			signal?: AbortSignal
		} = {}
	): Promise<T> {
		const headers: Record<string, string> = {}
		if (options.method && options.method !== 'GET') {
			headers['content-type'] = 'application/json'
			if (import.meta.server) headers.origin = new URL(config.public.siteUrl).origin
		}
		if (import.meta.server) headers.cookie = app.$commerceServerCookie ?? originalCookie ?? ''
		try {
			const response = await requestFetch.raw<T>(`/api/commerce/${path}`, { ...options, headers })
			if (import.meta.server && responseCookie) {
				const cookies = response.headers.getSetCookie()
				const previous = responseCookie.value
				responseCookie.value = [
					...(Array.isArray(previous) ? previous : previous ? [String(previous)] : []),
					...cookies,
				]
				for (const cookie of cookies) {
					if (cookie.startsWith('starter_session='))
						app.$commerceServerCookie = cookie.split(';')[0]
				}
			}
			return response._data as T
		} catch (cause) {
			const error = privateError(cause)
			throw new CommerceError(error.message, error)
		}
	}
	return { request }
}
export function usePrivateAction(domain: string, options: { local?: boolean } = {}) {
	const app = useNuxtApp()
	const active = options.local ? ref(0) : useState(`private:${domain}:active`, () => 0)
	const error = options.local
		? ref<CommerceErrorData | null>(null)
		: useState<CommerceErrorData | null>(`private:${domain}:error`, () => null)
	function run<T>(operation: () => Promise<T>): Promise<T> {
		// One in-flight mutation chain per Nuxt application, never shared across SSR requests.
		const result = (app.$commerceWrite ?? Promise.resolve())
			.catch(() => undefined)
			.then(async () => {
				active.value++
				error.value = null
				try {
					return await operation()
				} catch (cause) {
					error.value = privateError(cause)
					throw cause
				} finally {
					active.value--
				}
			})
		app.$commerceWrite = result
		return result
	}
	return { run, pending: computed(() => active.value > 0), error }
}
export function useIdentityRevision() {
	return useState('private:identity-revision', () => 0)
}
export function useSessionCustomer() {
	const api = usePrivateCommerce()
	return usePublicCommerceQuery('private:session', {}, (_params, signal) =>
		api.request<CustomerSession>('session', { signal })
	)
}
export function useIdentityChange() {
	const app = useNuxtApp()
	const revision = useIdentityRevision()
	return () => {
		app.runWithContext(() => {
			clearNuxtData(key => key.startsWith('private:') && !key.startsWith('private:session:'))
			useState('private:checkout:order', () => null).value = null
			useState('private:orders:selected', () => null).value = null
			for (const domain of [
				'auth',
				'customer',
				'cart',
				'shipping',
				'payment',
				'checkout',
				'orders',
			]) {
				useState<CommerceErrorData | null>(`private:${domain}:error`, () => null).value = null
			}
		})
		revision.value++
	}
}
