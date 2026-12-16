#!/usr/bin/env node
// Real acceptance against a fresh copied checkout; never adopts the working Compose project.
import { cp, mkdtemp, readFile, writeFile, rm, open, realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { run, parseEnv, setEnv } from './operator.mjs'
const source = process.cwd()
const root = await realpath(await mkdtemp(path.join(tmpdir(), 'starter-install-acceptance-')))
const shop = path.join(root, 'shop')
const project = `ecommerce-install-acceptance-${randomUUID().slice(0, 8)}`
const env = { ...process.env, COMPOSE_PROJECT_NAME: project }
delete env.ADMIN_EMAIL; delete env.ADMIN_PASSWORD
const secrets = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()]
let output = ''
const compose = (...args) => run(['docker', 'compose', ...args], { env, capture: true })
const execute = async (action, value = {}) => {
  const text = await run([process.execPath, 'infrastructure/scripts/operator.mjs', action, '--non-interactive'], { env, input: JSON.stringify(value), capture: true })
  output += text
  return text
}
try {
  await cp(source, shop, { recursive: true, filter: name => {
    const relative = path.relative(source, name), parts = relative.split(path.sep)
    return !parts.some(p => ['.git', 'tls', 'node_modules', '.medusa', '.nuxt', '.output', '.data', '.cache'].includes(p) || p.startsWith('.starter-install')) &&
      !(parts[0]?.startsWith('.env') && parts[0] !== '.env.example') &&
      !(/^backend\/(static|private)\//.test(relative) && !relative.endsWith('.gitkeep'))
  } })
  process.chdir(shop)
  assert.match(project, /^ecommerce-install-acceptance-/)
  assert.ok(shop.startsWith(root + path.sep) && shop !== source)
  // Only this disposable copy needs public endpoints. Avoid the main Admin HMR port.
  await writeFile('docker-compose.override.yml', `services:
  medusa:
    ports: !override ["127.0.0.1:19090:19090"]
  storefront:
    ports: !override ["127.0.0.1:19300:19300"]
`, { flag: 'wx' })
  let config = await readFile('.env.example', 'utf8')
  config = setEnv(config, { MEDUSA_PORT: '19090', NUXT_PORT: '19300', MEDUSA_INTERNAL_URL: 'http://medusa:19090', MAILPIT_ENABLED: 'false', NOTIFICATION_ENABLED: 'false' })
  await writeFile('.env', config, { mode: 0o600, flag: 'wx' })
  const initial = { storeName: 'Acceptance Store', siteUrl: 'http://localhost:19300', apiUrl: 'http://localhost:19090', adminEmail: 'owner@example.test', password: secrets[0], passwordConfirmation: secrets[0], demoData: false }
  await execute('install', initial)
  console.log('PASS fresh install')
  const login = async (email, password) => {
    const response = await fetch('http://localhost:19090/auth/user/emailpass', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
    if (response.status === 200) {
      const result = await response.json()
      assert.equal(typeof result.token, 'string')
      const me = await fetch('http://localhost:19090/admin/users/me', { headers: { Authorization: `Bearer ${result.token}` } })
      assert.equal(me.status, 200)
      assert.equal((await me.json()).user.email, email)
    }
    return response.status
  }
  assert.equal(await login(initial.adminEmail, secrets[0]), 200)
  assert.notEqual(await login('admin@example.com', 'supersecret'), 200)
  const savedEnv = await readFile('.env', 'utf8')
  assert.ok(!('ADMIN_PASSWORD' in parseEnv(savedEnv)))
  const initialCounts = await compose('exec', '-T', 'postgres', 'sh', '-ec', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc 'SELECT count(*) FROM product; SELECT count(*) FROM public."user"; SELECT name FROM store'`)
  await execute('install', { ...initial, password: secrets[1], passwordConfirmation: secrets[1] })
  assert.equal(await readFile('.env', 'utf8'), savedEnv)
  assert.equal(await compose('exec', '-T', 'postgres', 'sh', '-ec', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc 'SELECT count(*) FROM product; SELECT count(*) FROM public."user"; SELECT name FROM store'`), initialCounts)
  assert.equal(await login(initial.adminEmail, secrets[0]), 200)
  assert.notEqual(await login(initial.adminEmail, secrets[1]), 200)
  console.log('PASS repeat install preserves config/data/password')
  await execute('create', { email: 'second@example.test', password: secrets[1], passwordConfirmation: secrets[1] })
  await execute('password', { email: initial.adminEmail, password: secrets[2], passwordConfirmation: secrets[2] })
  assert.equal(await login(initial.adminEmail, secrets[2]), 200)
  assert.notEqual(await login(initial.adminEmail, secrets[0]), 200)
  console.log('PASS password change')
  await execute('email', { email: initial.adminEmail, newEmail: 'renamed@example.test', confirmEmail: initial.adminEmail, password: secrets[3], passwordConfirmation: secrets[3] })
  assert.equal(await login('renamed@example.test', secrets[3]), 200)
  assert.notEqual(await login(initial.adminEmail, secrets[2]), 200)
  await execute('password', { email: 'renamed@example.test', password: secrets[4], passwordConfirmation: secrets[4] })
  assert.equal(await login('renamed@example.test', secrets[4]), 200)
  assert.notEqual(await login('renamed@example.test', secrets[3]), 200)
  await execute('remove', { email: 'second@example.test', confirmEmail: 'second@example.test' })
  await assert.rejects(execute('remove', { email: 'renamed@example.test', confirmEmail: 'renamed@example.test' }))
  console.log('PASS email replacement, recovery without SMTP, last-admin protection')
  await compose('restart', 'medusa', 'storefront')
  await compose('up', '-d', '--no-deps', '--wait', 'medusa', 'storefront')
  assert.equal(await login('renamed@example.test', secrets[4]), 200)
  const state = JSON.parse(await readFile('.starter-install.json', 'utf8'))
  state.completed = false // emulate a crash after account/search creation but before the final checkpoint
  await writeFile('.starter-install.json', JSON.stringify(state), { mode: 0o600 })
  await execute('install', initial)
  assert.equal(await login('renamed@example.test', secrets[4]), 200)
  assert.equal((await compose('config', '--format', 'json')).includes('ADMIN_PASSWORD'), false)
  output += await compose('logs', '--no-color')
  output += await compose('config', '--format', 'json')
  for (const secret of secrets) assert.ok(!output.includes(secret), 'Credential leak in logs/config')
  console.log('PASS restart/resume and secret scan')
  // Restore an actual native dump into a separate database of this disposable project.
  const dump = path.join(root, 'database.dump')
  const fd = await open(dump, 'wx', 0o600)
  try {
    await new Promise((resolve, reject) => {
      const child = spawn('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-ec', 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'], { env, stdio: ['ignore', fd.fd, 'ignore'] })
      child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error('Dump failed')))
    })
  } finally { await fd.close() }
  await compose('stop', 'medusa', 'storefront')
  await run(['docker', 'compose', 'exec', '-T', 'postgres', 'sh', '-ec', 'createdb -U "$POSTGRES_USER" restored_install && pg_restore -U "$POSTGRES_USER" --no-owner -d restored_install'], { env, capture: true, input: await readFile(dump) })
  await rm(dump)
  await writeFile('.env', setEnv(await readFile('.env', 'utf8'), { POSTGRES_DB: 'restored_install' }), { mode: 0o600 })
  await compose('up', '-d', '--no-deps', '--force-recreate', '--wait', 'medusa', 'storefront')
  assert.equal(await login('renamed@example.test', secrets[4]), 200)
  assert.notEqual(await login(initial.adminEmail, secrets[0]), 200)
  console.log('PASS restored database keeps accounts without bootstrap overwrite')
  await writeFile(path.join(root, 'result.json'), JSON.stringify({ passed: true, project, shop, scenarios: 11 }), { mode: 0o600 })
  console.log(`Acceptance passed: ${project}; report ${root}/result.json`)
} catch (error) {
  // All inputs stay in memory; avoid unrestricted command output on failure.
  console.error(`Acceptance failed: ${error.message}; project ${project}; checkout ${shop}`)
  await writeFile(path.join(root, 'failure.log'), secrets.reduce((text, secret) => text.replaceAll(secret, '[redacted]'), output + (error.diagnostic ?? '')), { mode: 0o600 })
  process.exitCode = 1
} finally {
  if (process.cwd() === shop) await compose('down', '--remove-orphans').catch(() => {})
}
