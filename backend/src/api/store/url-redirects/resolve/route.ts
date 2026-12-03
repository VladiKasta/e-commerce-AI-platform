import type { MedusaStoreRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { resolveUrlRedirect } from "../../../../utils/url-redirects"
import type { UrlRedirectResolution } from "../../../../types/url-redirects"
const query = z.object({ path: z.string().min(1).max(1000) }).strict()
export async function GET(req: MedusaStoreRequest, res: MedusaResponse<UrlRedirectResolution>): Promise<void> {
  const result = query.safeParse(req.query)
  if (!result.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректный внутренний URL")
  res.setHeader("Cache-Control", "no-store")
  res.json(await resolveUrlRedirect(req.scope, result.data.path, req.publishable_key_context?.sales_channel_ids ?? []))
}
