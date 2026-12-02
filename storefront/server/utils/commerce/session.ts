import { createError, getHeader, getMethod, useSession, type H3Event } from "h3"
import { useRuntimeConfig } from "#imports"
import { createMedusaTransport } from "#shared/utils/medusa-transport"
import { serializeCommerceError, toCommerceError } from "#shared/utils/commerce-error"
export type CommerceSessionData = { token?: string; cartId?: string; lastOrder?: { id: string; cartId: string } }
export async function commerceSession(event: H3Event) {
  const config = useRuntimeConfig(event)
  if (config.sessionPassword.length < 32) throw createError({ statusCode: 503, statusMessage: "session_not_configured" })
  if (getMethod(event) !== "GET") {
    const origin = getHeader(event, "origin")
    if (!origin || origin !== new URL(config.public.siteUrl).origin) throw createError({ statusCode: 403, statusMessage: "invalid_origin" })
    const type = getHeader(event, "content-type")?.split(";")[0]
    if (type !== "application/json") throw createError({ statusCode: 415, statusMessage: "json_required" })
  }
  return await useSession<CommerceSessionData>(event, {
    name: "starter_session", password: config.sessionPassword, maxAge: 86400,
    sessionHeader: false, cookie: { httpOnly: true, sameSite: "lax", secure: new URL(config.public.siteUrl).protocol === "https:", path: "/" },
  })
}
export function commerceTransport(event: H3Event, token?: string) {
  const config = useRuntimeConfig(event)
  return createMedusaTransport({ baseUrl: config.medusaUrl, publishableKey: config.public.medusaPublishableKey,
    defaultHeaders: token ? { Authorization: `Bearer ${token}` } : undefined })
}
export function commerceHttpError(cause: unknown): never {
  const error = serializeCommerceError(toCommerceError(cause))
  const machine = (cause as { statusMessage?: string })?.statusMessage
  if (machine && /^[a-z_]+$/.test(machine)) error.code = machine
  // Upstream errors can mention the private resource ID, even when success DTOs do not.
  error.message = error.message.replace(/\b(?:cart_|pay_col_|payses_)[A-Za-z0-9_-]+\b/g, "[private]")
  throw createError({ statusCode: error.statusCode ?? 500, message: error.message, data: error })
}
