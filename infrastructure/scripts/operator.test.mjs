import { test } from 'node:test'
import assert from 'node:assert/strict'
import { email, password, origin, validateInstall, setEnv, parseEnv, run, parseAdminResult } from './operator.mjs'
const valid = { storeName: 'Мой магазин', siteUrl: 'http://localhost:3000', apiUrl: 'http://localhost:9000', adminEmail: 'Owner@Example.test', password: 'secret-with-$-quotes"', passwordConfirmation: 'secret-with-$-quotes"' }
test('installation validates input without writing any configuration', () => {
  assert.equal(validateInstall(valid).adminEmail, 'owner@example.test')
  assert.equal(validateInstall(valid).demoData, false)
  for (const value of ['', 'short', 'line\nbreak-secret']) assert.throws(() => password(value, value))
  assert.throws(() => password('valid-password', 'different'))
  assert.throws(() => email('bad'))
  for (const value of ['javascript:alert(1)', 'https://name:secret@example.test', 'https://example.test/page', 'https://example.test?q=secret', "http://x';id;'.test", 'http://x$y.test']) assert.throws(() => origin(value))
  assert.throws(() => validateInstall({ ...valid, storeName: 'bad\nNAME=secret' }))
  assert.throws(() => validateInstall({ ...valid, production: true }))
})
test('configuration preserves infrastructure secrets and never includes administrator passwords', () => {
  const content = setEnv('JWT_SECRET=existing\nSTORE_NAME=Old\n', { STORE_NAME: 'New store' })
  assert.equal(parseEnv(content).JWT_SECRET, 'existing')
  assert.equal(parseEnv(content).STORE_NAME, 'New store')
  assert.ok(!content.includes(valid.password))
  assert.equal(setEnv(content, { STORE_NAME: 'New store' }), content)
})
test('operator sends secrets only through stdin, not argv or inherited environment', async () => {
  const result = await run([process.execPath, '-e', 'let s="";process.stdin.on("data",v=>s+=v);process.stdin.on("end",()=>process.stdout.write(JSON.stringify({payload:JSON.parse(s),args:process.argv.slice(2),legacy:process.env.ADMIN_PASSWORD??null})))'], { input: JSON.stringify({ password: valid.password }), capture: true, env: { ...process.env, ADMIN_PASSWORD: valid.password } })
  assert.deepEqual(JSON.parse(result), { payload: { password: valid.password }, args: [], legacy: null })
})
test('operator failure does not forward sensitive subprocess diagnostics', async () => {
  await assert.rejects(run([process.execPath, '-e', 'process.stderr.write("secret@example.test password=secret");process.exit(1)'], { capture: true }), error => !error.message.includes('secret@example.test'))
})
test('existing infrastructure secret generator never generates an Admin password', async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const root = await mkdtemp(path.join(tmpdir(), 'operator-secrets-test-'))
  try {
    const file = path.join(root, '.env')
    await writeFile(file, 'JWT_SECRET=preserved\n')
    await run(['bash', 'infrastructure/scripts/generate-secrets.sh', file], { capture: true })
    const env = parseEnv(await readFile(file, 'utf8'))
    assert.equal(env.JWT_SECRET, 'preserved')
    assert.ok(env.POSTGRES_PASSWORD.length >= 32)
    assert.ok(!('ADMIN_PASSWORD' in env))
  } finally { await rm(root, { recursive: true }) }
})

test('operator result handles native development and production JSON loggers', () => {
  const result = { status: 'created', email: 'owner@example.test' }
  assert.deepEqual(parseAdminResult(`info: ADMIN_RESULT ${JSON.stringify(result)}\n`), result)
  assert.deepEqual(parseAdminResult(JSON.stringify({ level: 'info', message: `ADMIN_RESULT ${JSON.stringify(result)}`, timestamp: 'fixture' })), result)
  assert.throws(() => parseAdminResult('ADMIN_RESULT secret'), /Missing operator result/)
})
test('safe structured parser supports notification summaries without changing Admin markers', () => {
  assert.deepEqual(parseAdminResult('info\nNOTIFICATION_RESULT {"notifications":[],"limit":100}\n', 'NOTIFICATION_RESULT '), { notifications: [], limit: 100 })
  assert.throws(() => parseAdminResult('NOTIFICATION_RESULT {"notifications":[]}'))
})
