import { beforeAll, describe, expect, it } from 'vitest'
let code: (error: unknown) => string
beforeAll(async () => { code = (await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/utils/notification-error`)).notificationErrorCode })
describe('Notification error privacy', () => {
  it('preserves machine codes without SMTP response or recipient', () => {
    expect(code(Object.assign(new Error('recipient@example.test token=secret'), { code: 'EENVELOPE' }))).toBe('EENVELOPE')
  })
  it.each([new Error('recipient@example.test'), { code: 'recipient@example.test' }, { code: 'token=secret' }, null, 'secret'])('redacts arbitrary errors', error => {
    expect(code(error)).toBe('delivery_error')
  })
})
