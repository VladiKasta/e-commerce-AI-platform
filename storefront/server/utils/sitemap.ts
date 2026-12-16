import type { ContentSeo } from '#shared/types/content'

export async function collectPages<T>(
  load: (offset: number) => Promise<{ items: T[]; total: number }>,
  visit: (item: T) => void,
) {
  let offset = 0
  let total: number | undefined
  do {
    const page = await load(offset)
    total ??= page.total
    if (!Number.isSafeInteger(total) || total !== page.total || offset + page.items.length > total ||
      (!page.items.length && offset < total)) throw new Error('Incomplete sitemap source')
    page.items.forEach(visit)
    offset += page.items.length
  } while (offset < total)
}

export function sitemapDocument(siteUrl: string) {
  const urls = new Set<string>()
  function add(path: string, seo?: ContentSeo) {
    if (seo?.robotsIndex === false) return
    const url = new URL(path, siteUrl)
    if (url.origin !== new URL(siteUrl).origin) throw new Error('Invalid sitemap origin')
    if (seo?.canonicalUrl && new URL(seo.canonicalUrl, siteUrl).href !== url.href) return
    urls.add(url.href)
  }
  function xml() {
    if (urls.size > 50000) throw new Error('Sitemap index required')
    const rows = [...urls].map(url => '<url><loc>' + url.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</loc></url>')
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + rows.join('\n') + '\n</urlset>'
  }
  return { add, xml }
}
