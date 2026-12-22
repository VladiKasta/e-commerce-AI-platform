#!/usr/bin/env node
// Real, isolated production install. Only a fresh temporary checkout/project is used.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, writeFile, chmod, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { run, parseEnv } from './operator.mjs'
const source = await realpath(process.cwd())
const root = await realpath(await mkdtemp(path.join(tmpdir(), 'starter-prod-acceptance-')))
const shop = path.join(root, 'shop')
const suffix = randomUUID().slice(0, 8)
const project = `starter-prod-acceptance-${suffix}`
const password = `acceptance-${randomUUID()}`
const input = { projectName: project, releaseId: `acceptance-${suffix}`, storeName: 'Production Acceptance', siteUrl: 'https://shop.localhost', apiUrl: 'https://api.localhost', contentSource: 'local', adminEmail: 'owner@example.test', password, passwordConfirmation: password }
let env = { ...process.env }, output = '', injected = false, commandCount = 0
const compose = (...args) => run(['docker', 'compose', '--project-name', project, '--env-file', path.join(shop, '.env'), '-f', path.join(shop, 'docker-compose.yml'), ...args], { cwd: shop, env, capture: true })
try {
  await cp(source, shop, { recursive: true, filter: name => {
    const relative = path.relative(source, name), parts = relative.split(path.sep)
    return !parts.some(part => ['.git', '.agents', '.codex', 'node_modules', '.medusa', '.nuxt', '.output', '.data', '.cache'].includes(part) || part.startsWith('.starter-install')) &&
      !['output', 'tmp', 'tls', 'docs'].includes(parts[0]) &&
      !(parts[0]?.startsWith('.env') && parts[0] !== '.env.example') &&
      !(/^backend\/(static|private)\//.test(relative) && !relative.endsWith('.gitkeep'))
  } })
  assert.ok(shop.startsWith(root + path.sep) && shop !== source)
  assert.match(project, /^starter-prod-acceptance-/)
  await mkdir(path.join(shop, 'tls'))
  await run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=shop.localhost', '-addext', 'subjectAltName=DNS:shop.localhost,DNS:api.localhost', '-keyout', path.join(shop, 'tls/privkey.pem'), '-out', path.join(shop, 'tls/fullchain.pem')], { capture: true })
  await chmod(path.join(shop, 'tls/privkey.pem'), 0o600)
  // Restrict this temporary test's standard TLS ports to loopback; no public listener.
  const productionFile = path.join(shop, 'docker-compose.production.yml')
  await writeFile(productionFile, (await readFile(productionFile, 'utf8')).replace('ports: ["80:80", "443:443"]', 'ports: ["127.0.0.1:80:80", "127.0.0.1:443:443"]'))
  env.CURL_CA_BUNDLE = path.join(shop, 'tls/fullchain.pem')
  const { installProduction } = await import(pathToFileURL(path.join(shop, 'infrastructure/scripts/install-production.mjs')))
  const command = async (args, options) => {
    commandCount++
    if (!injected && args.includes('./src/scripts/manage-admin.js')) { injected = true; throw new Error('Injected interruption before bootstrap') }
    try { const text = await run(args, { ...options, env: { ...options.env, CURL_CA_BUNDLE: env.CURL_CA_BUNDLE } }); output += text; return text }
    catch (error) { output += error.diagnostic ?? ''; throw error }
  }
  await assert.rejects(installProduction({ root: shop, input, command }), /administrator/)
  const savedEnv = await readFile(path.join(shop, '.env'), 'utf8')
  console.log('PASS fresh build, migrations, seed; injected interruption before bootstrap')
  await installProduction({ root: shop, input, command })
  assert.equal(await readFile(path.join(shop, '.env'), 'utf8'), savedEnv)
  console.log('PASS resume with unchanged secrets; bootstrap, search, server/worker/web/proxy, HTTPS health')
  const before = commandCount
  await installProduction({ root: shop, input, command })
  assert.equal(commandCount, before)
  const login = JSON.parse(await run(['curl', '--fail', '--silent', '--show-error', '--max-time', '30', '-H', 'Content-Type: application/json', '--data-binary', '@-', `${input.apiUrl}/auth/user/emailpass`], { env, input: JSON.stringify({ email: input.adminEmail, password }), capture: true }))
  assert.equal(typeof login.token, 'string')
  const config = parseEnv(savedEnv)
  assert.match(config.MEDUSA_PUBLISHABLE_KEY, /^pk_/)
  const counts = await compose('exec', '-T', 'postgres', 'sh', '-ec', 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \'SELECT count(*) FROM public."user"; SELECT count(*) FROM product;\'')
  assert.deepEqual(counts.trim().split(/\r?\n/), ['1', '0'])
  output += await compose('logs', '--no-color')
  assert.ok(!output.includes(password), 'Admin credential leaked into CLI/container logs')
  assert.ok(!JSON.stringify(JSON.parse(await readFile(path.join(shop, '.starter-install-production.json'), 'utf8'))).includes(password))
  await writeFile(path.join(root, 'result.json'), JSON.stringify({ passed: true, project, shop, scenarios: ['fresh', 'resume', 'completed-noop', 'https-health', 'admin-login', 'empty-catalog', 'credentials'] }), { mode: 0o600 })
  console.log(`PASS completed repeat, native admin login, one admin/no demo products, credential scan; report ${root}/result.json`)
} catch (error) {
  let diagnostic = output + (error.diagnostic ?? '')
  const config = await readFile(path.join(shop, '.env'), 'utf8').then(parseEnv).catch(() => ({}))
  for (const secret of [password, ...['POSTGRES_PASSWORD', 'JWT_SECRET', 'COOKIE_SECRET', 'NUXT_SESSION_PASSWORD', 'MEILISEARCH_MASTER_KEY'].map(key => config[key])].filter(Boolean)) diagnostic = diagnostic.replaceAll(secret, '[redacted]')
  await writeFile(path.join(root, 'failure.log'), diagnostic, { mode: 0o600 })
  console.error(`Acceptance failed: ${error.message}; private diagnostics ${root}/failure.log`)
  process.exitCode = 1
} finally {
  if (await readFile(path.join(shop, '.env'), 'utf8').then(text => parseEnv(text).COMPOSE_PROJECT_NAME === project).catch(() => false)) await compose('down', '--remove-orphans').catch(() => {})
  // Volumes and diagnostic checkout are preserved; never clean other projects.
}
