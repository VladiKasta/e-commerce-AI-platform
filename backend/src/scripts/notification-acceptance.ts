import retentionAcceptance from './notification-retention-acceptance'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { networkInterfaces } from 'node:os'
import SmtpProvider from '../modules/notification-smtp/providers/smtp/service'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import type { ExecArgs } from '@medusajs/framework/types'
import { Modules } from '@medusajs/framework/utils'
import { deliverNotification, notificationByKey, deliveryRecord, resendInput, type NotificationService, type NotificationRow } from '../utils/notification-delivery'
import retry from '../jobs/notification-retry'

/** Test-only explicit CLI. Cannot run against the working database/project. */
export default async function acceptance({ container }: ExecArgs) {
  assert.equal(process.env.NODE_ENV, 'test')
  assert.equal(process.env.SDK_TEST_ENV, 'isolated')
  assert.match(process.env.INTEGRATION_TEST_PROJECT ?? '', /^ecommerce-integration-\d{14}-\d+$/)
  assert.ok(process.env.DATABASE_URL?.endsWith('/starter_integration'))
  const credentials: { email: string; password: string } = JSON.parse(readFileSync(0,'utf8'))
  const service = container.resolve<NotificationService>(Modules.NOTIFICATION)
  const fixture = async (mode?: string): Promise<{ project: string; key: string; messages: Array<{ recipient: string; body: string }> }> => {
    const response = await fetch('http://storefront:2526', mode ? { method:'POST', body:JSON.stringify({ mode }) } : undefined)
    assert.equal(response.status,200); return await response.json() as Awaited<ReturnType<typeof fixture>>
  }
  let control: Awaited<ReturnType<typeof fixture>> | undefined
  for (let i=0;i<20;i++) { try { control = await fixture(); break } catch { await new Promise(resolve=>setTimeout(resolve,50)) } }
  assert.equal(control?.project,process.env.INTEGRATION_TEST_PROJECT)
  const key = control!.key
  const request = async <T>(path: string, method='GET', body?: unknown, token?: string, extra: Record<string,string> = {}) => {
    const response = await fetch(`http://medusa:9000${path}`, { method, headers:{'content-type':'application/json','x-publishable-api-key':key,...(token?{authorization:`Bearer ${token}`} : {}),...extra}, ...(body===undefined?{}:{body:JSON.stringify(body)}) })
    const data: unknown = await response.json().catch(()=>null)
    return { status:response.status, data:data as T }
  }
  const wait = async (fn:()=>Promise<boolean>) => {
    for (let i=0;i<50;i++) { if(await fn())return; await new Promise(resolve=>setTimeout(resolve,100)) }
    assert.fail('Expected isolated event outcome within 5 seconds')
  }
  const sample = (name:string) => ({ channel:'email', to:`${name}@example.test`, template:'form-submission-manager', data:{title:'Fixture',submission_id:'fixture'}, idempotency_key:`fixture:${name}:${randomUUID()}` })
  const failed = async (mode:string, code:string) => {
    await fixture(mode)
    const input=sample(mode)
    assert.equal(await deliverNotification(container,input),'failed')
    const row=(await notificationByKey(service,input.idempotency_key))!
    assert.equal(row.status,'failure'); assert.equal(deliveryRecord(row)?.code,code)
    assert.ok(!JSON.stringify(row.provider_data).includes('DO_NOT_LOG'))
    return row
  }
  const address=Object.values(networkInterfaces()).flat().find(item=>item?.family==='IPv4'&&!item.internal)?.address
  assert.ok(address)
  const blackhole=address.split('.').slice(0,3).join('.')+'.250'
  const transport=new SmtpProvider({logger:container.resolve(ContainerRegistrationKeys.LOGGER)},{host:blackhole,port:2525,from_email:'fixture@example.test',connection_timeout_ms:100,greeting_timeout_ms:100,socket_timeout_ms:100})
  await assert.rejects(transport.send({to:'fixture@example.test',channel:'email',template:'form-submission-manager',data:{title:'Fixture',submission_id:'fixture'}}),error=>error instanceof Error&&error.message.includes('SMTP_DELIVERY[ETIMEDOUT'))
  console.log('PASS real TCP connect timeout on unused isolated Docker address')
  const offline=await failed('outage','ESOCKET')
  const terminal=await failed('auth-failure','EAUTH')
  assert.equal(deliveryRecord(terminal)?.retryable,false)
  const timed=await failed('timeout','ETIMEDOUT')
  assert.equal(deliveryRecord(timed)?.retryable,true)
  await fixture('healthy')
  await retry(container)
  assert.equal((await notificationByKey(service,offline.idempotency_key!))!.status,'success')
  assert.equal((await notificationByKey(service,terminal.idempotency_key!))!.status,'failure')
  assert.equal(await deliverNotification(container,resendInput(terminal),'operator'),'sent')
  console.log('PASS SMTP outage/auth/timeout, scheduled recovery and explicit terminal retry')
  const duplicate=sample('duplicate')
  const before=(await fixture()).messages.length
  await Promise.all([deliverNotification(container,duplicate),deliverNotification(container,duplicate)])
  assert.equal((await fixture()).messages.length,before+1)
  const ambiguous=await failed('ambiguous','ECONNECTION')
  const uncertain=(await fixture()).messages.length
  await fixture('healthy'); await deliverNotification(container,resendInput(ambiguous),'operator')
  assert.equal((await fixture()).messages.length,uncertain+1) // first DATA was accepted, second delivered again
  console.log('PASS duplicate events serialized; delivered-but-unacknowledged can duplicate')
  const budget=await failed('outage','ESOCKET')
  await deliverNotification(container,resendInput(budget),'retry'); await deliverNotification(container,resendInput(budget),'retry')
  assert.equal(deliveryRecord((await notificationByKey(service,budget.idempotency_key!))!)?.attempts,3)
  assert.equal(await deliverNotification(container,resendInput(budget),'retry'),'skipped')
  await fixture('healthy')
  const admin=await request<{token:string}>('/auth/user/emailpass','POST',credentials); assert.equal(admin.status,200)
  const adminToken=admin.data.token
  const stamp=`notify-${Date.now()}`
  const email=`${stamp}@example.test`, customerPassword=randomUUID()
  await request('/auth/customer/emailpass/register','POST',{email,password:customerPassword})
  await fixture('outage')
  assert.equal((await request('/auth/customer/emailpass/reset-password','POST',{identifier:email})).status,201)
  let reset:NotificationRow | undefined
  await wait(async()=>{ reset=(await service.listNotifications({to:email,channel:'email'}, {take:1,order:{created_at:'DESC'}}))[0] as NotificationRow|undefined;return reset?.status==='failure' })
  await fixture('healthy'); assert.equal(await deliverNotification(container,resendInput(reset!),'operator'),'sent')
  const token=reset!.data!.token as string
  const decoded: {exp:number;iat:number}=JSON.parse(Buffer.from(token.split('.')[1]!,'base64url').toString())
  assert.ok(decoded.exp-decoded.iat<=900)
  const newPassword=randomUUID()
  assert.equal((await request('/auth/customer/emailpass/update','POST',{password:newPassword},token)).status,200)
  assert.equal((await request('/auth/customer/emailpass/update','POST',{password:newPassword},token)).status,401)
  console.log('PASS password reset after SMTP recovery; native TTL and single use')
  const form=await request<{form:{id:string}}>('/admin/forms','POST',{slug:stamp,title:'Outage',active:true,fields:[{key:'email',type:'email',label:'Email',required:true}],notification_recipients:[`${stamp}-manager@example.test`]},adminToken);assert.equal(form.status,201)
  await fixture('outage')
  const submission=await request<{submission:{id:string}}>(`/store/forms/${stamp}/submissions`,'POST',{values:{email}},undefined,{'Idempotency-Key':stamp}); assert.equal(submission.status,202)
  const saved=await request<{submissions:Array<{values:{email:string}}> }>(`/admin/forms/${form.data.form.id}/submissions`,'GET',undefined,adminToken)
  assert.equal(saved.status,200);assert.equal(saved.data.submissions.length,1);assert.ok(saved.data.submissions[0]!.values.email===email)
  await wait(async()=> (await service.listNotifications({to:`${stamp}-manager@example.test`,channel:'email'},{take:1}))[0]?.status==='failure')
  // A real native checkout persists its order even while SMTP is unavailable.
  const regions=await request<{regions:Array<{id:string}>}>('/store/regions')
  const products=await request<{products:Array<{variants:Array<{id:string}>}>}>('/store/products?handle=stikerpak-more')
  const cart=await request<{cart:{id:string}}>('/store/carts','POST',{region_id:regions.data.regions[0]!.id})
  assert.equal((await request(`/store/carts/${cart.data.cart.id}/line-items`,'POST',{variant_id:products.data.products[0]!.variants[0]!.id,quantity:1})).status,200)
  const orderEmail=`order-${stamp}@example.test`
  await request(`/store/carts/${cart.data.cart.id}`,'POST',{email:orderEmail,shipping_address:{first_name:'Fixture',last_name:'Outage',address_1:'Test',city:'Москва',country_code:'ru'}})
  const shipping=await request<{shipping_options:Array<{id:string}>}>(`/store/shipping-options?cart_id=${cart.data.cart.id}`)
  assert.equal((await request(`/store/carts/${cart.data.cart.id}/shipping-methods`,'POST',{option_id:shipping.data.shipping_options[0]!.id})).status,200)
  const collection=await request<{payment_collection:{id:string}}>('/store/payment-collections','POST',{cart_id:cart.data.cart.id})
  await request(`/store/payment-collections/${collection.data.payment_collection.id}/payment-sessions`,'POST',{provider_id:'pp_cod_cash'})
  const completed=await request<{order:{id:string}}>(`/store/carts/${cart.data.cart.id}/complete`,'POST',{})
  assert.equal(completed.status,200)
  assert.equal((await request(`/admin/orders/${completed.data.order.id}`,'GET',undefined,adminToken)).status,200)
  await wait(async()=> (await service.listNotifications({to:orderEmail,channel:'email'},{take:1}))[0]?.status==='failure')
  await fixture('healthy');await retry(container)
  console.log('PASS native order and FormSubmission persisted during SMTP outage')
  // Admin security audit: separate permanent account, no change to the test owner.
  const userEmail=`admin-${stamp}@example.test`, userPassword=randomUUID()
  const invite=await request<{invite:{token:string}}>('/admin/invites','POST',{email:userEmail},adminToken)
  const identity=await request<{token:string}>('/auth/user/emailpass/register','POST',{email:userEmail,password:userPassword})
  const accepted=await request<{user:{id:string}}>(`/admin/invites/accept?token=${encodeURIComponent(invite.data.invite.token)}`,'POST',{},identity.data.token);assert.equal(accepted.status,200)
  const logged=await request<{token:string}>('/auth/user/emailpass','POST',{email:userEmail,password:userPassword});assert.equal(logged.status,200)
  assert.equal((await request('/auth/user/emailpass/reset-password','POST',{identifier:userEmail})).status,201)
  let adminReset:NotificationRow|undefined
  await wait(async()=>{ adminReset=(await service.listNotifications({to:userEmail,channel:'email'},{take:1,order:{created_at:'DESC'}}))[0] as NotificationRow|undefined;return adminReset?.status==='success' })
  const adminResetToken=adminReset!.data!.token as string
  const adminNewPassword=randomUUID()
  assert.equal((await request('/auth/user/emailpass/update','POST',{password:adminNewPassword},adminResetToken)).status,200)
  assert.equal((await request('/auth/user/emailpass/update','POST',{password:adminNewPassword},adminResetToken)).status,401)
  assert.equal((await request('/auth/user/emailpass','POST',{email:userEmail,password:userPassword})).status,401)
  const oldAfterPassword=(await request('/admin/users','GET',undefined,logged.data.token)).status
  assert.equal((await request(`/admin/users/${accepted.data.user.id}`,'DELETE',undefined,adminToken)).status,200)
  const oldAfterDelete=(await request('/admin/users','GET',undefined,logged.data.token)).status
  assert.equal(oldAfterPassword,200) // stateless JWT is not revoked by a password change
  assert.equal(oldAfterDelete,401) // project guard requires an existing native User
  console.log(`ADMIN_JWT_AUDIT password_change_status=${oldAfterPassword} deleted_user_status=${oldAfterDelete}`)
  console.log('PASS admin native email reset, old password rejection and single use; Forms persisted during outage')
  if (process.env.NOTIFICATION_RETENTION_ACCEPTANCE === 'true') await retentionAcceptance({ container, args: [] })
}
