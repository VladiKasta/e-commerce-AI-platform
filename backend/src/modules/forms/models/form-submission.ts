import { model } from "@medusajs/framework/utils"
export const FormSubmission = model.define("form_submission", {
  id: model.id({ prefix: "fsub" }).primaryKey(),
  form_id: model.text(), form_snapshot: model.json(), values: model.json(), consent_snapshot: model.json().nullable(),
  idempotency_key: model.text(), payload_hash: model.text(),
  status: model.enum(["new", "in_progress", "processed", "spam"]).default("new"),
  manager_comment: model.text().default(""),
}).indexes([
  { on: ["form_id", "idempotency_key"], unique: true, name: "form_submission_idempotency_unique" },
  { on: ["form_id", "status", "created_at"], name: "form_submission_processing_idx" },
])
