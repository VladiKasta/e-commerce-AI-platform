import { getContentSource } from "../../utils/content/resolve-content-source"
import { ContentSourceError } from "../../utils/content/content-source"
import { renderMarkdown } from "../../utils/markdown/render-markdown"
import { renderHomeContent } from "../../utils/markdown/render-home"

/** Read-only transport over the existing ContentSource; no second content cache. */
export default defineEventHandler(async event => {
  const path = (getRouterParam(event, "path") ?? "").split("/")
  const query = getQuery(event)
  const controller = new AbortController()
  event.node.res.once("close", () => { if (!event.node.res.writableEnded) controller.abort() })
  const string = (key: string) => typeof query[key] === "string" ? query[key] : undefined
  const params = { limit: string("limit") === undefined ? undefined : Number(string("limit")), offset: string("offset") === undefined ? undefined : Number(string("offset")) }
  try {
    const source = getContentSource({ signal: controller.signal })
    if (path[0] === "pages" && path.length === 2) {
      const page = await source.getPage(path[1]!)
      return { page, bodyHtml: page ? renderMarkdown(page.body) : null }
    }
    if (path[0] === "pages" && path.length === 1) return await source.listPages(params)
    if (path[0] === "news" && path.length === 2) {
      const article = await source.getNewsArticle(path[1]!)
      return { article, bodyHtml: article ? renderMarkdown(article.body) : null }
    }
    if (path[0] === "news" && path.length === 1) return await source.listNews({ ...params, category: string("category") })
    if (path.length === 1 && path[0] === "news-categories") return { categories: await source.listNewsCategories() }
    if (path.length === 1 && path[0] === "banners") return { banners: await source.getBanners({ placement: string("placement") }) }
    if (path.length === 1 && path[0] === "home") return { home: renderHomeContent(await source.getHomeContent()) }
    if (path.length === 1 && path[0] === "site-settings") return { settings: await source.getSiteSettings() }
    if (path.length === 2 && path[0] === "navigation" && (path[1] === "header" || path[1] === "footer")) return { navigation: await source.getNavigation(path[1]) }
    throw createError({ statusCode: 404 })
  } catch (cause) {
    if (cause instanceof ContentSourceError) throw createError({ statusCode: cause.kind === "invalid_request" ? 400 : 503,
      message: "Content source unavailable", data: { kind: cause.kind, code: "content_unavailable", statusCode: cause.kind === "invalid_request" ? 400 : 503, message: "Content source unavailable" } })
    throw cause
  }
})
