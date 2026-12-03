import { CommerceError } from "./commerce-error"
import type { FormSubmissionInput, FormSubmissionWireInput, StoreForm } from "../types/forms"
export const MAX_FORM_BYTES = 20 * 1024 * 1024
export async function encodeFormFiles(input: FormSubmissionInput, form?: StoreForm | null): Promise<FormSubmissionWireInput> {
  const values: FormSubmissionWireInput["values"] = {}
  let count = 0, total = 0
  for (const [key, value] of Object.entries(input.values)) {
    if (typeof File === "undefined" || !(value instanceof File)) { values[key] = value as FormSubmissionWireInput["values"][string]; continue }
    count++; total += value.size
    const field = form?.fields.find(field => field.key === key)
    const limit = (field?.max_file_size_mb ?? 5) * 1024 * 1024
    if (!value.size || value.size > limit || total > MAX_FORM_BYTES || count > 5) throw new CommerceError("Файл пуст или превышен лимит вложений", { statusCode: 400, code: "invalid_file_size" })
    const bytes = new Uint8Array(await value.arrayBuffer())
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
    values[key] = { filename: value.name, content_base64: btoa(binary) }
  }
  return { ...input, values }
}
