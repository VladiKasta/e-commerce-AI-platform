import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { FORMS_MODULE, type FormsModuleService } from "../../modules/forms"
import { publicForm, validateValues, payloadHash, type SubmissionInput, type FormField, type FormDefinition } from "../../modules/forms/utils/validation"

const saveSubmission = createStep("save-submission", async (input: { form_id: string; key: string; body: SubmissionInput }, { container }) => {
  const service = container.resolve<FormsModuleService>(FORMS_MODULE)
  const result = await container.resolve(Modules.LOCKING).execute(`forms:${input.form_id}`, async () => {
    const form = await service.retrieveStoreForm(input.form_id)
    const previous = (await service.listFormSubmissions({ form_id: form.id, idempotency_key: input.key }, { take: 1 }))[0]
    const snapshot = previous ? previous.form_snapshot as unknown as { fields: FormField[]; consent: FormDefinition["consent"] } : publicForm(form)
    const values = validateValues(snapshot.fields, input.body, snapshot.consent)
    const hash = payloadHash(values, input.body.consent)
    if (previous) {
      if (previous.payload_hash !== hash) throw new MedusaError(MedusaError.Types.CONFLICT, "Ключ отправки уже использован для другого ответа")
      return { success: true, message: String(previous.form_snapshot.success_message) }
    }
    if (!form.active) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Форма не найдена")
    // Native MedusaService persists first and emits forms.form-submission.created.
    // Notification delivery is an independent subscriber, never a transaction dependency.
    await service.createFormSubmissions({ form_id: form.id, form_snapshot: publicForm(form) as unknown as Record<string, unknown>, values,
      consent_snapshot: input.body.consent === true ? snapshot.consent : null, idempotency_key: input.key, payload_hash: hash })
    return { success: true, message: form.success_message }
  }, { timeout: 10 })
  return new StepResponse(result)
})
export const submitFormWorkflow = createWorkflow("submit-form", (input: { form_id: string; key: string; body: SubmissionInput }) => new WorkflowResponse(saveSubmission(input)))
