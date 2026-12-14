import { beforeAll, describe, expect, it } from 'vitest'
import type { CartResult } from '#shared/types/private-commerce'
import type { HttpTypes } from '@medusajs/types'
const base=process.env.TEST_STOREFRONT_URL!, medusa=process.env.NUXT_MEDUSA_URL!, key=process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!
let regionId='',variantId='',adminToken=''
let initialOrderCount=0
class Session {
  cookies = new Map<string,string>()
  header() { return [...this.cookies].map(([key,value]) => `${key}=${value}`).join('; ') }
  async call(path: string, method = 'GET', body?: unknown) {
    const response = await fetch(`${base}/api/commerce/${path}`, { method, headers: { cookie: this.header(), origin: base, 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }) })
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(';')[0]!; const index = pair.indexOf('='); this.cookies.set(pair.slice(0,index),pair.slice(index+1)) }
    return { status: response.status, body: await response.json() as CartResult, headers: response.headers }
  }
}

const owner=new Session(),stranger=new Session()
async function options() { const r=await fetch(base+'/api/commerce/shipping',{headers:{cookie:owner.header()}});expect(r.status).toBe(200);return await r.json() as HttpTypes.StoreShippingOptionListResponse }
beforeAll(async()=>{
 const auth=await fetch(medusa+'/auth/user/emailpass',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});expect(auth.status).toBe(200);adminToken=(await auth.json()).token
 const orders=await fetch(medusa+'/admin/orders?limit=1',{headers:{authorization:`Bearer ${adminToken}`}});expect(orders.status).toBe(200);initialOrderCount=(await orders.json()).count
 const regions=await(await fetch(medusa+'/store/regions',{headers:{'x-publishable-api-key':key}})).json();regionId=regions.regions[0].id
 const products=await(await fetch(medusa+'/store/products?handle=stikerpak-more&fields=+variants.inventory_quantity',{headers:{'x-publishable-api-key':key}})).json()
 variantId=products.products[0].variants.find((variant: { id: string; sku: string | null }) => variant.sku === 'STICKER-PACK').id
})
const address={first_name:'Guest',last_name:'Buyer',phone:'+70000000000',address_1:'Test street 1',address_2:'2',city:'Москва',postal_code:'101000',country_code:'ru',province:'Москва',company:''}
describe('Checkout before payment: real isolated Medusa and Nitro',()=>{
 it('renders empty checkout without cart/order creation and with noindex',async()=>{
  expect((await owner.call('cart')).body.cart).toBeNull()
  const r=await fetch(base+'/checkout',{headers:{cookie:owner.header()}});const html=await r.text();expect(r.status).toBe(200);expect(html).toContain('Ваша корзина пуста');expect(html).toContain('noindex,follow')
 })
 it('persists guest contact and both addresses; rejects malformed email and preserves existing values',async()=>{
  expect((await owner.call('cart/create','POST',{region_id:regionId})).status).toBe(200)
  expect((await owner.call('cart/items','POST',{variant_id:variantId,quantity:1})).status).toBe(200)
  const saved=await owner.call('cart','POST',{email:'checkout-guest@example.test',shipping_address:address,billing_address:{...address,first_name:'Payer'}})
  expect(saved.status).toBe(200);expect(saved.body.cart!.email).toBe('checkout-guest@example.test');expect(saved.body.cart!.shipping_address).toMatchObject(address);expect(saved.body.cart!.billing_address!.first_name).toBe('Payer')
  expect((await owner.call('cart','POST',{email:'not-an-email'})).status).toBe(400)
  expect((await owner.call('cart','POST',{shipping_address:{...address,country_code:'invalid-country'}})).status).toBe(400)
  const reread=await owner.call('cart');expect(reread.body.cart!.email).toBe('checkout-guest@example.test')
  const r=await fetch(base+'/checkout',{headers:{cookie:owner.header()}});const html=await r.text();expect(r.status).toBe(200);expect(html).toContain('checkout-guest@example.test');expect(html).toContain('Test street 1');expect(html).toContain('Payer');expect(html).not.toMatch(/cart_[A-Za-z0-9]+|pay_col_[A-Za-z0-9]+/);expect(r.headers.get('cache-control')).toContain('no-store')
  expect((await stranger.call('cart')).body.cart).toBeNull()
 })
 it('loads/selects/changes real delivery methods and uses backend totals',async()=>{
  const initial=await owner.call('cart');const list=await options();expect(list.shipping_options.length).toBeGreaterThan(1)
  expect((await owner.call('shipping/select','POST',{option_id:list.shipping_options[0]!.id})).status).toBe(200)
  const selected=(await owner.call('cart')).body.cart!;expect(selected.shipping_methods[0]!.shipping_option_id).toBe(list.shipping_options[0]!.id);expect(typeof selected.shipping_total).toBe('number');expect(selected.total).toBeGreaterThanOrEqual(initial.body.cart!.total)
  expect((await owner.call('shipping/select','POST',{option_id:list.shipping_options[1]!.id})).status).toBe(200)
  const changed=(await owner.call('cart')).body.cart!;expect(changed.shipping_methods.some(method=>method.shipping_option_id===list.shipping_options[1]!.id)).toBe(true)
  expect((await owner.call('shipping/select','POST',{option_id:'so_unknown_checkout'})).status).toBe(400)
 })
 it('refreshes address/options and cart contents; never creates payment collection/session or order',async()=>{
  expect((await owner.call('cart','POST',{shipping_address:{...address,city:'Санкт-Петербург',postal_code:'190000'}})).status).toBe(200)
  expect((await options()).shipping_options.length).toBeGreaterThan(0)
  const line=(await owner.call('cart')).body.cart!.items[0]!
  expect((await owner.call(`cart/items/${line.id}`,'POST',{quantity:2})).status).toBe(200)
  const cart=(await owner.call('cart')).body.cart!;expect(cart.items[0]!.quantity).toBe(2);expect(cart.payment).toEqual([])
  const html=await(await fetch(base+'/checkout',{headers:{cookie:owner.header()}})).text();expect(html).toContain('Количество: 2');expect(html).toContain('Оформление заказа недоступно');expect(html).toContain('Оплата пока не подключена')
  const orders=await fetch(medusa+'/admin/orders?limit=1',{headers:{authorization:`Bearer ${adminToken}`}});expect(orders.status).toBe(200);expect((await orders.json()).count).toBe(initialOrderCount)
 })
})
