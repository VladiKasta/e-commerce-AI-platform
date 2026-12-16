import type { CustomerSession } from '#shared/types/private-commerce'
import type { HttpTypes } from '@medusajs/types'
import { computed } from 'vue'
import {
	privateError,
	usePrivateAction,
	usePrivateCommerce,
	useSessionCustomer,
} from '~/utils/private-commerce'
export function useCustomer() {
	const session = useSessionCustomer()
	const action = usePrivateAction('customer')
	const api = usePrivateCommerce()
	async function mutate(path: string, method: 'POST' | 'DELETE', body: Record<string, unknown>) {
		return await action.run(async () => {
			const result = await api.request<CustomerSession>(path, { method, body })
			session.clear()
			session.data.value = result
			return result.customer
		})
	}
	const data = computed(() => session.data.value?.customer ?? null)
	return {
		data,
		pending: computed(() => session.pending.value || action.pending.value),
		error: computed(
			() => action.error.value ?? (session.error.value ? privateError(session.error.value) : null)
		),
		refresh: () => session.refresh(),
		me: async () => {
			await session.refresh()
			return data.value
		},
		update: (input: Pick<HttpTypes.StoreUpdateCustomer, 'first_name' | 'last_name' | 'phone'>) =>
			mutate('customer', 'POST', { ...input }),
		addresses: {
			data: computed(() => data.value?.addresses ?? []),
			list: async () => {
				await session.refresh()
				return data.value?.addresses ?? []
			},
			create: (input: HttpTypes.StoreCreateCustomerAddress) =>
				mutate('customer/addresses', 'POST', { ...input }),
			update: (id: string, input: HttpTypes.StoreUpdateCustomerAddress) =>
				mutate(`customer/addresses/${encodeURIComponent(id)}`, 'POST', { ...input }),
			remove: (id: string) => mutate(`customer/addresses/${encodeURIComponent(id)}`, 'DELETE', {}),
		},
	}
}
export type UseCustomerReturn = ReturnType<typeof useCustomer>
