import { beforeAll, describe, expect, it } from 'vitest'
import { createHmac, randomUUID } from 'node:crypto'
import { sealSession, unsealSession } from 'h3'
import type { CartResult, CustomerSession } from '#shared/types/private-commerce'
const base = process.env.TEST_STOREFRONT_URL!, medusa = process.env.NUXT_MEDUSA_URL!
const stamp = `auth-ui-${Date.now()}`, email = `${stamp}@example.test`, password = 'Isolated-Auth-Password-123!'
let regionId = '', variantId = ''
class Session {
  cookies = new Map<string, string>()
  header() { return [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; ') }
  async call<T = CustomerSession>(path: string, method = 'GET', body?: unknown) {
    const response = await fetch(`${base}/api/commerce/${path}`, { method, headers: { cookie: this.header(), origin: base, 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }) })
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(';')[0]!; const index = pair.indexOf('='); this.cookies.set(pair.slice(0, index), pair.slice(index + 1)) }
    return { status: response.status, data: await response.json() as T }
  }
  async page(path: string) { return await fetch(base + path, { headers: { cookie: this.header() }, redirect: 'manual' }) }
}
const owner = new Session(), stranger = new Session()
function expiredToken(token: string): string {
  const [header, payload] = token.split('.')
  const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString()) as Record<string, unknown>
  const body = Buffer.from(JSON.stringify({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 })).toString('base64url')
  const signed = `${header}.${body}`
  return `${signed}.${createHmac('sha256', process.env.JWT_SECRET!).update(signed).digest('base64url')}`
}
const address = { first_name: 'Saved', last_name: 'Buyer', address_1: 'Profile street 1', city: 'Москва', country_code: 'ru', postal_code: '101000', is_default_shipping: true }
beforeAll(async () => {
  const headers = { 'x-publishable-api-key': process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY! }
  const regions = await fetch(medusa + '/store/regions', { headers }).then(r => r.json()); regionId = regions.regions[0].id
  const products = await fetch(medusa + '/store/products?handle=stikerpak-more', { headers }).then(r => r.json()); variantId = products.products[0].variants.find((variant: { id: string; sku: string | null }) => variant.sku === 'STICKER-PACK').id
})
describe('Storefront authentication through real isolated Nitro and Medusa', () => {
  it('guards private SSR and renders public auth forms without private caching', async () => {
    for (const path of ['/account/addresses', '/account/orders', '/account/orders/order_unknown']) {
      expect((await owner.page(path)).status).toBe(302)
    }
    const account = await owner.page('/account'); expect(account.status).toBe(302); expect(account.headers.get('location')).toContain('/login')
    for (const path of ['/login', '/register', '/reset-password']) {
      const page = await owner.page(path); expect(page.status).toBe(200); expect(page.headers.get('cache-control')).toContain('no-store'); expect(await page.text()).toContain('noindex')
    }
  })
  it('registers with a guest cart, preserves items and scopes SSR to this customer', async () => {
    expect((await owner.call('cart/create', 'POST', { region_id: regionId })).status).toBe(200)
    expect((await owner.call('cart/items', 'POST', { variant_id: variantId, quantity: 1 })).status).toBe(200)
    const registered = await owner.call('auth/register', 'POST', { email, password, first_name: 'Profile', last_name: 'Buyer' }); expect(registered.status).toBe(200); expect(registered.data.customer!.email).toBe(email)
    expect((await owner.call<CartResult>('cart')).data.cart!.items[0]!.quantity).toBe(1)
    const page = await owner.page('/account'); const html = await page.text(); expect(page.status).toBe(200); expect(html).toContain(email); expect(html).toContain('Личный кабинет'); expect(html).not.toContain(password); expect(html).not.toMatch(/"token"|"cart_id"/)
    expect((await stranger.call('session')).data.customer).toBeNull()
    const repeated = await owner.call('auth/register', 'POST', { email, password: 'Wrong-password' }); expect(repeated.status).toBe(401)
  })
  it('prefills authorized checkout from profile/address without automatic cart writes', async () => {
    expect((await owner.call('customer/addresses', 'POST', address)).status).toBe(200)
    const book = await owner.page('/account/addresses')
    expect(book.headers.get('cache-control')).toContain('no-store')
    expect((await book.text()).split('</main>')[0]).toContain('Profile street 1')
    const orders = await owner.page('/account/orders')
    expect((await orders.text()).split('</main>')[0]).toContain('Заказов пока нет')
    const page = await owner.page('/checkout'); const html = await page.text(); expect(page.status).toBe(200); expect(html).toContain(email); expect(html).toContain('Profile street 1'); expect(html).toContain('Оформление заказа недоступно')
  })
  it('saves authorized checkout and delivery through BFF, without payment', async () => {
    const value = { email, shipping_address: address, billing_address: address }
    expect((await owner.call('cart', 'POST', value)).status).toBe(200)
    const options = await owner.call<{ shipping_options: { id: string }[] }>('shipping'); expect(options.data.shipping_options.length).toBeGreaterThan(0)
    expect((await owner.call('shipping/select', 'POST', { option_id: options.data.shipping_options[0]!.id })).status).toBe(200)
    const cart = (await owner.call<CartResult>('cart')).data.cart!; expect(cart.payment).toEqual([]); expect(cart.shipping_methods.length).toBe(1)
    expect(await (await owner.page('/checkout')).text()).toContain('Profile street 1')
  })
  it('logs out, isolates another customer and claims a new guest cart on login', async () => {
    expect((await owner.call('auth/logout', 'POST')).status).toBe(200)
    expect((await owner.call('session')).data.customer).toBeNull(); expect((await owner.call<CartResult>('cart')).data.cart).toBeNull()
    expect((await owner.call('auth/login', 'POST', { email, password: 'Wrong-password' })).status).toBe(401)
    expect((await stranger.call('auth/register', 'POST', { email: `${stamp}-other@example.test`, password })).status).toBe(200)
    expect((await stranger.call<CartResult>('cart')).data.cart).toBeNull(); expect(await (await stranger.page('/account')).text()).not.toContain(email)
    expect((await owner.call('cart/create', 'POST', { region_id: regionId })).status).toBe(200)
    expect((await owner.call('cart/items', 'POST', { variant_id: variantId, quantity: 1 })).status).toBe(200)
    expect((await owner.call('auth/login', 'POST', { email, password })).status).toBe(200)
    expect((await owner.call<CartResult>('cart')).data.cart!.items.length).toBe(1)
    expect((await stranger.call<CartResult>('cart')).data.cart).toBeNull()
    const invalid = new Session(); invalid.cookies.set('starter_session', 'expired-or-invalid-seal')
    expect((await invalid.page('/account')).status).toBe(302)
  })
  it('delivers a reset email to Mailpit, resets through BFF and rejects reuse', async () => {
    expect((await owner.call('auth/password-reset', 'POST', { email })).status).toBe(200)
    expect((await owner.call('auth/password-reset', 'POST', { email: `${stamp}-missing@example.test` })).status).toBe(200)
    const mailpit = process.env.MAILPIT_HOST!
    let id = ''
    await expect.poll(async () => {
      const inbox = await fetch(mailpit + '/api/v1/messages?limit=100').then(r => r.json()) as { messages: { ID: string; To: { Address: string }[] }[] }
      id = inbox.messages.find(message => message.To.some(to => to.Address === email))?.ID ?? ''; return Boolean(id)
    }).toBe(true)
    const letter = await fetch(`${mailpit}/api/v1/message/${id}`).then(r => r.json()) as { Text: string }
    const link = new URL(letter.Text.match(/https?:\/\/[^\s]+reset-password\?[^\s]+/)![0]); expect(link.origin).toBe(base)
    const token = link.searchParams.get('token')!
    const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { exp: number; iat: number }; expect(claims.exp - claims.iat).toBeLessThanOrEqual(900)
    const page = await owner.page(link.pathname + link.search); const html = await page.text(); expect(page.status).toBe(200); expect(html).toContain('Новый пароль'); expect(page.headers.get('referrer-policy')).toBe('no-referrer'); expect(html.includes(token), 'reset proof must not be serialized').toBe(false)
    expect((await owner.call('auth/password-update', 'POST', { token: token + 'invalid', password })).status).toBe(401)
    expect((await owner.call('auth/password-update', 'POST', { token: expiredToken(token), password })).status).toBe(401)
    const nextPassword = 'Isolated-New-Password-123!'
    expect((await owner.call('auth/password-update', 'POST', { token, password: nextPassword })).status).toBe(200)
    expect((await owner.call('auth/password-update', 'POST', { token, password })).status).toBe(401)
    expect((await owner.call('auth/logout', 'POST')).status).toBe(200)
    expect((await owner.call('auth/login', 'POST', { email, password })).status).toBe(401)
    expect((await owner.call('auth/login', 'POST', { email, password: nextPassword })).status).toBe(200)
    const config = { name: 'starter_session', password: process.env.NUXT_SESSION_PASSWORD!, maxAge: 86400 }
    // Test-only secrets, supplied only to the isolated Vitest process, never to the browser.
    const native = await unsealSession({ headers: new Headers(), context: {} }, config, decodeURIComponent(owner.cookies.get('starter_session')!))
    const accessToken = native.data?.token as string
    expect(typeof accessToken).toBe('string')
    for (const [createdAt, jwt] of [[Date.now() - 2 * 86400_000, accessToken], [Date.now(), expiredToken(accessToken)]] as const) {
      const sealed = await sealSession({ headers: new Headers(), context: { sessions: { starter_session: { id: randomUUID(), createdAt, data: { token: jwt } } } } }, config)
      const expired = new Session(); expired.cookies.set('starter_session', sealed)
      expect((await expired.page('/account')).status).toBe(302)
      expect((await expired.page('/account/orders')).status).toBe(302)
      const session = await expired.call('session')
      expect(session.status).toBe(createdAt < Date.now() - 86400_000 ? 200 : 401)
      expect(JSON.stringify(session.data)).not.toContain(email)
    }
  })
})
