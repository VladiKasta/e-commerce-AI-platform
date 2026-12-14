import { beforeAll, describe, expect, it, vi } from 'vitest'
let execute: (args: { container: { resolve: (key: string) => unknown } }, input: unknown) => Promise<unknown>
let parse: (value: unknown) => { action: string; email?: string }
beforeAll(async () => { const module = await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/scripts/manage-admin`); parse = module.parseAdminCommand; execute = module.executeAdminCommand })
describe('Stdin Admin operator validation', () => {
  it('accepts native lifecycle requests and normalizes email', () => {
    expect(parse({ action: 'list' })).toEqual({ action: 'list' })
    expect(parse({ action: 'create', email: 'Owner@Example.test', password: 'long-secret-password' }).email).toBe('owner@example.test')
  })
  it.each([null, { action: 'sql' }, { action: 'password', email: 'owner@example.test', password: 'short' }, { action: 'remove', email: 'last@example.test', confirmEmail: 'other@example.test' }, { action: 'create', email: 'bad', password: 'long-secret-password' }, { action: 'list', token: 'secret' }])('rejects malformed commands before resolving modules', value => expect(() => parse(value)).toThrow())
})

function context(userId = 'operator') {
  const user = { id: 'operator', email: 'owner@example.test' }
  const auth = { listProviderIdentities: vi.fn(async () => [{ auth_identity_id: 'identity' }]), retrieveAuthIdentity: vi.fn(async () => ({ id: 'identity', app_metadata: { user_id: userId } })), updateProvider: vi.fn(async () => ({ success: true })), authenticate: vi.fn(async () => ({ success: true, authIdentity: { app_metadata: { user_id: 'operator' } } })) }
  const services: Record<string, unknown> = { user: { listAndCountUsers: async () => [[user], 1], listUsers: async () => [user] }, auth, locking: { execute: async (_key: string, fn: () => Promise<unknown>) => fn() } }
  return { auth, container: { resolve: (key: string) => services[key] } }
}
describe('Operator ownership and last-user invariants', () => {
  it('refuses an unrelated login identity before updating its password', async () => {
    const ctx = context('another-user')
    await expect(execute(ctx, parse({ action: 'password', email: 'owner@example.test', password: 'long-secret-password' }))).rejects.toThrow('identity mismatch')
    expect(ctx.auth.updateProvider).not.toHaveBeenCalled()
  })
  it('uses native password update only after checking the exact user binding', async () => {
    const ctx = context()
    await execute(ctx, parse({ action: 'password', email: 'owner@example.test', password: 'long-secret-password' }))
    expect(ctx.auth.updateProvider).toHaveBeenCalledWith('emailpass', { entity_id: 'owner@example.test', password: 'long-secret-password' })
  })
  it('refuses removal of the last administrator', async () => {
    const ctx = context()
    await expect(execute(ctx, parse({ action: 'remove', email: 'owner@example.test', confirmEmail: 'owner@example.test' }))).rejects.toThrow('last administrator')
  })
})
