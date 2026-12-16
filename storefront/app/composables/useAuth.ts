import type { CustomerSession } from '#shared/types/private-commerce'
import { computed } from 'vue'
import {
	privateError,
	useIdentityChange,
	usePrivateAction,
	usePrivateCommerce,
	useSessionCustomer,
} from '~/utils/private-commerce'
export interface RegisterCustomerInput {
	email: string
	password: string
	first_name?: string
	last_name?: string
	phone?: string
}
export function useAuth() {
	const session = useSessionCustomer()
	const api = usePrivateCommerce()
	const action = usePrivateAction('auth')
	const identityChanged = useIdentityChange()
	async function authenticate(path: string, body: Record<string, unknown>) {
		return await action.run(async () => {
			const result = await api.request<CustomerSession>(path, { method: 'POST', body })
			session.clear()
			session.data.value = result
			if (path !== 'auth/refresh') identityChanged()
			return result.customer
		})
	}
	const data = computed(() => session.data.value?.customer ?? null)
	return {
		data,
		customer: data,
		loggedIn: computed(() => data.value !== null),
		pending: computed(() => session.pending.value || action.pending.value),
		error: computed(
			() => action.error.value ?? (session.error.value ? privateError(session.error.value) : null)
		),
		refresh: () => session.refresh(),
		login: (email: string, password: string) => authenticate('auth/login', { email, password }),
		register: (input: RegisterCustomerInput) => authenticate('auth/register', { ...input }),
		logout: () => authenticate('auth/logout', {}),
		refreshToken: () => authenticate('auth/refresh', {}),
		requestPasswordReset: (email: string) =>
			action.run(() =>
				api.request<{ success: boolean }>('auth/password-reset', {
					method: 'POST',
					body: { email },
				})
			),
		resetPassword: (token: string, password: string) =>
			action.run(() =>
				api.request<{ success: boolean }>('auth/password-update', {
					method: 'POST',
					body: { token, password },
				})
			),
	}
}
export type UseAuthReturn = ReturnType<typeof useAuth>
