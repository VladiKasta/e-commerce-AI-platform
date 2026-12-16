export default defineEventHandler(event => {
  const sitemap = new URL('/sitemap.xml', useRuntimeConfig(event).public.siteUrl)
  setHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  return `User-agent: *\nDisallow: /api/\nSitemap: ${sitemap.href}\n`
})
