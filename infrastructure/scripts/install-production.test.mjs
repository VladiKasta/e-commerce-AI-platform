import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod, cp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { installProduction, productionEnvironment, productionCommandEnvironment, validateProductionInput, verifyCertificate } from './install-production.mjs'
import { parseEnv } from './operator.mjs'

const input = { storeName: 'Test Store', siteUrl: 'https://shop.example.test', apiUrl: 'https://api.example.test', adminEmail: 'owner@example.test', password: 'private-test-password-123', passwordConfirmation: 'private-test-password-123', projectName: 'production-test', releaseId: 'test-001', contentSource: 'local' }
let fixture
before(async () => {
  fixture = await realpath(await mkdtemp(path.join(tmpdir(), 'install-prod-unit-')))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=shop.example.test', '-addext', 'subjectAltName=DNS:shop.example.test,DNS:api.example.test', '-keyout', path.join(fixture, 'key.pem'), '-out', path.join(fixture, 'cert.pem')], { stdio: 'ignore' })
  await chmod(path.join(fixture, 'key.pem'), 0o600)
})
after(async () => { await rm(fixture, { recursive: true, force: true }) })
async function setup() {
  const root = await mkdtemp(path.join(fixture, 'case-'))
  await mkdir(path.join(root, 'tls'))
  await mkdir(path.join(root, 'backend'), { recursive: true })
  await cp(path.join(fixture, 'cert.pem'), path.join(root, 'tls/fullchain.pem'))
  await cp(path.join(fixture, 'key.pem'), path.join(root, 'tls/privkey.pem'))
  await cp(new URL('../../docker-compose.production.yml', import.meta.url), path.join(root, 'docker-compose.production.yml'))
  await cp(new URL('../../.env.example', import.meta.url), path.join(root, '.env.example'))
  await writeFile(path.join(root, 'docker-compose.yml'), '# development compose\n')
  const calls = []
  let failAt = '', resource = '', tables = '0', key = 'pk_test', adminEmail = input.adminEmail
  const command = async (args, options) => {
    calls.push({ args, options })
    if (failAt && args.includes(failAt)) throw new Error(`diagnostic includes ${input.password}`)
    if (args[0] === 'curl' && args.includes('--write-out')) return '200'
    if (args.includes('config')) return JSON.stringify({ services: {
      medusa: { image: 'test', environment: { MEDUSA_WORKER_MODE: 'server', DATABASE_URL: 'same', REDIS_URL: 'redis://redis:6379' }, volumes: ['static', 'private'].map(name => ({ type: 'bind', source: path.join(root, 'backend', name), target: `/server/backend/${name}` })) },
      worker: { image: 'test', environment: { MEDUSA_WORKER_MODE: 'worker', DATABASE_URL: 'same', REDIS_URL: 'redis://redis:6379' }, volumes: ['static', 'private'].map(name => ({ type: 'bind', source: path.join(root, 'backend', name), target: `/server/backend/${name}` })) },
      storefront: { image: 'web' }, proxy: {}, redis: { volumes: [{ type: 'volume', source: 'redis_data', target: '/data' }] },
    } })
    if (args.includes('container') && args.includes('ls')) return resource
    if (args.at(-1)?.includes('information_schema.tables')) return tables
    if (args.includes('./src/scripts/seed.js')) return `logger MEDUSA_PUBLISHABLE_KEY=${key}\n`
    if (args.includes('./src/scripts/manage-admin.js')) return `ADMIN_RESULT ${JSON.stringify({ status: 'created', email: adminEmail })}`
    return ''
  }
  const logs = []
  return { root, calls, logs, command, execute: () => installProduction({ root, input, command, log: value => logs.push(value) }), fail: value => { failAt = value }, resource: value => { resource = value }, tables: value => { tables = value }, admin: value => { adminEmail = value } }
}
test('validates production domains, options and credentials', () => {
  assert.equal(validateProductionInput(input).contentSource, 'local')
  for (const update of [{ siteUrl: 'http://shop.test' }, { apiUrl: input.siteUrl }, { apiUrl: 'https://api.test:8443' }, { projectName: '../main' }, { releaseId: 'bad;tag' }, { demoData: true }, { contentSource: 'other' }, { passwordConfirmation: 'wrong' }]) assert.throws(() => validateProductionInput({ ...input, ...update }))
})
test('creates independent secrets without storing administrator credentials', () => {
  const config = parseEnv(productionEnvironment(validateProductionInput(input)))
  const secrets = ['POSTGRES_PASSWORD', 'JWT_SECRET', 'COOKIE_SECRET', 'NUXT_SESSION_PASSWORD', 'MEILISEARCH_MASTER_KEY'].map(name => config[name])
  assert.equal(new Set(secrets).size, 5)
  for (const secret of secrets) assert.match(secret, /^[0-9a-f]{64}$/)
  assert.equal(config.NOTIFICATION_ENABLED, 'false')
  assert.equal(config.SEED_DEMO_DATA, 'false')
  assert.equal(config.ADMIN_PASSWORD, undefined)
})
test('ignores inherited Compose and application settings, preserves Docker access', () => {
  assert.deepEqual(productionCommandEnvironment({ PATH: '/bin', DOCKER_HOST: 'unix:///test', COMPOSE_FILE: 'wrong', COMPOSE_PROFILES: 'mailpit', POSTGRES_PASSWORD: 'wrong', ADMIN_PASSWORD: 'wrong' }, ['POSTGRES_PASSWORD']), { PATH: '/bin', DOCKER_HOST: 'unix:///test' })
})
test('requires valid matching TLS for both domains', async () => {
  const cert = await readFile(path.join(fixture, 'cert.pem')), key = await readFile(path.join(fixture, 'key.pem'))
  verifyCertificate(cert, key, input)
  assert.throws(() => verifyCertificate(cert, key, { ...input, apiUrl: 'https://wrong.test' }))
  assert.throws(() => verifyCertificate(cert, key, input, Date.now() + 10 * 86400000))
  assert.throws(() => verifyCertificate(cert, 'bad key', input))
})
test('orchestrates fresh install, stores public key, transmits password only via stdin, completed repeat is a no-op', async () => {
  const f = await setup(); await f.execute()
  const state = await readFile(path.join(f.root, '.starter-install-production.json'), 'utf8')
  const config = await readFile(path.join(f.root, '.env'), 'utf8')
  assert.equal(JSON.parse(state).completed, true)
  assert.equal(parseEnv(config).MEDUSA_PUBLISHABLE_KEY, 'pk_test')
  assert.ok(!state.includes(input.password) && !config.includes(input.password))
  assert.ok(!JSON.stringify(f.calls.map(call => call.args)).includes(input.password))
  assert.ok(f.calls.every(call => call.options.capture))
  assert.equal(f.calls.filter(call => call.options.input).length, 1)
  assert.equal(JSON.parse(f.calls.find(call => call.options.input).options.input).password, input.password)
  const before = f.calls.length
  await f.execute()
  assert.equal(f.calls.length, before)
  assert.equal(await readFile(path.join(f.root, '.env'), 'utf8'), config)
})
test('resumes after failed administrator step without rebuilding, reseeding or regenerating secrets', async () => {
  const f = await setup(); f.fail('./src/scripts/manage-admin.js')
  await assert.rejects(f.execute(), error => !error.message.includes(input.password) && error.message.includes('administrator'))
  const config = await readFile(path.join(f.root, '.env'), 'utf8')
  f.fail(''); f.calls.length = 0; await f.execute()
  assert.ok(!f.calls.some(call => call.args.includes('build') || call.args.includes('./src/scripts/seed.js')))
  assert.equal(await readFile(path.join(f.root, '.env'), 'utf8'), config)
  assert.equal(f.calls.filter(call => call.args.includes('./src/scripts/manage-admin.js')).length, 1)
})
test('rejects existing env and existing Docker project before writing deployment files', async () => {
  for (const existing of ['env', 'project']) {
    const f = await setup()
    if (existing === 'env') await writeFile(path.join(f.root, '.env'), 'EXISTING=true')
    else f.resource('existing-container')
    await assert.rejects(f.execute(), /Existing .env|Docker project already exists/)
    assert.equal(await readFile(path.join(f.root, 'docker-compose.yml'), 'utf8'), '# development compose\n')
    assert.ok(!f.calls.some(call => call.args.includes('up')))
  }
})
test('refuses a populated database before migrations or seed', async () => {
  const f = await setup(); f.tables('8'); await assert.rejects(f.execute(), /Database is not empty/)
  assert.ok(!f.calls.some(call => call.args.includes('db:migrate') || call.args.includes('./src/scripts/seed.js')))
})
test('refuses changed config on resume and never writes credentials into failure logs', async () => {
  const f = await setup(); f.fail('build'); await assert.rejects(f.execute(), /step failed: build/)
  await writeFile(path.join(f.root, '.env'), `${await readFile(path.join(f.root, '.env'), 'utf8')}\nCHANGED=true\n`, { mode: 0o600 })
  f.fail(''); await assert.rejects(f.execute(), /.env changed/)
  assert.ok(!f.logs.join('\n').includes(input.password))
})
test('does not mark complete when native bootstrap returns another account', async () => {
  const f = await setup(); f.admin('someone@example.test'); await assert.rejects(f.execute(), /administrator/)
  assert.equal(JSON.parse(await readFile(path.join(f.root, '.starter-install-production.json'), 'utf8')).completed, undefined)
})
