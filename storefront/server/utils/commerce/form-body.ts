import { createError, getHeader, type H3Event } from "h3"
export const FORM_BODY_LIMIT = 29 * 1024 * 1024
/** H3 1.x has no assertBodySize. Bound both fixed-length and chunked JSON before parsing. */
export async function readFormSubmissionBody(event: H3Event, limit = FORM_BODY_LIMIT): Promise<Record<string, unknown>> {
  const length = getHeader(event, "content-length")
  if (length && Number(length) > limit) throw createError({ statusCode: 413, statusMessage: "form_body_too_large" })
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of event.node.req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > limit) {
      event.node.req.resume()
      throw createError({ statusCode: 413, statusMessage: "form_body_too_large" })
    }
    chunks.push(bytes)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown> }
  catch { throw createError({ statusCode: 400, statusMessage: "invalid_json" }) }
}
