import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
let guard: (req: unknown, res: unknown, next: () => void) => Promise<void>
let notFound: () => Error
beforeAll(async () => {
  const root = process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'
  guard = (await import(`${root}/api/middlewares/active-admin`)).ensureActiveAdmin
  const { MedusaError } = createRequire(`${root}/../package.json`)('@medusajs/framework/utils') as { MedusaError: { new(type: string, message: string): Error; Types: { NOT_FOUND: string } } }
  notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, 'Missing user')
})
describe('Active administrator guard', () => {
  it.each(['active', 'deleted', 'unavailable', 'invite'])('handles %s identity without changing native authentication', async scenario => {
    const retrieveUser = vi.fn(async () => {
      if (scenario === 'deleted') throw notFound()
      if (scenario === 'unavailable') throw new Error('Database unavailable')
      return { id: 'user_fixture' }
    })
    const req = { auth_context: { actor_type: 'user', actor_id: scenario === 'invite' ? '' : 'user_fixture' }, scope: { resolve: () => ({ retrieveUser }) } }
    const json = vi.fn(), status = vi.fn(() => ({ json })), next = vi.fn()
    await guard(req, { status }, next)
    if (scenario === 'deleted' || scenario === 'unavailable') {
      expect(status).toHaveBeenCalledWith(scenario === 'deleted' ? 401 : 503)
      expect(next).not.toHaveBeenCalled()
    } else expect(next).toHaveBeenCalledOnce()
    if (scenario === 'invite') expect(retrieveUser).not.toHaveBeenCalled()
  })
})
