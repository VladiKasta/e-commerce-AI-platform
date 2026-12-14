/** Native Morgan tokens are configured through its public API; routing/request URLs are untouched. */
export function safeLogUrl(value: string | undefined): string {
  if (!value) return '-'
  try { const url = new URL(value); return `${url.origin}${url.pathname}` } catch { return value.split(/[?#]/)[0] || '/' }
}
export function configureHttpLogRedaction(morgan: { token: (name: string, render: (request: { originalUrl?: string; url?: string; headers: Record<string, string | string[] | undefined> }) => string) => unknown }) {
  morgan.token('url', request => safeLogUrl(request.originalUrl ?? request.url))
  morgan.token('referrer', request => {
    const value = request.headers.referer ?? request.headers.referrer
    return safeLogUrl(typeof value === 'string' ? value : undefined)
  })
}
