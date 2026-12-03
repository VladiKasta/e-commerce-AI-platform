import { beforeAll, describe, expect, it } from 'vitest'
type Module = typeof import('../../../backend/src/api/admin/backups/handlers')
let access: Module['backupAccess']
beforeAll(async () => { ({ backupAccess: access } = await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/api/admin/backups/handlers`)) })
const config = () => ({ BACKUP_ADMIN_ENABLED: 'true', BACKUP_ADMIN_USER_IDS: 'user_operator', BACKUP_RUNNER_URL: 'http://host.docker.internal:9871', BACKUP_RUNNER_TOKEN: 't'.repeat(43), ADMIN_CORS: 'http://localhost:9000' })
describe('Admin backup access boundary', () => {
  it('is disabled by default and denies absent/non-operator identities', () => {
    expect(() => access('user_operator', undefined, false, {})).toThrow('не настроено')
    for (const id of [undefined, 'user_other']) expect(() => access(id, undefined, false, config())).toThrow('назначенным операторам')
    expect(access('user_operator', undefined, false, config())).toEqual({ url: 'http://host.docker.internal:9871', token: 't'.repeat(43) })
  })
  it('requires an exact configured Origin for mutation, without wildcard or prefix matches', () => {
    for (const origin of [undefined, 'https://evil.test', 'http://localhost:9000.evil.test']) expect(() => access('user_operator', origin, true, config())).toThrow('источник')
    expect(access('user_operator', 'http://localhost:9000', true, config())).toBeDefined()
    expect(() => access('user_operator', 'https://evil.test', true, { ...config(), ADMIN_CORS: '*' })).toThrow('источник')
  })
  it('refuses arbitrary proxy URLs and weak/missing internal credentials', () => {
    for (const url of ['http://evil.test:9871', 'file:///etc/passwd', 'http://host.docker.internal:9871/path', 'http://u:p@localhost:9871', 'http://localhost:9871/?x=1']) expect(() => access('user_operator', undefined, false, { ...config(), BACKUP_RUNNER_URL: url })).toThrow('не настроен')
    expect(() => access('user_operator', undefined, false, { ...config(), BACKUP_RUNNER_TOKEN: 'weak' })).toThrow('не настроен')
  })
})
