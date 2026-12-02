import { adminFetch } from "./admin-fetch"
import type { FormDefinition, FormValues } from "../../modules/forms/utils/validation"
export type { FormDefinition, FormValues }
export type FormRow = FormDefinition & { id: string; created_at: string; submissions?: { total: number; new: number } }
export type SubmissionRow = { id: string; form_id: string; form_snapshot: { title: string; fields: FormDefinition["fields"]; consent: FormDefinition["consent"] }; values: FormValues; consent_snapshot: unknown; status: "new" | "in_progress" | "processed" | "spam"; manager_comment: string; created_at: string }
export const emptyForm = (): FormDefinition => ({ slug: "", title: "", description: "", active: false, success_message: "Спасибо! Ответ сохранен.", fields: [{ key: "email", label: "Email", type: "email", required: true, order: 0 }], consent: { required: false, text: "", version: "1" }, notification_recipients: [], confirmation_email_field: null })
export const formsApi = {
  list: (query: string) => adminFetch<{ forms: FormRow[]; count: number }>(`/admin/forms?${query}`),
  get: (id: string) => adminFetch<{ form: FormRow }>(`/admin/forms/${encodeURIComponent(id)}`),
  create: (body: FormDefinition) => adminFetch<{ form: FormRow }>("/admin/forms", { method: "POST", body }),
  update: (id: string, body: FormDefinition) => adminFetch<{ form: FormRow }>(`/admin/forms/${encodeURIComponent(id)}`, { method: "POST", body }),
  remove: (id: string) => adminFetch(`/admin/forms/${encodeURIComponent(id)}`, { method: "DELETE" }),
  submissions: (id: string, query: string) => adminFetch<{ submissions: SubmissionRow[]; count: number }>(`/admin/forms/${encodeURIComponent(id)}/submissions?${query}`),
  submission: (id: string) => adminFetch<{ submission: SubmissionRow }>(`/admin/form-submissions/${encodeURIComponent(id)}`),
  updateSubmission: (id: string, body: { status: SubmissionRow["status"]; manager_comment: string }) => adminFetch<{ submission: SubmissionRow }>(`/admin/form-submissions/${encodeURIComponent(id)}`, { method: "POST", body }),
  deleteSubmission: (id: string) => adminFetch(`/admin/form-submissions/${encodeURIComponent(id)}`, { method: "DELETE" }),
  stats: (id: string) => adminFetch<{ ratings: Record<string, { count: number; average: number; distribution: Record<string, number> }> }>(`/admin/forms/${encodeURIComponent(id)}/stats`),
}
