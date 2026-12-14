import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
let initialize: (args: { container: { resolve: (key: string) => unknown } }) => Promise<void>
beforeAll(async () => { initialize = (await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/scripts/search-init`)).default })
afterEach(() => vi.unstubAllGlobals())
describe('Fresh search initialization', () => {
  it.each(['pending', 'ready'])('initializes only an index without a ready version (%s)', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'available' }), { status: 200 })))
    const search = { createIndexMigrationPlan: vi.fn(async () => []), listIndexes: vi.fn(async () => [{ name: 'products', status }]), reindex: vi.fn(async () => ({ job_id: 'fixture', indexes: ['products'] })), search: vi.fn(async () => ({ metadata: { count: 0 } })) }
    const logger = { info: vi.fn(), error: vi.fn() }
    await initialize({ container: { resolve: key => key === 'logger' ? logger : search } })
    if (status === 'pending') expect(search.reindex).toHaveBeenCalledWith({ index: 'products', strategy: 'swap' })
    else expect(search.reindex).not.toHaveBeenCalled()
    expect(search.search).toHaveBeenCalledOnce()
  })
})
