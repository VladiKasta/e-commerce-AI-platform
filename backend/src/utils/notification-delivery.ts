import type { ILockingModule, NotificationTypes } from '@medusajs/framework/types'
import { MedusaError, Modules } from '@medusajs/framework/utils'

export type NotificationRow = NotificationTypes.NotificationDTO & { idempotency_key?: string | null }
export type DeliveryRecord = { attempts: number; in_progress: boolean; code?: string; response_code?: number; retryable?: boolean; last_attempt_at: string }
export type NotificationService = NotificationTypes.INotificationModuleService & {
  updateNotifications(input: { id: string; provider_data: Record<string, unknown> }): Promise<unknown>
}
type Container = { resolve<T>(key: string): T }
export function deliveryRecord(row: Pick<NotificationRow, 'provider_data'>): DeliveryRecord | undefined {
  const value = row.provider_data?.starter_delivery
  if (!value || typeof value !== 'object') return undefined
  const record = value as Partial<DeliveryRecord>
  return Number.isInteger(record.attempts) && record.attempts! > 0 && typeof record.last_attempt_at === 'string' ? record as DeliveryRecord : undefined
}
export function retryWindowMs(row: Pick<NotificationRow, 'template'>): number {
  return Number(row.template === 'customer-password-reset' || row.template === 'admin-password-reset' || row.template === 'order-transfer-request'
    ? process.env.NOTIFICATION_RETRY_WINDOW_MINUTES || '15'
    : process.env.NOTIFICATION_RETRY_TRANSACTIONAL_WINDOW_MINUTES || '1440') * 60_000
}
export function resetTokenExpired(input: { template?: string | null; data?: Record<string, unknown> | null }, now = Date.now()): boolean {
  if (input.template !== 'customer-password-reset' && input.template !== 'admin-password-reset') return false
  // This is only an upper delivery deadline, not JWT authentication/validation.
  try {
    const token = input.data?.token
    if (typeof token !== 'string') return true
    const payload: unknown = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'))
    const exp = payload && typeof payload === 'object' && 'exp' in payload ? payload.exp : undefined
    return typeof exp !== 'number' || !Number.isFinite(exp) || exp * 1000 <= now
  } catch { return true }
}
export function retryEligible(row: NotificationRow, now = Date.now()): boolean {
  const record = deliveryRecord(row)
  return row.channel === 'email' && row.status === 'failure' && Boolean(row.idempotency_key) && Boolean(record?.retryable) && !record?.in_progress &&
    record!.attempts < Number(process.env.NOTIFICATION_RETRY_MAX_ATTEMPTS || '3') &&
    now - new Date(row.created_at).getTime() <= retryWindowMs(row) && !resetTokenExpired(row, now)
}
export function smtpFailure(error: unknown, depth = 0): { code: string; response_code?: number; retryable: boolean } {
  if (depth > 4) return { code: 'DELIVERY_UNKNOWN', retryable: false }
  if (error && typeof error === 'object' && 'errors' in error && Array.isArray(error.errors)) {
    const nested: unknown = error.errors[0]
    return smtpFailure(nested, depth + 1)
  }
  // Only parse our own machine-readable marker after Medusa wraps a provider error.
  const message = error instanceof Error ? error.message : ''
  const marker = /SMTP_DELIVERY\[([A-Z_0-9]+),(\d{3}|0),(retry|terminal)\]/.exec(message)
  if (marker) return { code: marker[1]!, ...(Number(marker[2]) ? { response_code: Number(marker[2]) } : {}), retryable: marker[3] === 'retry' }
  return { code: 'DELIVERY_UNKNOWN', retryable: false }
}
export async function notificationByKey(service: NotificationService, key: string): Promise<NotificationRow | undefined> {
  const filter = { channel: 'email', idempotency_key: key }
  return (await service.listNotifications(filter, { take: 1 }))[0] as NotificationRow | undefined
}
export const notificationDeliveryLockKey = (key: string): string => `notification-delivery:${key}`
export async function deliverNotification(container: Container, input: NotificationTypes.CreateNotificationDTO, source: 'event' | 'retry' | 'operator' = 'event') {
  const service = container.resolve<NotificationService>(Modules.NOTIFICATION)
  if (input.channel !== 'email' || !input.idempotency_key) { await service.createNotifications(input); return 'sent' as const }
  return await container.resolve<ILockingModule>(Modules.LOCKING).execute(notificationDeliveryLockKey(input.idempotency_key), async () => {
    const row = await notificationByKey(service, input.idempotency_key!)
    if (!row && source !== 'event') return 'skipped' as const // retention may have removed a stale retry selection
    if (row && row.status !== 'failure') return 'skipped' as const
    if (row && source === 'event') return 'skipped' as const // duplicate events are not retry commands
    if (row && source === 'retry' && !retryEligible(row)) return 'skipped' as const
    if (resetTokenExpired(row ?? input)) return 'expired' as const
    const before = row ? deliveryRecord(row) : undefined
    const record: DeliveryRecord = { attempts: (before?.attempts ?? (row ? 1 : 0)) + 1, in_progress: true, last_attempt_at: new Date().toISOString() }
    const providerData = { ...(row?.provider_data ?? input.provider_data), starter_delivery: record }
    if (row) await service.updateNotifications({ id: row.id, provider_data: providerData })
    let failure: ReturnType<typeof smtpFailure> | undefined
    try { await service.createNotifications({ ...input, provider_data: providerData }) } catch (error) { failure = smtpFailure(error) }
    const stored = await notificationByKey(service, input.idempotency_key!)
    if (!stored) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, 'Notification persistence failed')
    const result = stored.status === 'success' ? 'sent' : 'failed'
    const finished = { ...record, in_progress: false, ...(result === 'failed' ? failure ?? { code: 'DELIVERY_UNKNOWN', retryable: false } : { code: 'DELIVERED', retryable: false }) }
    await service.updateNotifications({ id: stored.id, provider_data: { ...providerData, starter_delivery: finished } })
    return result
  }, { timeout: 1 })
}
export function resendInput(row: NotificationRow): NotificationTypes.CreateNotificationDTO {
  return { to: row.to, from: row.from ?? undefined, channel: row.channel, template: row.template ?? undefined, data: row.data ?? undefined,
    trigger_type: row.trigger_type ?? undefined, resource_id: row.resource_id ?? undefined, resource_type: row.resource_type ?? undefined,
    receiver_id: row.receiver_id ?? undefined, idempotency_key: row.idempotency_key ?? undefined, provider_data: row.provider_data ?? undefined }
}
