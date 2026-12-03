import { createError, defineEventHandler, getMethod, getRequestURL, sendRedirect, setHeader } from 'h3'
import { useRuntimeConfig } from '#imports'
import { createCommerceClient } from '#shared/utils/commerce-client'
import { CommerceError } from '#shared/utils/commerce-error'
import { redirectRequestPath, safeRedirectLocation } from '../utils/redirect-path'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  if (!config.urlRedirectsEnabled || !['GET', 'HEAD'].includes(getMethod(event))) return
  const path = redirectRequestPath(getRequestURL(event), config.contentSource)
  if (!path) return
  const client = createCommerceClient({ baseUrl: config.medusaUrl, publishableKey: config.public.medusaPublishableKey, timeoutMs: config.public.medusaTimeoutMs })
  try {
    const { redirect } = await client.redirects.resolve(path)
    if (!redirect) return
    if (redirect.status_code !== 301 || !safeRedirectLocation(redirect.location, path)) throw createError({ statusCode: 503, statusMessage: 'Invalid redirect response' })
    setHeader(event, 'Cache-Control', 'no-store')
    return await sendRedirect(event, redirect.location, 301)
  } catch (error) {
    if (error instanceof CommerceError && error.statusCode === 400) return // Invalid path: let Nuxt return its normal 404.
    throw createError({ statusCode: 503, statusMessage: 'Redirect service unavailable' })
  }
})
