import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
type Row = { id: string; status: string; channel: string; template: string; created_at: Date; idempotency_key?: string; data?: Record<string, unknown>; provider_data?: Record<string, unknown> }
type Config = { enabled: boolean; dryRun: boolean; successDays: number; failureDays: number; feedDays: number; batchSize: number }
type Report = { state: string; scanned: number; deleteCandidates: number; redactCandidates: number; deleted: number; redacted: number; batches: number }
let config: (env?: Record<string, string>) => Config
let action: (row: Row, config: Config, now: number) => string
let run: (container: unknown, options?: { manual?: boolean; dryRun?: boolean; now?: number }) => Promise<Report>
let deliver: (container: unknown, input: unknown, source: string) => Promise<string>
const now = Date.parse('2026-12-09T12:00:00Z'), day = 86_400_000
const row = (age: number, patch: Partial<Row> = {}): Row => ({ id: 'noti_fixture', status: 'success', channel: 'email', template: 'order-placed', created_at: new Date(now - age * day), ...patch })
const token = (expires: number) => `header.${Buffer.from(JSON.stringify({ exp: expires / 1000 })).toString('base64url')}.signature`
beforeAll(async () => {
  const root = process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'
  const module = await import(`${root}/utils/notification-retention`)
  config = module.retentionConfig; action = module.retentionAction; run = module.runNotificationRetention
  deliver = (await import(`${root}/utils/notification-delivery`)).deliverNotification
})
afterEach(() => vi.unstubAllEnvs())
function context(rows: Row[]) {
  const service = {
    listNotifications: vi.fn(async (filter: { id?: string[] | { $gt: string } }, options: { take: number }) => rows.filter(row => !filter.id || (Array.isArray(filter.id) ? filter.id.includes(row.id) : row.id > filter.id.$gt)).sort((a, b) => a.id.localeCompare(b.id)).slice(0, options.take)),
    deleteNotifications: vi.fn(async (ids: string[]) => { for (let index = rows.length - 1; index >= 0; index--) if (ids.includes(rows[index]!.id)) rows.splice(index, 1) }),
    updateNotifications: vi.fn(async (updates: { id: string; data: Record<string, unknown> }[]) => { for (const update of updates) Object.assign(rows.find(row => row.id === update.id)!, update) }),
  }
  const logger = { info: vi.fn(), error: vi.fn() }
  const locking = { execute: vi.fn(async (_keys: string | string[], fn: () => Promise<unknown>) => fn()) }
  const services: Record<string, unknown> = { notification: service, locking, logger }
  return { rows, service, locking, logger, container: { resolve: (key: string) => services[key] } }
}
describe('Notification retention policy', () => {
  it('defaults to opt-in dry-run and validates operational limits before mutation', () => {
    expect(config({})).toEqual({ enabled: false, dryRun: true, successDays: 30, failureDays: 90, feedDays: 90, batchSize: 200 })
    for (const env of [{ NOTIFICATION_RETENTION_ENABLED: 'yes' }, { NOTIFICATION_RETENTION_FAILURE_DAYS: '0' }, { NOTIFICATION_RETENTION_BATCH_SIZE: '1001' }, { NOTIFICATION_RETENTION_SUCCESS_DAYS: 'NaN' }]) expect(() => config(env)).toThrow()
    expect(config({ NOTIFICATION_RETENTION_SUCCESS_DAYS: '40' }).successDays).toBe(40)
  })
  it('uses strict UTC date boundaries and channel-specific retention', () => {
    const cfg = config({})
    expect(action(row(30), cfg, now)).toBe('keep')
    expect(action(row(30 + 1 / day), cfg, now)).toBe('delete')
    expect(action(row(90, { status: 'failure' }), cfg, now)).toBe('keep')
    expect(action(row(91, { status: 'failure' }), cfg, now)).toBe('delete')
    expect(action(row(31, { channel: 'feed' }), cfg, now)).toBe('keep')
    expect(action(row(91, { channel: 'feed' }), cfg, now)).toBe('delete')
    expect(action(row(91, { channel: 'feed', status: 'failure' }), cfg, now)).toBe('delete')
    expect(action(row(91, { channel: 'sms' }), cfg, now)).toBe('keep')
  })
  it('preserves pending, active/invalid delivery metadata and recently attempted failures', () => {
    const cfg = config({})
    const state = { attempts: 3, in_progress: false, last_attempt_at: new Date(now).toISOString() }
    expect(action(row(1000, { status: 'pending' }), cfg, now)).toBe('keep')
    for (const starter_delivery of [{ ...state, in_progress: true }, { ...state, in_progress: 'false' }, {}, { ...state, last_attempt_at: 'invalid' }]) expect(action(row(1000, { provider_data: { starter_delivery } }), cfg, now)).toBe('keep')
    expect(action(row(1000, { status: 'failure', provider_data: { starter_delivery: state } }), cfg, now)).toBe('keep')
    vi.stubEnv('NOTIFICATION_RETRY_TRANSACTIONAL_WINDOW_MINUTES', '200000')
    expect(action(row(91, { status: 'failure' }), cfg, now)).toBe('keep')
  })
  it('redacts only known tokens when delivery no longer needs them, preserving addresses and metadata', () => {
    const cfg = config({}), data = { token: token(now + 1000), email: 'fixture@example.test' }
    expect(action(row(0, { template: 'admin-password-reset', data }), cfg, now)).toBe('redact')
    expect(action(row(0, { template: 'customer-password-reset', status: 'failure', data }), cfg, now)).toBe('keep')
    expect(action(row(0, { template: 'customer-password-reset', status: 'failure', data: { token: token(now) } }), cfg, now)).toBe('redact')
    expect(action(row(0, { template: 'order-transfer-request', status: 'failure', data: { token: 'native-uuid' } }), cfg, now)).toBe('keep')
    expect(action(row(0, { template: 'order-transfer-request', data: { token: 'native-uuid' } }), cfg, now)).toBe('redact')
    expect(action(row(0, { template: 'other', data }), cfg, now)).toBe('keep')
  })
})
describe('Native retention execution', () => {
  it('disabled scheduled job does not read or mutate storage', async () => {
    vi.stubEnv('NOTIFICATION_RETENTION_ENABLED', 'false')
    const ctx = context([row(100)])
    expect((await run(ctx.container)).state).toBe('disabled')
    expect(ctx.service.listNotifications).not.toHaveBeenCalled()
  })
  it('enabled scheduler honors dry-run and explicit apply configuration', async () => {
    vi.stubEnv('NOTIFICATION_RETENTION_ENABLED', 'true')
    vi.stubEnv('NOTIFICATION_RETENTION_DRY_RUN', 'true')
    const ctx = context([row(100)])
    expect(await run(ctx.container, { now })).toMatchObject({ deleteCandidates: 1, deleted: 0 })
    vi.stubEnv('NOTIFICATION_RETENTION_DRY_RUN', 'false')
    expect((await run(ctx.container, { now })).deleted).toBe(1)
  })
  it('dry-run is byte-for-byte read-only; apply uses bounded keyset pages without skipped deletions', async () => {
    vi.stubEnv('NOTIFICATION_RETENTION_BATCH_SIZE', '2')
    const ctx = context(Array.from({ length: 7 }, (_, index) => row(100, { id: `noti_${index}`, idempotency_key: `key-${index}` })))
    const before = JSON.stringify(ctx.rows)
    expect(await run(ctx.container, { manual: true, dryRun: true, now })).toMatchObject({ deleteCandidates: 7, deleted: 0, batches: 4 })
    expect(JSON.stringify(ctx.rows)).toBe(before)
    expect(ctx.service.deleteNotifications).not.toHaveBeenCalled()
    expect(await run(ctx.container, { manual: true, dryRun: false, now })).toMatchObject({ deleted: 7, batches: 4 })
    expect(ctx.rows).toHaveLength(0)
    expect(ctx.service.deleteNotifications.mock.calls.every(([ids]) => ids.length <= 2)).toBe(true)
    expect(ctx.locking.execute.mock.calls.some(([keys]) => Array.isArray(keys) && keys.includes('notification-delivery:key-0'))).toBe(true)
    expect((await run(ctx.container, { manual: true, dryRun: false, now })).deleted).toBe(0)
  })
  it('re-reads after locking and preserves a newly pending record', async () => {
    const ctx = context([row(100)])
    ctx.service.listNotifications.mockImplementationOnce(async () => { const selected = { ...ctx.rows[0]! }; ctx.rows[0]!.status = 'pending'; return [selected] })
    expect((await run(ctx.container, { manual: true, dryRun: false, now })).deleted).toBe(0)
  })
  it('removes just token, keeps the idempotency key and does not repeatedly update', async () => {
    const ctx = context([row(0, { template: 'admin-password-reset', idempotency_key: 'dedup', data: { token: token(now - 1000), email: 'fixture@example.test' } })])
    expect((await run(ctx.container, { manual: true, dryRun: false, now })).redacted).toBe(1)
    expect(ctx.rows[0]).toMatchObject({ idempotency_key: 'dedup', data: { email: 'fixture@example.test' } })
    expect(ctx.rows[0]!.data!.token).toBeNull()
    expect((await run(ctx.container, { manual: true, dryRun: false, now })).redacted).toBe(0)
  })
  it('stops safely on storage failure and never logs the raw error', async () => {
    const ctx = context([row(100)])
    ctx.service.deleteNotifications.mockRejectedValueOnce(new Error('private@example.test token=secret'))
    expect((await run(ctx.container, { manual: true, dryRun: false, now })).state).toBe('failed')
    expect(JSON.stringify(ctx.logger.error.mock.calls)).not.toContain('private@example.test')
    expect(ctx.rows).toHaveLength(1)
  })
  it('a stale operator selection cannot recreate a deleted notification', async () => {
    const ctx = context([])
    expect(await deliver(ctx.container, { channel: 'email', idempotency_key: 'old-key' }, 'operator')).toBe('skipped')
  })
})
