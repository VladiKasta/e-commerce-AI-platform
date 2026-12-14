/** SMTP/DB error messages can contain recipients, credentials or token URLs. */
export function notificationErrorCode(error: unknown): string {
  const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,31}$/.test(code) ? code : 'delivery_error'
}
