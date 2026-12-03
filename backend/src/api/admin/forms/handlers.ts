import { isFormFile } from "../../../modules/forms/utils/files"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { FORMS_MODULE, type FormsModuleService } from "../../../modules/forms"
import { parseForm, csvCell, ratingStats } from "../../../modules/forms/utils/validation"
const service = (req: AuthenticatedMedusaRequest) => req.scope.resolve<FormsModuleService>(FORMS_MODULE)
const querySchema = z.object({ q: z.string().max(200).optional(), active: z.enum(["true", "false"]).optional(), status: z.enum(["new", "in_progress", "processed", "spam"]).optional(), date_from: z.string().datetime().optional(), date_to: z.string().datetime().optional(), order: z.enum(["created_at", "-created_at"]).default("-created_at"), limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0) }).strict()
function query(req: AuthenticatedMedusaRequest) {
  const result = querySchema.safeParse(req.query)
  if (!result.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректные фильтры")
  return result.data
}
async function locked<T>(req: AuthenticatedMedusaRequest, key: string, operation: () => Promise<T>) {
  return await req.scope.resolve(Modules.LOCKING).execute(`forms:${key}`, operation, { timeout: 10 })
}
async function counters(s: FormsModuleService, id: string) {
  const [, total] = await s.listAndCountFormSubmissions({ form_id: id }, { take: 1, select: ["id"] })
  const [, unread] = await s.listAndCountFormSubmissions({ form_id: id, status: "new" }, { take: 1, select: ["id"] })
  return { total, new: unread }
}
export async function list(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const q = query(req), s = service(req)
  const filters = { ...(q.active ? { active: q.active === "true" } : {}), ...(q.q ? { $or: [{ title: { $ilike: `%${q.q}%` } }, { slug: { $ilike: `%${q.q}%` } }] } : {}) }
  const [forms, count] = await s.listAndCountStoreForms(filters, { take: q.limit, skip: q.offset, order: { created_at: "DESC", id: "ASC" } })
  res.json({ forms: await Promise.all(forms.map(async form => ({ ...form, submissions: await counters(s, form.id) }))), count, limit: q.limit, offset: q.offset })
}
export async function create(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const input = parseForm(req.body)
  const form = await locked(req, `slug:${input.slug}`, async () => {
    if ((await service(req).listStoreForms({ slug: input.slug }, { take: 1 })).length) throw new MedusaError(MedusaError.Types.CONFLICT, "Slug уже используется")
    return await service(req).createStoreForms(input as unknown as Parameters<FormsModuleService["createStoreForms"]>[0])
  })
  res.status(201).json({ form })
}
export async function get(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const s = service(req), form = await s.retrieveStoreForm(req.params.id)
  res.json({ form: { ...form, submissions: await counters(s, form.id) } })
}
export async function update(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const form = await locked(req, req.params.id, async () => {
    const old = await service(req).retrieveStoreForm(req.params.id)
    const body = req.body as Record<string, unknown>
    const { id: _id, created_at: _created, updated_at: _updated, deleted_at: _deleted, ...definition } = old
    const input = parseForm({ ...definition, ...body })
    return await locked(req, `slug:${input.slug}`, async () => {
      const duplicate = await service(req).listStoreForms({ slug: input.slug }, { take: 1 })
      if (duplicate.some(f => f.id !== old.id)) throw new MedusaError(MedusaError.Types.CONFLICT, "Slug уже используется")
      return await service(req).updateStoreForms({ id: old.id, ...input } as unknown as Parameters<FormsModuleService["updateStoreForms"]>[0])
    })
  })
  res.json({ form })
}
export async function remove(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await locked(req, req.params.id, () => service(req).deleteStoreForms(req.params.id))
  res.json({ id: req.params.id, deleted: true })
}
async function submissions(req: AuthenticatedMedusaRequest) {
  const q = query(req)
  // JSON answers are searched in bounded application pages, never exposed by Store API.
  const filters: Record<string, unknown> = { form_id: req.params.id }
  if (q.status) filters.status = q.status
  if (q.date_from || q.date_to) filters.created_at = { ...(q.date_from ? { $gte: new Date(q.date_from) } : {}), ...(q.date_to ? { $lte: new Date(q.date_to) } : {}) }
  // Search/export/statistics read bounded pages; ordinary lists use native pagination.
  const rows = []
  for (let skip = 0; ; skip += 100) {
    const page = await service(req).listFormSubmissions(filters, { take: 100, skip, order: { created_at: q.order === "created_at" ? "ASC" : "DESC", id: "ASC" } })
    rows.push(...page.filter(row => !q.q || JSON.stringify(row.values).toLocaleLowerCase().includes(q.q.toLocaleLowerCase())))
    if (page.length < 100) break
  }
  return { rows, q }
}
export async function listSubmissions(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const q = query(req)
  res.setHeader("Cache-Control", "private, no-store")
  if (!q.q) {
    const filters = { form_id: req.params.id, ...(q.status ? { status: q.status } : {}), ...((q.date_from || q.date_to) ? { created_at: { ...(q.date_from ? { $gte: new Date(q.date_from) } : {}), ...(q.date_to ? { $lte: new Date(q.date_to) } : {}) } } : {}) }
    const [rows, count] = await service(req).listAndCountFormSubmissions(filters, { take: q.limit, skip: q.offset, order: { created_at: q.order === "created_at" ? "ASC" : "DESC", id: "ASC" } })
    res.json({ submissions: rows, count, limit: q.limit, offset: q.offset })
    return
  }
  const { rows } = await submissions(req)
  res.json({ submissions: rows.slice(q.offset, q.offset + q.limit), count: rows.length, limit: q.limit, offset: q.offset })
}
export async function stats(req: AuthenticatedMedusaRequest, res: MedusaResponse) { res.json({ ratings: ratingStats((await submissions(req)).rows) }) }
export async function exportCsv(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { rows } = await submissions(req)
  // Long format preserves renamed/removed fields and each historical label.
  const lines = [["submission_id", "created_at", "status", "field", "label", "value", "manager_comment"].map(csvCell).join(",")]
  for (const row of rows) {
    const fields = row.form_snapshot.fields as unknown as Array<{ key: string; label: string }>
    for (const field of fields) lines.push([row.id, row.created_at, row.status, field.key, field.label, row.values[field.key], row.manager_comment].map(csvCell).join(","))
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", 'attachment; filename="form-submissions.csv"'); res.setHeader("Cache-Control", "private, no-store")
  res.send(`\uFEFF${lines.join("\r\n")}`)
}
export async function getSubmission(req: AuthenticatedMedusaRequest, res: MedusaResponse) { res.setHeader("Cache-Control", "private, no-store"); res.json({ submission: await service(req).retrieveFormSubmission(req.params.id) }) }
export async function updateSubmission(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const result = z.object({ status: z.enum(["new", "in_progress", "processed", "spam"]).optional(), manager_comment: z.string().max(5000).regex(/^[^<>]*$/).optional() }).strict().safeParse(req.body)
  if (!result.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректный статус или комментарий")
  res.json({ submission: await service(req).updateFormSubmissions({ id: req.params.id, ...result.data }) })
}
export async function deleteSubmission(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const row = await service(req).retrieveFormSubmission(req.params.id)
  await locked(req, row.form_id, async () => {
    const current = await service(req).retrieveFormSubmission(row.id)
    const ids = Object.values(current.values).filter(isFormFile).flatMap(value => value.file_id ? [value.file_id] : [])
    if (ids.length) await req.scope.resolve(Modules.FILE).deleteFiles(ids)
    await service(req).deleteFormSubmissions(row.id)
  })
  res.json({ id: row.id, deleted: true })
}
