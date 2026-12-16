import { isContentSlug, isPageSlug } from '~/utils/cms'
import { createCommerceClient } from '#shared/utils/commerce-client'
import { getContentSource } from '../utils/content/resolve-content-source'
import { collectPages, sitemapDocument } from '../utils/sitemap'

export default defineEventHandler(async event => {
  const config = useRuntimeConfig(event)
  const client = createCommerceClient({
    baseUrl: config.medusaUrl,
    publishableKey: config.public.medusaPublishableKey,
    timeoutMs: config.public.medusaTimeoutMs,
  })
  const { add, xml } = sitemapDocument(config.public.siteUrl)
  const params = (offset: number) => ({ fields: 'id,handle,metadata', order: 'id', limit: 500, offset })
  function entity(prefix: string) {
    const ids = new Set<string>()
    return (item: { id: string; handle?: string | null; metadata?: Record<string, unknown> | null }) => {
      if (ids.has(item.id)) throw new Error('Unstable sitemap pagination')
      ids.add(item.id)
      if (!item.handle || /[/\\]/.test(item.handle) || [...item.handle].some(char => char.charCodeAt(0) < 32) || /^\.{1,2}$/.test(item.handle)) return
      const seo = item.metadata?.seo
      const meta = seo && typeof seo === 'object' ? seo : {}
      add(prefix + encodeURIComponent(item.handle), {
        robotsIndex: !('robotsIndex' in meta && meta.robotsIndex === false),
        canonicalUrl: 'canonicalUrl' in meta && typeof meta.canonicalUrl === 'string' ? meta.canonicalUrl : undefined,
      })
    }
  }
  try {
    const source = getContentSource({})
    add('/')
    add('/catalog')
    add('/news')
    await collectPages(offset => source.listPages({ limit: 100, offset }), page => {
      if (isPageSlug(page.slug))
        add('/' + page.slug, page.seo)
    })
    await collectPages(offset => source.listNews({ limit: 100, offset }), article => {
      if (isContentSlug(article.slug)) add('/news/' + article.slug, article.seo)
    })
    await collectPages(async offset => {
      const { product_categories, count } = await client.categories.list(params(offset))
      return { items: product_categories, total: count }
    }, entity('/catalog?category='))
    await collectPages(async offset => {
      const { collections, count } = await client.collections.list(params(offset))
      return { items: collections, total: count }
    }, entity('/catalog?collection='))
    await collectPages(async offset => {
      const { products, count } = await client.products.list(params(offset))
      return { items: products, total: count }
    }, entity('/product/'))
    const body = xml()
    setHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
    setHeader(event, 'Cache-Control', 'public, max-age=300')
    return body
  } catch {
    setHeader(event, 'Cache-Control', 'no-store')
    throw createError({ statusCode: 503, statusMessage: 'Sitemap unavailable' })
  }
})
