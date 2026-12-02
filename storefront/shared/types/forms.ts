/** Public Store Forms DTO. Administrative recipients and submission records are never public. */
export type FormFieldType = "text" | "textarea" | "email" | "tel" | "number" | "select" | "radio" | "checkbox" | "rating" | "date"
export interface FormField {
  key: string; type: FormFieldType; label: string; required: boolean; order: number
  placeholder?: string; hint?: string; min?: number; max?: number; min_length?: number; max_length?: number
  options?: Array<{ value: string; label: string }>
}
export interface StoreForm {
  slug: string; title: string; description: string; success_message: string; fields: FormField[]
  consent: { required: boolean; text: string; version: string }
}
export interface FormSubmissionInput { values: Record<string, string | number | boolean>; consent?: boolean; honeypot?: string }
export interface FormSubmissionResult { success: boolean; message: string }
