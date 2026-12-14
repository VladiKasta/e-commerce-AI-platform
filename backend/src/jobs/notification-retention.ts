import type { ScheduledJobHandler } from '@medusajs/framework/jobs'
import { runNotificationRetention } from '../utils/notification-retention'
export const config = { name: 'notification-retention', schedule: process.env.NOTIFICATION_RETENTION_CRON || '0 3 * * *' }
const notificationRetention: ScheduledJobHandler = async container => { await runNotificationRetention(container) }
export default notificationRetention
