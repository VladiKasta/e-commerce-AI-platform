import { createCommerceClient } from "#shared/utils/commerce-client"
import { renderMarkdown } from "../../../utils/markdown/render-markdown"
import { commerceHttpError } from "../../../utils/commerce/session"
export default defineEventHandler(async event => {
  const entity = getRouterParam(event, "entity")
  const handle = getRouterParam(event, "handle") ?? ""
  if (entity !== "product" && entity !== "category" && entity !== "collection") throw createError({ statusCode: 404 })
  const config = useRuntimeConfig()
  const controller = new AbortController()
  event.node.res.once("close", () => { if (!event.node.res.writableEnded) controller.abort() })
  const client = createCommerceClient({ baseUrl: config.medusaUrl, publishableKey: config.public.medusaPublishableKey })
  try {
    const result = await client.seo.get(entity, handle, { signal: controller.signal })
    return { ...result, notFound: false, seoTextHtml: result.seo?.seoText ? renderMarkdown(result.seo.seoText) : "" }
  } catch (cause) {
    if ((cause as { statusCode?: number }).statusCode === 404) return { seo: null, notFound: true, seoTextHtml: "" }
    commerceHttpError(cause)
  }
})
