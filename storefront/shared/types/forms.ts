/** Public Store Forms DTO. Administrative recipients and submission records are never public. */
export type FormFieldType = "text" | "textarea" | "email" | "tel" | "number" | "select" | "radio" | "checkbox" | "rating" | "date" | "file"
export interface FormField {
  key: string; type: FormFieldType; label: string; required: boolean; order: number
  accepted_extensions?: string[]
  max_file_size_mb?: number
  placeholder?: string; hint?: string; min?: number; max?: number; min_length?: number; max_length?: number
  options?: Array<{ value: string; label: string }>
}
export interface StoreForm {
  slug: string; title: string; description: string; success_message: string; fields: FormField[]
  consent: { required: boolean; text: string; version: string }
}
export interface FormFileUpload { filename: string; content_base64: string }
export interface FormSubmissionWireInput { values: Record<string, string | number | boolean | FormFileUpload>; consent?: boolean; honeypot?: string }
export interface FormSubmissionInput { values: Record<string, string | number | boolean | FormFileUpload | File>; consent?: boolean; honeypot?: string }
export interface FormSubmissionResult { success: boolean; message: string }
