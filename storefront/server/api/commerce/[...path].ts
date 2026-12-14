import { readFormSubmissionBody } from "../../utils/commerce/form-body"
import type { FormSubmissionResult } from '#shared/types/forms'
import type { ProductReviewSubmissionResult } from '#shared/types/product-reviews'
import type { OrderTracking } from '#shared/types/private-commerce'
import type { HttpTypes } from '@medusajs/types'
import { projectCart, projectCustomer, projectOrder } from '../../utils/commerce/projections'
import { commerceHttpError, commerceSession, commerceTransport } from '../../utils/commerce/session'

/** An explicit domain allowlist, not a configurable proxy to arbitrary Medusa routes. */
export default defineEventHandler(async event => {
	setResponseHeader(event, 'Cache-Control', 'private, no-store')
	setResponseHeader(event, 'Vary', 'Cookie')
	const method = getMethod(event)
	const path = (getRouterParam(event, 'path') ?? '').split('/')
	const route = path.join('/')
	const session = await commerceSession(event)
	let transport = commerceTransport(event, session.data.token)
	const fileSubmission = method === 'POST' && path[0] === 'forms' && path.length === 3 && path[2] === 'submissions'
	const body: Record<string, unknown> = method === 'GET' ? {} : fileSubmission ? await readFormSubmissionBody(event) : await readBody(event)
	if (!body || typeof body !== 'object' || Array.isArray(body))
		throw createError({ statusCode: 400, statusMessage: 'invalid_body' })
	function input(allowed: string[]): Record<string, unknown> {
		if (Object.keys(body).some(key => !allowed.includes(key)))
			throw createError({ statusCode: 400, statusMessage: 'unsupported_fields' })
		return body
	}
	function required(key: string): string {
		const value = body[key]
		if (typeof value !== 'string' || !value.length)
			throw createError({ statusCode: 400, statusMessage: 'invalid_input' })
		return value
	}
	function authenticated(): void {
		if (!session.data.token) throw createError({ statusCode: 401, statusMessage: 'unauthorized' })
	}
	function cartId(): string {
		if (!session.data.cartId)
			throw createError({ statusCode: 404, statusMessage: 'cart_not_found' })
		return session.data.cartId
	}
	async function cart() {
		return (
			await transport.get<HttpTypes.StoreCartResponse>(
				`/store/carts/${encodeURIComponent(cartId())}`,
				{
					query: { fields: '+payment_collection,*payment_collection.payment_sessions,+items.subtotal,+items.total' },
				}
			)
		).cart
	}
	async function customer() {
		return projectCustomer(
			(
				await transport.get<HttpTypes.StoreCustomerResponse>('/store/customers/me', {
					query: { fields: '+*addresses' },
				})
			).customer
		)
	}
	async function saveLogin(token: string) {
		await session.update({ token })
		transport = commerceTransport(event, token)
		if (session.data.cartId) {
			try {
				await transport.request(`/store/carts/${encodeURIComponent(cartId())}/customer`, {
					method: 'POST',
					body: {},
				})
			} catch (cause) {
				if ((cause as { statusCode?: number }).statusCode !== 404) throw cause
				await session.update({ cartId: undefined })
			}
		}
		return { customer: await customer() }
	}
	try {
		if (method === 'POST' && path[0] === 'forms' && path.length === 3 && path[2] === 'submissions') {
			input(['values', 'consent', 'honeypot', 'idempotency_key'])
			const key = required('idempotency_key')
			const { idempotency_key: _key, ...submission } = body
			return await transport.request<FormSubmissionResult>(`/store/forms/${encodeURIComponent(path[1]!)}/submissions`, { method: 'POST', body: submission, headers: { 'Idempotency-Key': key } })
		}
		if (method === 'POST' && path[0] === 'reviews' && path.length === 2) {
			authenticated()
			input(['rating', 'title', 'body'])
			return await transport.request<ProductReviewSubmissionResult>(`/store/products/${encodeURIComponent(path[1]!)}/reviews`, { method: 'POST', body })
		}
		if (method === 'GET' && route === 'session')
			return { customer: session.data.token ? await customer() : null }
		if (method === 'POST' && (route === 'auth/login' || route === 'auth/register')) {
			input(
				route === 'auth/register'
					? ['email', 'password', 'first_name', 'last_name', 'phone']
					: ['email', 'password']
			)
			const credentials = { email: required('email'), password: required('password') }
			const anonymous = commerceTransport(event)
			if (route === 'auth/register') {
				let identityToken: string
				try {
					identityToken = (
						await anonymous.request<{ token: string }>('/auth/customer/emailpass/register', {
							method: 'POST',
							body: credentials,
						})
					).token
				} catch (cause) {
					if ((cause as { statusCode?: number }).statusCode !== 422) throw cause
					identityToken = (
						await anonymous.request<{ token: string }>('/auth/customer/emailpass', {
							method: 'POST',
							body: credentials,
						})
					).token
				}
				const registration = commerceTransport(event, identityToken)
				try {
					await registration.get('/store/customers/me')
				} catch (cause) {
					if (![401, 404].includes((cause as { statusCode?: number }).statusCode ?? 0)) throw cause
					await registration.request('/store/customers', {
						method: 'POST',
						body: {
							email: credentials.email,
							first_name: body.first_name,
							last_name: body.last_name,
							phone: body.phone,
						},
					})
				}
			}
			const result = await anonymous.request<{ token: string }>('/auth/customer/emailpass', {
				method: 'POST',
				body: credentials,
			})
			return await saveLogin(result.token)
		}
		if (method === 'POST' && route === 'auth/logout') {
			input([])
			await session.clear()
			return { customer: null }
		}
		if (method === 'POST' && route === 'auth/refresh') {
			input([])
			authenticated()
			const result = await transport.request<{ token: string }>('/auth/token/refresh', {
				method: 'POST',
				body: {},
			})
			await session.update({ token: result.token })
			transport = commerceTransport(event, result.token)
			return { customer: await customer() }
		}
		if (method === 'POST' && route === 'auth/password-reset') {
			input(['email'])
			await commerceTransport(event).request('/auth/customer/emailpass/reset-password', {
				method: 'POST',
				body: { identifier: required('email') },
				headers: { accept: 'text/plain' }, // Native SDK resetPassword: empty HTTP 201, not JSON.
			})
			return { success: true }
		}
		if (method === 'POST' && route === 'auth/password-update') {
			input(['token', 'password'])
			await commerceTransport(event, required('token')).request('/auth/customer/emailpass/update', {
				method: 'POST',
				body: { password: required('password') },
			})
			return { success: true }
		}
		if (route === 'customer' && method === 'GET') {
			authenticated()
			return { customer: await customer() }
		}
		if (route === 'customer' && method === 'POST') {
			authenticated()
			input(['first_name', 'last_name', 'phone'])
			const result = await transport.request<HttpTypes.StoreCustomerResponse>(
				'/store/customers/me',
				{ method: 'POST', body }
			)
			return { customer: projectCustomer(result.customer) }
		}
		if (path[0] === 'customer' && path[1] === 'addresses' && path.length <= 3) {
			authenticated()
			const addressPath = `/store/customers/me/addresses${path[2] ? `/${encodeURIComponent(path[2])}` : ''}`
			if (method === 'POST')
				input([
					'address_name',
					'first_name',
					'last_name',
					'company',
					'address_1',
					'address_2',
					'city',
					'province',
					'postal_code',
					'country_code',
					'phone',
					'is_default_shipping',
					'is_default_billing',
				])
			else if (method === 'DELETE') input([])
			else if (method !== 'GET') throw createError({ statusCode: 405 })
			// Address IDs are not credentials; Medusa validates ownership on every operation.
			if (method === 'GET') {
				const result = await customer()
				return { addresses: result.addresses.filter(item => !path[2] || item.id === path[2]) }
			}
			await transport.request(addressPath, { method, body })
			return { customer: await customer() }
		}
		if (route === 'cart' && method === 'GET') {
			if (!session.data.cartId) return { cart: null }
			try {
				return { cart: projectCart(await cart()) }
			} catch (cause) {
				if ((cause as { statusCode?: number }).statusCode !== 404) throw cause
				await session.update({ cartId: undefined })
				return { cart: null }
			}
		}
		if (route === 'cart/create' && method === 'POST') {
			input(['region_id', 'email'])
			if (!session.data.cartId) {
				const result = await transport.request<HttpTypes.StoreCartResponse>('/store/carts', {
					method: 'POST',
					body,
				})
				await session.update({ cartId: result.cart.id })
			}
			return { cart: projectCart(await cart()) }
		}
		if (route === 'cart' && method === 'POST') {
			input(['region_id', 'email', 'shipping_address', 'billing_address', 'locale'])
			await transport.request(`/store/carts/${encodeURIComponent(cartId())}`, {
				method: 'POST',
				body,
			})
			return { cart: projectCart(await cart()) }
		}
		if (
			path[0] === 'cart' &&
			path[1] === 'items' &&
			path.length <= 3 &&
			['POST', 'DELETE'].includes(method)
		) {
			input(
				path[2]
					? method === 'DELETE'
						? []
						: ['quantity', 'metadata']
					: ['variant_id', 'quantity', 'metadata']
			)
			const target = `/store/carts/${encodeURIComponent(cartId())}/line-items${path[2] ? `/${encodeURIComponent(path[2])}` : ''}`
			await transport.request(target, { method: method as 'POST' | 'DELETE', body })
			return { cart: projectCart(await cart()) }
		}
		if (route === 'cart/promotions' && ['POST', 'DELETE'].includes(method)) {
			input(['promo_codes'])
			await transport.request(`/store/carts/${encodeURIComponent(cartId())}/promotions`, {
				method: method as 'POST' | 'DELETE',
				body,
			})
			return { cart: projectCart(await cart()) }
		}
		if ((route === 'cart/claim' || route === 'cart/taxes') && method === 'POST') {
			input([])
			if (route === 'cart/claim') authenticated()
			await transport.request(
				`/store/carts/${encodeURIComponent(cartId())}/${route === 'cart/claim' ? 'customer' : 'taxes'}`,
				{ method: 'POST', body: {} }
			)
			return { cart: projectCart(await cart()) }
		}
		if (route === 'shipping' && method === 'GET') {
			if (!session.data.cartId) return { shipping_options: [] }
			return await transport.get<HttpTypes.StoreShippingOptionListResponse>(
				'/store/shipping-options',
				{ query: { cart_id: cartId() } }
			)
		}
		if (
			path[0] === 'shipping' &&
			path[1] === 'calculate' &&
			path.length === 3 &&
			method === 'POST'
		) {
			input(['data'])
			return await transport.request<HttpTypes.StoreShippingOptionResponse>(
				`/store/shipping-options/${encodeURIComponent(path[2]!)}/calculate`,
				{ method: 'POST', body: { cart_id: cartId(), data: body.data } }
			)
		}
		if (route === 'shipping/select' && method === 'POST') {
			input(['option_id', 'data'])
			await transport.request(`/store/carts/${encodeURIComponent(cartId())}/shipping-methods`, {
				method: 'POST',
				body,
			})
			return { cart: projectCart(await cart()) }
		}
		if (route === 'payment/providers' && method === 'GET') {
			const query = getQuery(event)
			return await transport.get<HttpTypes.StorePaymentProviderListResponse>(
				'/store/payment-providers',
				{
					query: {
						region_id:
							typeof query.region_id === 'string' ? query.region_id : (await cart()).region_id,
					},
				}
			)
		}
		if ((route === 'payment/select' || route === 'payment/update') && method === 'POST') {
			input(route === 'payment/select' ? ['provider_id', 'data'] : ['client_data'])
			const current = await cart()
			let collection = current.payment_collection
			if (!collection)
				collection = (
					await transport.request<HttpTypes.StorePaymentCollectionResponse>(
						'/store/payment-collections',
						{ method: 'POST', body: { cart_id: current.id } }
					)
				).payment_collection
			if (route === 'payment/select')
				await transport.request(
					`/store/payment-collections/${encodeURIComponent(collection.id)}/payment-sessions`,
					{ method: 'POST', body }
				)
			else {
				const selected = collection.payment_sessions?.[0]
				if (!selected) throw createError({ statusCode: 400, statusMessage: 'payment_not_selected' })
				await transport.request(
					`/store/payment-collections/${encodeURIComponent(collection.id)}/payment-sessions/${encodeURIComponent(selected.id)}`,
					{ method: 'POST', body }
				)
			}
			return { cart: projectCart(await cart()) }
		}
		if (route === 'checkout/complete' && method === 'POST') {
			input([])
			if (!session.data.cartId && session.data.lastOrder) {
				const last = session.data.lastOrder
				const result = await transport.get<HttpTypes.StoreOrderResponse>(
					`/store/orders/${encodeURIComponent(last.id)}`,
					{ headers: { 'x-cart-id': last.cartId } }
				)
				return { order: projectOrder(result.order) }
			}
			const current = await cart()
			if (!current.email?.trim())
				throw createError({ statusCode: 400, statusMessage: 'email_required' })
			const result = await transport.request<HttpTypes.StoreCompleteCartResponse>(
				`/store/carts/${encodeURIComponent(current.id)}/complete`,
				{ method: 'POST', body: {} }
			)
			if (result.type !== 'order')
				throw createError({ statusCode: 400, statusMessage: 'checkout_failed' })
			await session.update({
				cartId: undefined,
				lastOrder: { id: result.order.id, cartId: current.id },
			})
			return { order: projectOrder(result.order) }
		}
		if (route === 'orders' && method === 'GET') {
			authenticated()
			const query = getQuery(event)
			const result = await transport.get<HttpTypes.StoreOrderListResponse>('/store/orders', {
				query: { limit: query.limit, offset: query.offset },
			})
			return {
				count: result.count,
				limit: result.limit,
				offset: result.offset,
				orders: result.orders.map(projectOrder),
			}
		}
		if (path[0] === 'orders' && path[1]) {
			const id = encodeURIComponent(path[1])
			if (path.length === 2 && method === 'GET') {
				const result = await transport.get<HttpTypes.StoreOrderResponse>(`/store/orders/${id}`, {
					headers:
						session.data.lastOrder?.id === path[1]
							? { 'x-cart-id': session.data.lastOrder.cartId }
							: undefined,
				})
				return { order: projectOrder(result.order) }
			}
			if (path.length === 3 && path[2] === 'tracking' && method === 'GET')
				return await transport.get<OrderTracking>(`/store/orders/${id}/tracking`, {
					headers:
						session.data.lastOrder?.id === path[1]
							? { 'x-cart-id': session.data.lastOrder.cartId }
							: undefined,
				})
			if (
				path.length === 4 &&
				path[2] === 'transfer' &&
				['request', 'cancel', 'accept', 'decline'].includes(path[3]!) &&
				method === 'POST'
			) {
				if (['request', 'cancel'].includes(path[3]!)) authenticated()
				input(
					path[3] === 'request'
						? ['description', 'update_order_email']
						: path[3] === 'cancel'
							? []
							: ['token']
				)
				await transport.request(`/store/orders/${id}/transfer/${path[3]}`, { method: 'POST', body })
				return { success: true }
			}
		}
		throw createError({ statusCode: 404, statusMessage: 'unknown_commerce_operation' })
	} catch (cause) {
		commerceHttpError(cause)
	}
})
