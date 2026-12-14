/** Only same-origin relative destinations; never return to an auth form. */
export function authReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || [...value].some(char => char.charCodeAt(0) <= 32)) return '/account'
  try {
    const decoded = decodeURIComponent(value)
    if (decoded.startsWith('//') || decoded.includes('\\') || [...decoded].some(char => char.charCodeAt(0) < 32)) return '/account'
    const url = new URL(value, 'https://store.invalid')
    const decodedUrl = new URL(decoded, 'https://store.invalid')
    if (url.origin !== 'https://store.invalid' || url.pathname.startsWith('//') || decodedUrl.pathname.startsWith('//') || /^\/(login|register|reset-password)(\/|$)/.test(decodedUrl.pathname)) return '/account'
    return url.pathname + url.search + url.hash
  } catch { return '/account' }
}
