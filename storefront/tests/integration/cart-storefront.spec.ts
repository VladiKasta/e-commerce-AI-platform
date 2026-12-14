import { beforeAll, describe, expect, it } from 'vitest'
import type { CartResult } from '#shared/types/private-commerce'
const base = process.env.TEST_STOREFRONT_URL!, medusa = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!
let adminToken = '', regionId = '', variantId = '', otherVariant = '', zeroVariant = '', code = ''
class Session {
  cookies = new Map<string,string>()
  header() { return [...this.cookies].map(([key,value]) => `${key}=${value}`).join('; ') }
  async call(path: string, method = 'GET', body?: unknown) {
    const response = await fetch(`${base}/api/commerce/${path}`, { method, headers: { cookie: this.header(), origin: base, 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }) })
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(';')[0]!; const index = pair.indexOf('='); this.cookies.set(pair.slice(0,index),pair.slice(index+1)) }
    return { status: response.status, body: await response.json() as CartResult, headers: response.headers }
  }
}
const owner = new Session(), stranger = new Session()
async function admin<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(medusa + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  expect(r.ok, path).toBe(true); return r.json() as Promise<T>
}
beforeAll(async () => {
  const auth = await fetch(medusa+'/auth/user/emailpass', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD }) })
  expect(auth.status).toBe(200); adminToken = (await auth.json()).token
  const keys = await admin<{api_keys:{token:string;sales_channels:{id:string}[]}[]}>('/admin/api-keys?type=publishable')
  const channel = keys.api_keys.find(item=>item.token===key)!.sales_channels[0]!.id
  regionId = (await (await fetch(medusa+'/store/regions',{headers:{'x-publishable-api-key':key}})).json()).regions[0].id
  const stamp = `cart-ui-${Date.now()}`
  const p = await admin<{product:{id:string;variants:{id:string;title:string}[]}}>('/admin/products',{title:stamp,handle:stamp,status:'published',sales_channels:[{id:channel}],options:[{title:'Цвет',values:['Красный','Синий','Нет']}],variants:[{title:'Красный',options:{'Цвет':'Красный'},manage_inventory:false,prices:[{currency_code:'rub',amount:1000}]},{title:'Синий',options:{'Цвет':'Синий'},manage_inventory:false,prices:[{currency_code:'rub',amount:1500}]},{title:'Нет',options:{'Цвет':'Нет'},manage_inventory:true,prices:[{currency_code:'rub',amount:1000}]}]})
  variantId=p.product.variants.find(v=>v.title==='Красный')!.id;otherVariant=p.product.variants.find(v=>v.title==='Синий')!.id;zeroVariant=p.product.variants.find(v=>v.title==='Нет')!.id
  code=`CART${Date.now()}`
  await admin('/admin/promotions',{code,status:'active',type:'standard',application_method:{type:'percentage',value:10,target_type:'items',allocation:'each',max_quantity:10}})
})
describe('Cart storefront: real Medusa + Nitro, no payment operations',()=>{
  it('does not create on GET; isolates cookies and public proof',async()=>{
    const initial=await owner.call('cart');expect(initial.status).toBe(200);expect(initial.body.cart).toBeNull()
    expect(initial.headers.get('cache-control')).toContain('no-store')
    expect(initial.headers.getSetCookie().join(';')).toMatch(/HttpOnly/i)
    expect((await stranger.call('cart')).body.cart).toBeNull()
    const page=await fetch(base+'/cart',{headers:{cookie:owner.header()}});expect(page.status).toBe(200)
    const html=await page.text();expect(html).toContain('Ваша корзина пуста');expect(html).toContain('noindex,follow')
  })
  it('adds, merges variants, updates amounts and persists guest SSR',async()=>{
    expect((await owner.call('cart/create','POST',{region_id:regionId})).status).toBe(200)
    expect((await owner.call('cart/items','POST',{variant_id:variantId,quantity:1})).status).toBe(200)
    const repeated=await owner.call('cart/items','POST',{variant_id:variantId,quantity:1});expect(repeated.body.cart!.items[0]!.quantity).toBe(2)
    const mixed=await owner.call('cart/items','POST',{variant_id:otherVariant,quantity:1});expect(mixed.body.cart!.items).toHaveLength(2)
    expect(mixed.body.cart!.total).toBe(3500)
    const line=mixed.body.cart!.items.find(i=>i.variant_id===variantId)!
    const updated=await owner.call(`cart/items/${line.id}`,'POST',{quantity:3});expect(updated.status).toBe(200);expect(updated.body.cart!.total).toBe(4500)
    expect(updated.body.cart!.items.find(i=>i.id===line.id)!.total).toBe(3000)
    expect(JSON.stringify(updated.body)).not.toMatch(/cart_[A-Za-z0-9]+|"token"|"cart_id"/)
    const page=await fetch(base+'/cart',{headers:{cookie:owner.header()}});const html=await page.text();expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toContain('no-store');expect(page.headers.get('vary')).toMatch(/cookie/i)
    expect(html).toContain('Красный');expect(html).toContain('Стоимость позиции');expect(html).toContain('Определяется при оформлении');expect(html).not.toMatch(/cart_[A-Za-z0-9]+/)
    expect((await stranger.call('cart')).body.cart).toBeNull()
  })
  it('keeps distinct authenticated customers and claims the existing guest cart',async()=>{
    const before=(await owner.call('cart')).body.cart!
    const stamp=Date.now()
    const a=await owner.call('auth/register','POST',{email:`cart-owner-${stamp}@example.test`,password:'Cart-Isolated-Test-Password-9!'})
    const b=await stranger.call('auth/register','POST',{email:`cart-stranger-${stamp}@example.test`,password:'Cart-Isolated-Test-Password-9!'})
    expect(a.status).toBe(200);expect(b.status).toBe(200)
    expect((await owner.call('cart')).body.cart!.items).toEqual(before.items)
    expect((await stranger.call('cart')).body.cart).toBeNull()
    expect((await stranger.call('cart/create','POST',{region_id:regionId})).body.cart!.items).toEqual([])
    expect((await owner.call('cart')).body.cart!.total).toBe(before.total)
  })
  it('applies/removes actual promotion, rejects invalid code without inventing a discount',async()=>{
    const applied=await owner.call('cart/promotions','POST',{promo_codes:[code]});expect(applied.status).toBe(200)
    expect(applied.body.cart!.promotions.some(p=>p.code===code)).toBe(true);expect(applied.body.cart!.discount_total).toBe(450);expect(applied.body.cart!.total).toBe(4050)
    const removed=await owner.call('cart/promotions','DELETE',{promo_codes:[code]});expect(removed.status).toBe(200);expect(removed.body.cart!.discount_total).toBe(0)
    const invalid=await owner.call('cart/promotions','POST',{promo_codes:['NOT-A-PROMOTION-10-6']});expect(invalid.status).toBe(400);const unchanged=(await owner.call('cart')).body.cart!;expect(unchanged.promotions).toEqual([]);expect(unchanged.discount_total).toBe(0)
  })
  it('preserves cart on insufficient stock/unknown variant and processes sequential edits',async()=>{
    const before=(await owner.call('cart')).body.cart!
    expect((await owner.call('cart/items','POST',{variant_id:zeroVariant,quantity:1})).status).toBe(400)
    expect((await owner.call('cart/items','POST',{variant_id:'variant_missing_cart_ui',quantity:1})).status).toBe(400)
    expect((await owner.call('cart')).body.cart!.total).toBe(before.total)
    const line=before.items[0]!
    for(const quantity of [1,2,3]) expect((await owner.call(`cart/items/${line.id}`,'POST',{quantity})).status).toBe(200)
    expect((await owner.call('cart')).body.cart!.items.find(i=>i.id===line.id)!.quantity).toBe(3)
  })
  it('deletes items including the last one and leaves checkout informational',async()=>{
    const cart=(await owner.call('cart')).body.cart!
    for(const item of cart.items) expect((await owner.call(`cart/items/${item.id}`,'DELETE')).status).toBe(200)
    expect((await owner.call('cart')).body.cart!.items).toEqual([])
    const html=await (await fetch(base+'/cart',{headers:{cookie:owner.header()}})).text();expect(html).toContain('Ваша корзина пуста')
    const checkoutResponse=await fetch(base+'/checkout');expect(checkoutResponse.status).toBe(200);const checkout=await checkoutResponse.text();expect(checkout).toContain('Оплата пока не подключена')
  })
})
