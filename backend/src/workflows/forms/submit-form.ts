import { randomUUID } from "node:crypto"
import { isFormFile } from "../../modules/forms/utils/files"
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
    const fileModule = container.resolve(Modules.FILE)
    const uploaded: string[] = []
    try {
      for (const [key, value] of Object.entries(values)) {
        if (!isFormFile(value)) continue
        const file = await fileModule.createFiles({ filename: `form-${randomUUID()}.${value.filename.split(".").pop()!.toLowerCase()}`, mimeType: value.mime_type, content: value.content_base64!, access: "private" })
        uploaded.push(file.id)
        const { content_base64: _content, ...metadata } = value
        values[key] = { ...metadata, file_id: file.id, download_url: `/admin/downloads/${encodeURIComponent(file.id)}` }
      }
      await service.createFormSubmissions({ form_id: form.id, form_snapshot: publicForm(form) as unknown as Record<string, unknown>, values,
        consent_snapshot: input.body.consent === true ? snapshot.consent : null, idempotency_key: input.key, payload_hash: hash })
    } catch (cause) {
      // Do not remove files if persistence succeeded before an event-delivery error.
      const persisted = (await service.listFormSubmissions({ form_id: form.id, idempotency_key: input.key }, { take: 1 }))[0]
      if (!persisted && uploaded.length) await fileModule.deleteFiles(uploaded)
      throw cause
    }
    return { success: true, message: form.success_message }
  }, { timeout: 10 })
  return new StepResponse(result)
})
export const submitFormWorkflow = createWorkflow("submit-form", (input: { form_id: string; key: string; body: SubmissionInput }) => new WorkflowResponse(saveSubmission(input)))
