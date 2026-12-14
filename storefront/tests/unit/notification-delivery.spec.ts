import { beforeAll, describe, expect, it, vi } from 'vitest'
type Row = { id: string; to: string; channel: string; template: string; status: string; idempotency_key: string; created_at: Date; provider_data?: Record<string, unknown> }
let module: { deliverNotification: (container: unknown,input: unknown,source?: string)=>Promise<string>; retryEligible:(row:unknown,now?:number)=>boolean; smtpFailure:(error:unknown)=>{code:string;retryable:boolean}; resetTokenExpired:(row:unknown,now?:number)=>boolean }
let job: (container: unknown)=>Promise<void>
let log: { safeLogUrl: (url?:string)=>string }
let templates: { renderTemplate:(input:unknown,context:unknown)=>{text:string} }
beforeAll(async()=>{
  const root=process.env.BACKEND_SRC_DIR??'/server/repo/backend/src'
  module=await import(`${root}/utils/notification-delivery`)
  job=(await import(`${root}/jobs/notification-retry`)).default
  log=await import(`${root}/utils/http-log-redaction`)
  templates=await import(`${root}/modules/notification-smtp/providers/smtp/templates`)
})
function context() {
  const rows: Row[]=[]
  const service={
    listNotifications:vi.fn(async(filters:{idempotency_key?:string},options?:{skip?:number;take?:number})=> filters.idempotency_key ? rows.filter(row=>row.idempotency_key===filters.idempotency_key) : rows.slice(options?.skip??0,(options?.skip??0)+(options?.take??200))),
    updateNotifications:vi.fn(async(update:{id:string;provider_data:Record<string,unknown>})=>{Object.assign(rows.find(row=>row.id===update.id)!,update)}),
    createNotifications:vi.fn(async(input:Row)=>{let row=rows.find(row=>row.idempotency_key===input.idempotency_key);if(!row){row={...input,id:`noti_${rows.length}`,created_at:new Date()};rows.push(row)}Object.assign(row,input,{status:'success'})}),
  }
  const logger={info:vi.fn(),warn:vi.fn(),error:vi.fn()}
  const services:Record<string,unknown>={notification:service,logger,locking:{execute:async(_key:string,fn:()=>Promise<unknown>)=>fn()}}
  return { rows,service,container:{resolve:(name:string)=>services[name]} }
}
const sample=()=>({id:'noti_fixture',to:'fixture@example.test',channel:'email',template:'form-submission-manager',status:'failure',idempotency_key:'fixture',created_at:new Date(),provider_data:{starter_delivery:{attempts:1,in_progress:false,retryable:true,last_attempt_at:new Date().toISOString()}}})
describe('Notification delivery reliability',()=>{
  it('classifies only sanitized provider markers, including wrapped native errors',()=>{
    expect(module.smtpFailure(new AggregateError([new Error('Failed: SMTP_DELIVERY[EAUTH,535,terminal]')]))).toEqual({code:'EAUTH',response_code:535,retryable:false})
    expect(module.smtpFailure(new Error('SMTP_DELIVERY[ETIMEDOUT,0,retry]')).retryable).toBe(true)
    expect(module.smtpFailure(new Error('sensitive@example.test token=secret'))).toEqual({code:'DELIVERY_UNKNOWN',retryable:false})
  })
  it('bounds attempts and refuses unknown/in-progress/expired records',()=>{
    expect(module.retryEligible(sample())).toBe(true)
    for(const patch of [{attempts:3},{in_progress:true},{retryable:false}]){const row=sample();Object.assign(row.provider_data.starter_delivery,patch);expect(module.retryEligible(row)).toBe(false)}
    expect(module.retryEligible({...sample(),provider_data:{}})).toBe(false)
    const expired=Buffer.from(JSON.stringify({exp:1})).toString('base64url')
    expect(module.resetTokenExpired({template:'admin-password-reset',data:{token:`header.${expired}.signature`}})).toBe(true)
  })
  it('duplicate events never retry failures; explicit operator can repair a terminal failure',async()=>{
    const ctx=context(), row=sample();ctx.rows.push(row)
    expect(await module.deliverNotification(ctx.container,row)).toBe('skipped');expect(ctx.service.createNotifications).not.toHaveBeenCalled()
    row.provider_data={starter_delivery:{attempts:3,in_progress:false,retryable:false,last_attempt_at:new Date().toISOString()}}
    expect(await module.deliverNotification(ctx.container,row,'operator')).toBe('sent')
    expect(ctx.service.createNotifications).toHaveBeenCalledOnce()
    expect(await module.deliverNotification(ctx.container,row)).toBe('skipped')
  })
  it('paginates past 200 successes and retries a later failure',async()=>{
    const ctx=context()
    for(let i=0;i<200;i++)ctx.rows.push({...sample(),id:`noti_success${i}`,idempotency_key:`success${i}`,status:'success'})
    ctx.rows.push(sample());await job(ctx.container)
    expect(ctx.service.createNotifications).toHaveBeenCalledOnce()
    expect(ctx.rows[200]!.status).toBe('success')
  })
  it('scrubs query and referrer log values without touching the actual reset URL contract',()=>{
    expect(log.safeLogUrl('/app/reset-password?token=secret')).toBe('/app/reset-password')
    expect(log.safeLogUrl('https://shop.test/app/reset-password?token=secret')).toBe('https://shop.test/app/reset-password')
    const result=templates.renderTemplate({template:'admin-password-reset',data:{email:'owner@example.test',token:'fixture'}},{store_name:'Store',site_url:'https://shop.test',admin_url:'https://admin.test/app'})
    expect(result.text).toContain('https://admin.test/app/reset-password?token=fixture')
    expect(result.text).not.toContain('email=')
  })
})
