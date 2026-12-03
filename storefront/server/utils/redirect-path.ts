/** Skip API/assets/reserved shop routes; CMS aliases belong to Medusa only in medusa mode. */
export function redirectRequestPath(url: URL, source: string): string | null {
  const path = url.pathname
  const first = (path.split('/')[1] ?? '').toLowerCase()
  if (!first || first.startsWith('_') || /\.(?:js|mjs|css|map|png|jpe?g|webp|gif|avif|svg|ico|woff2?|ttf|eot|pdf|mp[34]|wav|ogg)$/i.test(path) || ['robots.txt','sitemap.xml','assets','content','api','admin','app','store','auth','hooks','health','cart','checkout','account','login','register','reset-password','search','orders','favorites'].includes(first)) return null
  if (path === '/news' || path === '/product') return null
  if (path === '/catalog') {
    const entries = [...url.searchParams], entry = entries[0]
    return entries.length === 1 && entry && ['category','collection'].includes(entry[0]) ? `${path}${url.search}` : null
  }
  if (source !== 'medusa' && first !== 'product') return null
  return path
}
/** Defensive output boundary, even though the backend resolver already validates internal paths. */
export function safeRedirectLocation(location: string, from: string): boolean {
  // eslint-disable-next-line no-control-regex -- HTTP Location must reject control bytes, including CR/LF.
  return location.startsWith('/') && !location.startsWith('//') && !/[\\#\u0000-\u0020\u007f]/.test(location) && location !== from
}
