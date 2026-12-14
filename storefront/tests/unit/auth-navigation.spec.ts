import { describe, expect, it } from 'vitest'
import { authReturnPath } from '../../app/utils/auth-navigation'
describe('auth return path', () => {
  it('preserves local query and hash', () => {
    expect(authReturnPath('/checkout')).toBe('/checkout')
    expect(authReturnPath('/product/phone?variant=red#reviews')).toBe('/product/phone?variant=red#reviews')
  })
  it('rejects external targets, malformed and ambiguous values and auth loops', () => {
    for (const value of [undefined, [], ['checkout'], 'https://evil.test', '//evil.test', '/a/..//evil.test', '/%6cogin', '/\\evil.test', '/%2fevil.test', '/%5cevil.test', '/%00', '/%', '/login', '/register?return=/login', '/reset-password?token=secret']) expect(authReturnPath(value)).toBe('/account')
  })
})
