import { runNotificationRetention } from '../utils/notification-retention'
import { readFileSync } from 'node:fs'
import type { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, MedusaError, Modules } from '@medusajs/framework/utils'
import { deliverNotification, resendInput, deliveryRecord, type NotificationService, type NotificationRow } from '../utils/notification-delivery'
export default async function notifications({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const request: unknown = JSON.parse(readFileSync(0, 'utf8'))
    if (!request || typeof request !== 'object' || !('action' in request)) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Invalid request')
    const input = request as Record<string, unknown>
    if (input.action === 'retention') {
      if (typeof input.dryRun !== 'boolean' || !input.dryRun && input.acknowledge !== 'notification-retention') throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Retention apply requires explicit acknowledgement')
      const report = await runNotificationRetention(container, { manual: true, dryRun: input.dryRun })
      logger.info(`NOTIFICATION_RESULT ${JSON.stringify(report)}`)
      if (report.state === 'failed') throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, 'Retention failed')
      return
    }
    const service = container.resolve<NotificationService>(Modules.NOTIFICATION)
    if (input.action === 'status') {
      const rows = await service.listNotifications({ channel: 'email' }, { take: 100, order: { created_at: 'DESC' } }) as NotificationRow[]
      logger.info(`NOTIFICATION_RESULT ${JSON.stringify({ notifications: rows.map(row => ({ id: row.id, template: row.template, status: row.status, created_at: row.created_at, delivery: deliveryRecord(row) ?? null })), limit: 100 })}`)
      return
    }
    if (input.action !== 'retry' || input.acknowledge !== 'smtp-fixed' || typeof input.id !== 'string' || !/^noti_[a-zA-Z0-9]+$/.test(input.id)) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Explicit SMTP repair confirmation required')
    const row = (await service.listNotifications({ ...{ id: input.id }, channel: 'email' }, { take: 1 }))[0] as NotificationRow | undefined
    if (!row || row.status !== 'failure' || !row.idempotency_key) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Only a keyed failure can be retried')
    const result = await deliverNotification(container, resendInput(row), 'operator')
    logger.info(`NOTIFICATION_RESULT ${JSON.stringify({ id: row.id, result })}`)
  } catch {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Notification operation failed. Retention apply requires explicit acknowledgement. Use status; only a keyed email failure with a valid token and explicit smtp-fixed acknowledgement can be retried. No payload is logged.')
  }
}
