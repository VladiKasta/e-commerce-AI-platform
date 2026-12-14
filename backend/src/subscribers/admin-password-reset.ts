import type { SubscriberArgs, SubscriberConfig } from '@medusajs/framework/subscribers'
import { AuthWorkflowEvents, ContainerRegistrationKeys } from '@medusajs/framework/utils'
import { createNotification, idempotencyKey, notificationsEnabled } from '../utils/notifications'
/** Native reset tokens/consumption remain in Auth Module; this subscriber only delivers the email. */
export default async function adminPasswordReset({ event, container }: SubscriberArgs<{ entity_id: string; actor_type: string; token: string }>) {
  const { actor_type, entity_id, token } = event.data
  if (!notificationsEnabled() || actor_type !== 'user' || !entity_id || !token) return
  await createNotification(container.resolve(ContainerRegistrationKeys.LOGGER), container, {
    to: entity_id, channel: 'email', template: 'admin-password-reset', data: { email: entity_id, token },
    trigger_type: AuthWorkflowEvents.PASSWORD_RESET, resource_type: 'user', idempotency_key: idempotencyKey('password-reset', token),
  })
}
export const config: SubscriberConfig = { event: AuthWorkflowEvents.PASSWORD_RESET, context: { subscriberId: 'admin-password-reset-notification' } }
