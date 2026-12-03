import { parseFormFile, isFormFile, MAX_FORM_FILE_BYTES, MAX_FORM_FILES, formFileExtensions, type FormFileValue } from "./files"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"
import { createHash } from "node:crypto"

const plain = (max: number) => z.string().trim().max(max).regex(/^[^<>]*$/, "HTML не поддерживается")
export const fieldTypes = ["text", "textarea", "email", "tel", "number", "select", "radio", "checkbox", "rating", "date", "file"] as const
const fieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/).refine(v => !["constructor", "prototype", "__proto__"].includes(v)),
  type: z.enum(fieldTypes), label: plain(150).min(1), required: z.boolean().default(false), order: z.number().int().min(0).max(1000).default(0),
  placeholder: plain(255).optional(), hint: plain(500).optional(),
  max_file_size_mb: z.number().int().min(1).max(20).optional(),
  min: z.number().finite().optional(), max: z.number().finite().optional(),
  min_length: z.number().int().min(0).max(5000).optional(), max_length: z.number().int().min(1).max(5000).optional(),
  options: z.array(z.object({ value: plain(100).min(1), label: plain(150).min(1) }).strict()).max(100).optional(),
}).strict().superRefine((f, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: "custom", message })
  if (f.max_file_size_mb !== undefined && f.type !== "file") invalid("Размер файла только для file")
  if ((f.min ?? -Infinity) > (f.max ?? Infinity) || (f.min_length ?? 0) > (f.max_length ?? 5000)) invalid("Неверные границы")
  if (["select", "radio"].includes(f.type) && !f.options?.length) invalid("Нужны варианты выбора")
  if (f.options && (new Set(f.options.map(o => o.value)).size !== f.options.length || !["select", "radio"].includes(f.type))) invalid("Некорректные варианты выбора")
  if ((f.min !== undefined || f.max !== undefined) && !["number", "rating"].includes(f.type)) invalid("Числовые границы только для number/rating")
  if (f.type === "rating" && ((f.min ?? 1) < 1 || (f.max ?? 5) > 5 || !Number.isInteger(f.min ?? 1) || !Number.isInteger(f.max ?? 5))) invalid("Оценка 1–5")
})
export const formSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100), title: plain(200).min(1),
  description: plain(2000).default(""), active: z.boolean().default(false), success_message: plain(500).min(1).default("Спасибо! Ответ сохранен."),
  fields: z.array(fieldSchema).min(1).max(50),
  consent: z.object({ required: z.boolean().default(false), text: plain(2000).default(""), version: plain(100).default("1") }).strict().default({ required: false, text: "", version: "1" }),
  notification_recipients: z.array(z.string().email().max(254)).max(5).default([]), confirmation_email_field: z.string().max(50).nullable().default(null),
}).strict().superRefine((f, ctx) => {
  if (new Set(f.fields.map(field => field.key)).size !== f.fields.length) ctx.addIssue({ code: "custom", path: ["fields"], message: "Коды полей должны быть уникальны" })
  if (f.consent.required && !f.consent.text) ctx.addIssue({ code: "custom", path: ["consent"], message: "Нужен текст согласия" })
  if (f.confirmation_email_field && !f.fields.some(field => field.key === f.confirmation_email_field && field.type === "email")) ctx.addIssue({ code: "custom", message: "Подтверждение требует email-поле" })
})
export type FormDefinition = z.infer<typeof formSchema>
export type FormField = FormDefinition["fields"][number]
export type FormValues = Record<string, string | number | boolean | FormFileValue>
export const submissionSchema = z.object({ values: z.record(z.string(), z.union([z.string().max(5000), z.number().finite(), z.boolean(), z.object({ filename: z.string().min(1).max(150), content_base64: z.string().max(Math.ceil(MAX_FORM_FILE_BYTES / 3) * 4) }).strict()])), consent: z.boolean().optional(), honeypot: z.string().max(200).optional() }).strict()
export type SubmissionInput = z.infer<typeof submissionSchema>
export function parseForm(input: unknown): FormDefinition {
  const result = formSchema.safeParse(input)
  if (!result.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Некорректная форма: ${result.error.issues[0]?.path.join(".") ?? "структура"}`)
  return result.data
}
export function publicForm(row: Record<string, unknown>) {
  const f = parseForm({ slug: row.slug, title: row.title, description: row.description, active: row.active, success_message: row.success_message, fields: row.fields, consent: row.consent, notification_recipients: row.notification_recipients, confirmation_email_field: row.confirmation_email_field })
  return { slug: f.slug, title: f.title, description: f.description, success_message: f.success_message, fields: [...f.fields].sort((a, b) => a.order - b.order).map(field => field.type === "file" ? { ...field, max_file_size_mb: field.max_file_size_mb ?? 5, accepted_extensions: formFileExtensions } : field), consent: f.consent }
}
export function validateValues(fields: FormField[], input: SubmissionInput, consent: FormDefinition["consent"]): FormValues {
  if (Object.keys(input.values).some(key => !fields.some(f => f.key === key))) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Неизвестное поле")
  if (consent.required && input.consent !== true) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Требуется согласие")
  const values: FormValues = {}
  for (const f of fields) {
    const value = input.values[f.key]
    const empty = value === undefined || value === "" || (f.required && f.type === "checkbox" && value === false)
    if (empty) { if (f.required) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Обязательное поле: ${f.key}`); continue }
    if (f.type === "file") {
      if (!value || typeof value !== "object") throw new MedusaError(MedusaError.Types.INVALID_DATA, `Нужен файл: ${f.key}`)
      values[f.key] = parseFormFile(value, f.max_file_size_mb ?? 5)
      continue
    }
    let schema: z.ZodType = plain(f.max_length ?? (f.type === "textarea" ? 5000 : 500)).min(Math.max(f.min_length ?? 0, f.required ? 1 : 0))
    if (f.type === "email") schema = z.string().trim().email().max(254)
    if (f.type === "tel") schema = z.string().trim().regex(/^[+0-9() .-]{5,40}$/)
    if (f.type === "number") schema = z.number().finite().min(f.min ?? -Number.MAX_VALUE).max(f.max ?? Number.MAX_VALUE)
    if (f.type === "rating") schema = z.number().int().min(f.min ?? 1).max(f.max ?? 5)
    if (f.type === "checkbox") schema = z.boolean()
    if (["select", "radio"].includes(f.type)) schema = z.string().refine(v => f.options?.some(o => o.value === v) === true)
    if (f.type === "date") schema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(`${v}T00:00:00Z`); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v })
    const parsed = schema.safeParse(value)
    if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Некорректное поле: ${f.key}`)
    if (typeof parsed.data === "string" && (parsed.data.length < (f.min_length ?? 0) || parsed.data.length > (f.max_length ?? 5000))) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Неверная длина поля: ${f.key}`)
    values[f.key] = parsed.data as string | number | boolean
  }
  const files = Object.values(values).filter(isFormFile)
  if (files.length > MAX_FORM_FILES || files.reduce((total, file) => total + file.size, 0) > MAX_FORM_FILE_BYTES) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Не более 5 файлов и 20 MiB на ответ")
  return values
}
export function payloadHash(values: FormValues, consent: boolean | undefined): string {
  return createHash("sha256").update(JSON.stringify({ values: Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, isFormFile(value) ? { filename: value.filename, size: value.size, mime_type: value.mime_type, sha256: value.sha256 } : value])), consent: consent === true })).digest("hex")
}
export function csvCell(value: unknown): string {
  const text = isFormFile(value) ? `${value.filename} (${value.size} bytes)` : String(value ?? "")
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}
export function ratingStats(rows: Array<{ form_snapshot: unknown; values: unknown }>) {
  const result: Record<string, { count: number; average: number; distribution: Record<string, number> }> = {}
  for (const row of rows) {
    const fields = (row.form_snapshot as { fields?: FormField[] })?.fields ?? []
    const values = row.values as FormValues
    for (const field of fields.filter(f => f.type === "rating")) {
      const value = values[field.key]
      if (typeof value !== "number") continue
      const stat = result[field.key] ??= { count: 0, average: 0, distribution: {} }
      stat.average = (stat.average * stat.count + value) / (stat.count + 1); stat.count++
      stat.distribution[String(value)] = (stat.distribution[String(value)] ?? 0) + 1
    }
  }
  return result
}
