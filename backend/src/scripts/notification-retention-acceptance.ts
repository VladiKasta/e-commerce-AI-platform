import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { ExecArgs, ICustomerModuleService, ILockingModule } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import { runNotificationRetention } from '../utils/notification-retention'
import { deliverNotification } from '../utils/notification-delivery'

type Database = { raw<T>(sql: string, values?: unknown[]): Promise<{ rows: T[] }> }
/** Explicit isolated acceptance only. SQL is fixture setup/assertion; production cleanup uses native services. */
export default async function retentionAcceptance({ container }: ExecArgs) {
  assert.equal(process.env.NODE_ENV, 'test')
  assert.equal(process.env.SDK_TEST_ENV, 'isolated')
  assert.match(process.env.INTEGRATION_TEST_PROJECT ?? '', /^ecommerce-integration-\d{14}-\d+$/)
  assert.ok(process.env.DATABASE_URL?.endsWith('/starter_integration'))
  const db = container.resolve<Database>(ContainerRegistrationKeys.PG_CONNECTION)
  const identity = await db.raw<{ db: string; actor: string }>('select current_database() as db, current_user as actor')
  assert.equal(identity.rows[0]!.db, 'starter_integration'); assert.equal(identity.rows[0]!.actor, 'starter_integration')
  await container.resolve<ICustomerModuleService>(Modules.CUSTOMER).createCustomers({ email: `retention-${randomUUID()}@example.test` })
  const business = async () => {
    const result: Record<string, { hash: string; count: number }> = {}
    for (const table of ['order', 'customer', 'payment', 'form_submission', 'store_form', 'notification_provider']) {
      result[table] = (await db.raw<{ hash: string; count: number }>(`select md5(coalesce(string_agg(t::text, '' order by t.id), '')) as hash, count(*)::int as count from "${table}" t`)).rows[0]!
    }
    return result
  }
  const before = await business()
  for (const table of ['order', 'customer', 'payment', 'form_submission']) assert.ok(before[table]!.count > 0)
  const prefix = `noti_rt${randomUUID().replaceAll('-', '')}`
  const now = Date.now(), day = 86_400_000
  const key = `${prefix}key`
  const fixture = async (suffix: string, age: number, status: string, channel = 'email', data: Record<string, unknown> = {}, metadata: Record<string, unknown> | null = null, template = 'order-placed') => {
    await db.raw('insert into notification (id, "to", channel, template, status, data, provider_data, idempotency_key, created_at, updated_at) values (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?)',
      [prefix + suffix, 'fixture@example.test', channel, template, status, JSON.stringify(data), JSON.stringify(metadata), suffix === 'race' ? key : prefix + suffix, new Date(now - age * day), new Date(now - age * day)])
  }
  await db.raw(`insert into notification (id, "to", channel, template, status, data, created_at, updated_at) select ? || lpad(n::text, 5, '0'), 'fixture@example.test', 'email', 'order-placed', 'success', '{}'::jsonb, ?, ? from generate_series(1,2001) as n`, [prefix, new Date(now - 31 * day), new Date(now - 31 * day)])
  await fixture('failure', 91, 'failure')
  await fixture('feed', 91, 'success', 'feed')
  await fixture('feedFailure', 91, 'failure', 'feed')
  await fixture('soft', 31, 'success')
  await db.raw('update notification set deleted_at = ? where id = ?', [new Date(now), prefix + 'soft'])
  await fixture('boundary', 30, 'success')
  await fixture('failureBoundary', 90, 'failure')
  await fixture('feedBoundary', 90, 'success', 'feed')
  await fixture('pending', 1000, 'pending')
  await fixture('feedPending', 1000, 'pending', 'feed')
  await fixture('unknown', 1000, 'success', 'custom')
  await fixture('active', 1000, 'failure', 'email', {}, { starter_delivery: { attempts: 1, in_progress: true, last_attempt_at: new Date(now - 1000 * day).toISOString() } })
  await fixture('recentAttempt', 1000, 'failure', 'email', {}, { starter_delivery: { attempts: 3, in_progress: false, last_attempt_at: new Date(now).toISOString() } })
  const expired = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) - 1 })).toString('base64url')}.signature`
  await fixture('expiredReset', 1, 'failure', 'email', { token: expired, email: 'fixture@example.test' }, null, 'admin-password-reset')
  await fixture('transferFailure', 1, 'failure', 'email', { token: 'native-transfer-fixture' }, null, 'order-transfer-request')
  const list = async () => (await db.raw<{ id: string; data: Record<string, unknown> }>('select id, data, row_to_json(notification)::text as snapshot from notification where id like ? order by id', [prefix + '%'])).rows
  const original = JSON.stringify(await list())
  process.env.NOTIFICATION_RETENTION_ENABLED = 'false'
  assert.equal((await runNotificationRetention(container)).state, 'disabled')
  assert.equal(JSON.stringify(await list()), original)
  const preview = await runNotificationRetention(container, { manual: true, dryRun: true, now })
  assert.equal(preview.state, 'completed'); assert.equal(preview.deleteCandidates, 2005)
  assert.equal(preview.deleted, 0); assert.equal(preview.redacted, 0)
  assert.equal(JSON.stringify(await list()), original)
  const applied = await runNotificationRetention(container, { manual: true, dryRun: false, now })
  assert.equal(applied.state, 'completed'); assert.equal(applied.deleted, 2005); assert.ok(applied.batches >= 11)
  const remaining = await list()
  assert.equal(remaining.length, 10)
  assert.deepEqual(remaining.find(row => row.id === prefix + 'expiredReset')!.data, { email: 'fixture@example.test', token: null })
  assert.ok(remaining.find(row => row.id === prefix + 'transferFailure')!.data.token)
  const repeated = await runNotificationRetention(container, { manual: true, dryRun: false, now })
  assert.equal(repeated.deleted, 0); assert.equal(repeated.redacted, 0)
  // Hold real PostgreSQL locks, not a mock: concurrent scheduler/manual run must not mutate.
  const locking = container.resolve<ILockingModule>(Modules.LOCKING)
  let entered!: () => void, release!: () => void
  const locked = new Promise<void>(resolve => { entered = resolve }), gate = new Promise<void>(resolve => { release = resolve })
  const first = locking.execute('notification-retention-job', async () => { entered(); await gate })
  await locked
  const releaseTimer = setTimeout(release, 1500)
  try { assert.equal((await runNotificationRetention(container, { manual: true, dryRun: false, now })).state, 'busy') }
  finally { clearTimeout(releaseTimer); release(); await first }
  // A retry racing cleanup holds exactly the same per-key lock. New attempt is re-read and protected.
  await fixture('race', 1000, 'failure')
  let selected!: () => void
  const selection = new Promise<void>(resolve => { selected = resolve })
  let resume!: () => void
  const resumed = new Promise<void>(resolve => { resume = resolve })
  const raceLock = locking.execute(`notification-delivery:${key}`, async () => {
    selected(); await resumed
    await db.raw('update notification set provider_data = ?::jsonb where id = ?', [JSON.stringify({ starter_delivery: { attempts: 2, in_progress: false, last_attempt_at: new Date(now).toISOString() } }), prefix + 'race'])
  })
  await selection
  const cleanup = runNotificationRetention(container, { manual: true, dryRun: false, now })
  // Give cleanup time to select the stale row and wait on the native advisory lock.
  await new Promise(resolve => setTimeout(resolve, 100))
  resume(); await raceLock
  assert.equal((await cleanup).state, 'completed')
  assert.ok((await list()).some(row => row.id === prefix + 'race'))
  assert.equal(await deliverNotification(container, { channel: 'email', to: 'fixture@example.test', template: 'order-placed', idempotency_key: prefix + 'failure' }, 'operator'), 'skipped')
  assert.deepEqual(await business(), before)
  console.log(`PASS retention: 2005 native hard deletes, >10 keyset batches, boundaries/channels/pending/active/soft-delete/redaction/dry-run/disabled/repeat/real PG concurrency/stale retry; business snapshots unchanged`)
}
