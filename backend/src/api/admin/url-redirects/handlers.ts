import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"
import { URL_REDIRECTS_MODULE, type UrlRedirectsModuleService } from "../../../modules/url-redirects"
import { entityTypes } from "../../../modules/url-redirects/utils/paths"
import { saveUrlRedirect, withUrlLock, urlRedirectsEnabled } from "../../../utils/url-redirects"
const service = (req: AuthenticatedMedusaRequest) => {
  if (!urlRedirectsEnabled()) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "URL Redirects не активирован")
  return req.scope.resolve<UrlRedirectsModuleService>(URL_REDIRECTS_MODULE)
}
const input = z.object({ from_path: z.string().min(1).max(1000), target_type: z.enum(entityTypes), target_id: z.string().min(1).max(128), active: z.boolean().optional(), comment: z.string().max(1000).optional() }).strict()
const filters = z.object({ q: z.string().max(200).optional(), target_type: z.enum(entityTypes).optional(), active: z.enum(["true", "false"]).optional(), origin: z.enum(["manual", "automatic"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0) }).strict()
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректные параметры редиректа")
  return result.data
}
export async function list(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { q, limit, offset, active, ...rest } = parse(filters, req.query)
  const [redirects, count] = await service(req).listAndCountUrlRedirects({ ...rest, ...(active ? { active: active === "true" } : {}), ...(q ? { $or: [{ from_path: { $ilike: `%${q}%` } }, { comment: { $ilike: `%${q}%` } }] } : {}) }, { take: limit, skip: offset, order: { created_at: "DESC", id: "ASC" } })
  res.setHeader("Cache-Control", "private, no-store")
  res.json({ redirects, count, limit, offset })
}
export async function create(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const redirect = await saveUrlRedirect(req.scope, parse(input, req.body))
  res.status(201).json({ redirect })
}
export async function get(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ redirect: await service(req).retrieveUrlRedirect(req.params.id) })
}
export async function update(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const patch = parse(input.partial(), req.body)
  res.json({ redirect: await saveUrlRedirect(req.scope, patch, req.params.id) })
}
export async function remove(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await withUrlLock(req.scope, async () => { await service(req).retrieveUrlRedirect(req.params.id); await service(req).deleteUrlRedirects(req.params.id) })
  res.json({ id: req.params.id, deleted: true })
}
