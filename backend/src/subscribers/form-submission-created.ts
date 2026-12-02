import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { FORMS_MODULE, type FormsModuleService } from "../modules/forms"
import { createNotification, idempotencyKey, notificationsEnabled } from "../utils/notifications"
export default async function formSubmissionCreated({ event, container }: SubscriberArgs<{ id: string }>) {
  if (!notificationsEnabled()) return
  const service = container.resolve<FormsModuleService>(FORMS_MODULE)
  const submission = (await service.listFormSubmissions({ id: event.data.id }, { take: 1 }))[0]
  if (!submission) return // Intentionally removed PII is not reconstructed from an event.
  const form = (await service.listStoreForms({ id: submission.form_id }, { take: 1 }))[0]
  if (!form) return
  const recipients = form.notification_recipients as unknown as string[]
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const base = { channel: "email", trigger_type: event.name, resource_type: "form_submission", resource_id: submission.id }
  if (recipients.length) await createNotification(logger, container, recipients.map(to => ({ ...base, to, template: "form-submission-manager", data: { title: submission.form_snapshot.title, submission_id: submission.id }, idempotency_key: idempotencyKey("form-manager", `${submission.id}:${to}`) })))
  const email = form.confirmation_email_field ? submission.values[form.confirmation_email_field] : undefined
  if (typeof email === "string") await createNotification(logger, container, { ...base, to: email, template: "form-submission-confirmation", data: { title: submission.form_snapshot.title, message: submission.form_snapshot.success_message }, idempotency_key: idempotencyKey("form-confirmation", submission.id) })
}
export const config: SubscriberConfig = { event: "forms.form-submission.created", context: { subscriberId: "form-submission-notification" } }
