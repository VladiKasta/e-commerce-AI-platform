import type { ScheduledJobHandler } from '@medusajs/framework/jobs'
import type { ILockingModule } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import { deliverNotification, resendInput, retryEligible, type NotificationService, type NotificationRow } from '../utils/notification-delivery'
import { notificationsEnabled } from '../utils/notifications'
import { notificationErrorCode } from '../utils/notification-error'
export const config = { name: 'notification-retry', schedule: process.env.NOTIFICATION_RETRY_CRON || '*/5 * * * *' }
/** Page over the complete window, not the first 200 successes. Native service remains the only sender. */
const notificationRetry: ScheduledJobHandler = async container => {
  if (!notificationsEnabled()) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<NotificationService>(Modules.NOTIFICATION)
  let entered = false
  try {
    await container.resolve<ILockingModule>(Modules.LOCKING).execute('notification-retry-job', async () => {
      entered = true
      const window = Math.max(Number(process.env.NOTIFICATION_RETRY_WINDOW_MINUTES || 15), Number(process.env.NOTIFICATION_RETRY_TRANSACTIONAL_WINDOW_MINUTES || 1440))
      const since = new Date(Date.now() - window * 60_000).toISOString()
      let skip = 0, retried = 0, sent = 0
      for (;;) {
        const rows = await service.listNotifications({ channel: 'email', created_at: { $gte: since } }, { order: { created_at: 'ASC', id: 'ASC' }, skip, take: 200 }) as NotificationRow[]
        for (const row of rows) {
          if (!retryEligible(row)) continue
          retried++
          try { if (await deliverNotification(container, resendInput(row), 'retry') === 'sent') sent++ } catch (error) { logger.warn(`[Notification retry] ${notificationErrorCode(error)}`) }
        }
        skip += rows.length
        if (rows.length < 200) break
      }
      logger.info(`[Notification retry] attempted=${retried} delivered=${sent}`)
    }, { timeout: 1 })
  } catch (error) {
    if (!entered) logger.info('[Notification retry] skipped: previous run is active')
    else logger.error(`[Notification retry] ${notificationErrorCode(error)}`)
  }
}
export default notificationRetry
