#!/usr/bin/env node
// Host-side orchestration only. Commercial setup uses existing Medusa CLI scripts.
import { randomBytes, createHash, X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto'
import { readFile, writeFile, mkdir, rm, readdir, realpath, lstat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ask, hidden, jsonInput, run, atomic, exists, validateInstall, parseEnv, setEnv, parseAdminResult } from './operator.mjs'
import { productionLayout } from './production-layout.mjs'

const stateName = '.starter-install-production.json'
const secretNames = ['POSTGRES_PASSWORD', 'JWT_SECRET', 'COOKIE_SECRET', 'NUXT_SESSION_PASSWORD', 'MEILISEARCH_MASTER_KEY']
const digest = value => createHash('sha256').update(value).digest('hex')
const ensure = (condition, message) => { if (!condition) throw new Error(message) }

export function validateProductionInput(value) {
  ensure(value && typeof value === 'object' && !Array.isArray(value), 'Invalid production input')
  const fields = ['storeName', 'siteUrl', 'apiUrl', 'adminEmail', 'password', 'passwordConfirmation', 'projectName', 'releaseId', 'contentSource']
  ensure(Object.keys(value).every(key => fields.includes(key)), 'Unsupported production input fields')
  const { projectName, releaseId, contentSource = 'local', ...base } = value
  const input = validateInstall(base)
  for (const url of [input.siteUrl, input.apiUrl]) {
    ensure(/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(url) && !/^https:\/\/[\d.]+$/.test(url), 'Production requires HTTPS DNS origins without ports')
  }
  ensure(input.siteUrl !== input.apiUrl, 'Storefront and API domains must differ')
  ensure(typeof projectName === 'string' && /^[a-z][a-z0-9-]{2,49}$/.test(projectName), 'Project name: 3-50 lowercase letters, digits or hyphens, starting with a letter')
  ensure(typeof releaseId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(releaseId), 'Invalid release ID')
  ensure(['local', 'medusa'].includes(contentSource), 'CONTENT_SOURCE must be local or medusa')
  const { demoData: _demoData, ...validated } = input
  return { ...validated, projectName, releaseId, contentSource }
}

export function verifyCertificate(certificate, privateKey, input, now = Date.now()) {
  try {
    const cert = new X509Certificate(certificate)
    ensure(Date.parse(cert.validFrom) <= now && Date.parse(cert.validTo) > now, 'Certificate expired or not yet valid')
    for (const url of [input.siteUrl, input.apiUrl]) ensure(cert.checkHost(new URL(url).hostname, { subject: 'never' }), 'Certificate SAN must cover both domains')
    const key = createPrivateKey(privateKey)
    ensure(cert.publicKey.export({ type: 'spki', format: 'der' }).equals(createPublicKey(key).export({ type: 'spki', format: 'der' })), 'Certificate and private key do not match')
  } catch { throw new Error('Invalid TLS files: provide a valid matching unencrypted key and fullchain covering both domains in tls/') }
}

export function productionEnvironment(input) {
  const config = {
    NODE_ENV: 'production', COMPOSE_PROJECT_NAME: input.projectName, RELEASE_ID: input.releaseId,
    STORE_NAME: input.storeName, STORE_CURRENCY: 'rub', STORE_LOCALE: 'ru-RU',
    NUXT_PUBLIC_SITE_URL: input.siteUrl, MEDUSA_PUBLIC_URL: input.apiUrl,
    CONTENT_SOURCE: input.contentSource, POSTGRES_USER: 'medusa', POSTGRES_DB: 'medusa',
    MEDUSA_PUBLISHABLE_KEY: '', MAILPIT_ENABLED: 'false', SEED_DEMO_DATA: 'false',
    URL_REDIRECTS_ENABLED: 'false', NOTIFICATION_ENABLED: 'false', SMTP_HOST: '',
  }
  for (const name of secretNames) config[name] = randomBytes(32).toString('hex')
  return setEnv('', config)
}

// Do not let exported shell variables silently change the deployment configuration.
export function productionCommandEnvironment(environment, keys) {
  const result = { ...environment }
  for (const name of [...keys, 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'NODE_ENV']) delete result[name]
  for (const name of Object.keys(result)) if (name.startsWith('COMPOSE_')) delete result[name]
  return result
}

async function privateRegularFile(file) {
  const info = await lstat(file)
  ensure(info.isFile() && !info.isSymbolicLink(), `Expected a regular file: ${path.basename(file)}`)
  ensure((info.mode & 0o077) === 0, `Set chmod 600 on ${path.basename(file)}`)
}

async function promptInput(defaults = {}) {
  return {
    projectName: await ask('Уникальное имя Docker-проекта', defaults.projectName ?? 'shop-production'),
    releaseId: await ask('Уникальная метка релиза', defaults.releaseId ?? `v1-${Date.now()}`),
    storeName: await ask('Название магазина', defaults.storeName ?? 'Мой магазин'),
    siteUrl: await ask('HTTPS URL витрины', defaults.siteUrl),
    apiUrl: await ask('HTTPS URL API/Admin', defaults.apiUrl),
    contentSource: await ask('Источник контента (local/medusa)', defaults.contentSource ?? 'local'),
    adminEmail: await ask('Email первого администратора', defaults.adminEmail),
    password: await hidden('Пароль администратора'),
    passwordConfirmation: await hidden('Повтор пароля'),
  }
}

export async function installProduction({ root = process.cwd(), input, command = run, log = console.log } = {}) {
  root = await realpath(root)
  const file = name => path.join(root, name)
  const source = await readFile(file('docker-compose.production.yml'), 'utf8')
  const previous = await exists(file(stateName)) ? JSON.parse(await readFile(file(stateName), 'utf8')) : null
  if (previous) {
    ensure(previous.version === 1 && previous.root === root && Array.isArray(previous.steps), 'Invalid installation state or checkout moved; inspect it manually')
    if (previous.completed) { log('Production уже установлен. Повторная установка не меняет данные. Управление: docker compose ps / up -d --wait.'); return }
  }
  const lock = file('.starter-install.lock')
  await mkdir(lock, { mode: 0o700 })
  try {
    const settings = validateProductionInput(input ?? await promptInput(previous?.settings))
    const { password, ...publicSettings } = settings
    if (previous) ensure(JSON.stringify(previous.settings) === JSON.stringify(publicSettings), 'Installation settings changed; resume with the original values')
    const [certificate, privateKey] = await Promise.all([readFile(file('tls/fullchain.pem')), readFile(file('tls/privkey.pem'))])
    await privateRegularFile(file('tls/privkey.pem'))
    verifyCertificate(certificate, privateKey, settings)
    const example = parseEnv(await readFile(file('.env.example'), 'utf8'))
    const env = productionCommandEnvironment(process.env, [...Object.keys(example), 'COMPOSE_PROJECT_NAME', 'RELEASE_ID', 'STORE_NAME', 'STORE_CURRENCY', 'STORE_LOCALE', 'NUXT_PUBLIC_SITE_URL', 'MEDUSA_PUBLIC_URL', 'CONTENT_SOURCE', 'POSTGRES_USER', 'POSTGRES_DB', 'MEDUSA_PUBLISHABLE_KEY', ...secretNames])
    const exec = (args, options = {}) => command(args, { cwd: root, env, capture: true, ...options })
    await exec(['node', '-e', 'const [a,b,c]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&(b<23||(b===23&&c<4))))process.exit(1)'])
    await exec(['docker', 'info'])
    await exec(['docker', 'compose', 'version'])
    await exec(['curl', '--version'])
    let state = previous
    if (!state) {
      ensure(!await exists(file('.env')) && !await exists(file('.starter-install.json')), 'Existing .env/dev installation detected. Use a separate clean checkout; nothing was overwritten')
      for (const name of ['compose.override.yml', 'compose.override.yaml', 'docker-compose.override.yml', 'docker-compose.override.yaml', 'compose.yml', 'compose.yaml', 'docker-compose.yaml']) {
        ensure(!await exists(file(name)), `Remove unexpected ${name} from the fresh production checkout`)
      }
      for (const name of ['static', 'private']) {
        const directory = file(`backend/${name}`)
        if (await exists(directory)) {
          ensure((await lstat(directory)).isDirectory() && !(await lstat(directory)).isSymbolicLink(), 'Media directories must be real directories')
          ensure((await readdir(directory)).every(entry => ['.gitkeep', '._.gitkeep', '.DS_Store'].includes(entry)), 'Existing media detected; use the restore/upgrade procedure')
        }
      }
      for (const kind of ['container', 'volume', 'network']) {
        const resources = await exec(['docker', kind, 'ls', ...(kind === 'container' ? ['-a'] : []), '--filter', `label=com.docker.compose.project=${settings.projectName}`, '-q'])
        ensure(!resources.trim(), 'Docker project already exists; choose a new project or use the restore/upgrade procedure')
      }
      const volumes = await exec(['docker', 'volume', 'ls', '--format', '{{.Name}}'])
      ensure(!volumes.split(/\r?\n/).some(name => name.startsWith(`${settings.projectName}_`)), 'Existing volumes found for this project')
      const images = await exec(['docker', 'image', 'ls', '--format', '{{.Repository}}:{{.Tag}}'])
      ensure(!images.split(/\r?\n/).some(name => [`starter85-api:${settings.releaseId}`, `starter85-web:${settings.releaseId}`].includes(name)), 'Release image tags already exist; choose a unique release ID')
      for (const name of ['static', 'private']) await mkdir(file(`backend/${name}`), { recursive: true })
      // Never require sudo or change host ownership automatically.
      try {
        await exec(['docker', 'run', '--rm', '--user', '1000:1000', '--entrypoint', 'sh',
          '--mount', `type=bind,src=${file('backend/static')},dst=/media/static`,
          '--mount', `type=bind,src=${file('backend/private')},dst=/media/private`,
          source.match(/image: (postgres:[^\s]+)/)[1], '-ec', 'test -w /media/static && test -w /media/private'])
      } catch { throw new Error('Media preflight failed. Check Docker image access and write permission for UID 1000 on backend/static and backend/private (docs/production.md)') }
      if (await exists(file('docker-compose.yml'))) await writeFile(file('.starter-install-production.dev-compose.yml'), await readFile(file('docker-compose.yml')), { mode: 0o600, flag: 'wx' })
      await atomic(file('docker-compose.yml'), source)
      await atomic(file('.env'), productionEnvironment(settings))
      state = { version: 1, root, settings: publicSettings, composeHash: digest(source), envHash: digest(await readFile(file('.env'))), steps: [] }
      await atomic(file(stateName), JSON.stringify(state))
    }
    await privateRegularFile(file('.env'))
    ensure(state.composeHash === digest(source) && state.composeHash === digest(await readFile(file('docker-compose.yml'))), 'Production Compose changed during installation')
    let configContent = await readFile(file('.env'), 'utf8')
    // Recover a crash between writing the public key and its checkpoint.
    if (state.publishableKey && state.envHash === digest(setEnv(configContent, { MEDUSA_PUBLISHABLE_KEY: '' }))) {
      configContent = setEnv(configContent, { MEDUSA_PUBLISHABLE_KEY: state.publishableKey })
      await atomic(file('.env'), configContent)
      state.envHash = digest(configContent); await atomic(file(stateName), JSON.stringify(state))
    }
    ensure(state.envHash === digest(configContent), '.env changed during installation; inspect the checkpoint before resuming')
    const composeArgs = ['docker', 'compose', '--project-name', settings.projectName, '--env-file', file('.env'), '-f', file('docker-compose.yml')]
    const compose = (...args) => exec([...composeArgs, ...args])
    const layout = JSON.parse(await compose('config', '--format', 'json'))
    ensure(productionLayout(root, layout.services), 'Expected standalone production Compose')
    const containers = (await exec(['docker', 'container', 'ls', '-aq', '--filter', `label=com.docker.compose.project=${settings.projectName}`])).trim().split(/\s+/).filter(Boolean)
    if (containers.length) {
      const entries = JSON.parse(await exec(['docker', 'inspect', ...containers]))
      ensure(entries.every(item => item.Config.Labels['com.docker.compose.project.working_dir'] === root), 'Project containers belong to another checkout')
    }
    const save = () => atomic(file(stateName), JSON.stringify(state))
    const step = async (name, action) => {
      if (state.steps.includes(name)) return
      log(`==> [install-prod] ${name}`)
      try { await action() } catch { throw new Error(`Production step failed: ${name}. Fix the cause and repeat make install-prod; inspect docker compose logs locally. Secrets were not printed.`) }
      state.steps.push(name); await save()
    }
    const cli = (script, options = {}) => exec([...composeArgs, 'run', '--rm', '--no-deps', '-T', 'medusa', '/server/backend/node_modules/.bin/medusa', ...script], options)
    await step('build', () => compose('build', 'medusa', 'storefront'))
    // These are safe to repeat if the operator stopped containers between attempts.
    log('==> [install-prod] infrastructure')
    await compose('up', '-d', '--wait', 'postgres', 'redis', 'meilisearch')
    if (!state.steps.includes('migrate')) {
      const count = (await compose('exec', '-T', 'postgres', 'sh', '-ec', 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema=\'public\'"')).trim()
      // On retry, partially completed native migrations are resumed, never rolled back.
      if (!state.migrationStarted) ensure(count === '0', 'Database is not empty; refusing migration/seed of an existing store')
      state.migrationStarted = true; await save()
    }
    await step('migrate', () => cli(['db:migrate']))
    await step('seed', async () => {
      const output = state.publishableKey ? `MEDUSA_PUBLISHABLE_KEY=${state.publishableKey}` : await cli(['exec', './src/scripts/seed.js'])
      const keys = [...new Set([...output.matchAll(/MEDUSA_PUBLISHABLE_KEY=(pk_[a-zA-Z0-9_]+)/g)].map(match => match[1]))]
      ensure(keys.length === 1, 'Expected one publishable API key from the existing seed CLI')
      state.publishableKey = keys[0]; await save()
      await atomic(file('.env'), setEnv(await readFile(file('.env'), 'utf8'), { MEDUSA_PUBLISHABLE_KEY: keys[0] }))
      state.envHash = digest(await readFile(file('.env'))); await save()
    })
    await step('administrator', async () => {
      const output = await cli(['exec', './src/scripts/manage-admin.js'], { input: JSON.stringify({ action: 'bootstrap', email: settings.adminEmail, password }) })
      const result = parseAdminResult(output)
      ensure(result.email === settings.adminEmail && ['created', 'existing'].includes(result.status), 'Administrator verification failed')
    })
    await step('search', () => cli(['exec', './src/scripts/search-reindex.js']))
    log('==> [install-prod] applications')
    await compose('up', '-d', '--wait', 'medusa', 'worker', 'storefront')
    log('==> [install-prod] HTTPS proxy')
    await compose('up', '-d', '--wait', 'proxy')
    await step('https-health', async () => {
      for (const url of [`${settings.apiUrl}/health`, `${settings.siteUrl}/api/health`]) {
        const status = await exec(['curl', '--fail', '--silent', '--show-error', '--max-time', '30', '--output', '/dev/null', '--write-out', '%{http_code}', url])
        ensure(status.trim() === '200', 'HTTPS health must return HTTP 200')
      }
    })
    state.completed = true; await save()
    log(`Production установлен. Витрина: ${settings.siteUrl}; Admin: ${settings.apiUrl}/app/. Перед открытием проверьте SMTP, заказ, права БД и восстановление бэкапа (docs/production.md).`)
  } finally { await rm(lock, { recursive: true }) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    ensure(args.length === 0 || (args.length === 1 && args[0] === '--non-interactive'), 'Usage: make install-prod [INSTALL_FLAGS=--non-interactive]; JSON credentials on stdin only')
    await installProduction({ input: args.length ? await jsonInput() : undefined })
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
