#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFile, writeFile, rename, mkdir, rm, lstat } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export function email(value) {
  if (typeof value !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value.length > 254) throw new Error('Invalid email')
  return value.toLowerCase()
}
export function password(value, confirmation) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 256 || /[\r\n\0]/.test(value)) throw new Error('Password must contain 12–256 characters')
  if (value !== confirmation) throw new Error('Password confirmation does not match')
  return value
}
export function origin(value) {
  if (typeof value !== 'string' || /['"$`\\\r\n\0]/.test(value)) throw new Error('Invalid origin characters')
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Enter an HTTP(S) origin without path or credentials')
  return url.origin
}
export function validateInstall(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid installation input')
  if (Object.keys(value).some(key => !['storeName', 'siteUrl', 'apiUrl', 'adminEmail', 'password', 'passwordConfirmation', 'demoData'].includes(key))) throw new Error('Unsupported installation fields')
  if (typeof value.storeName !== 'string' || !value.storeName.trim() || value.storeName.length > 100 || /[\r\n\0'"$\\]/.test(value.storeName)) throw new Error('Invalid store name (no quotes, backslashes or dollar signs)')
  if (value.demoData !== undefined && typeof value.demoData !== 'boolean') throw new Error('demoData must be boolean')
  return { storeName: value.storeName.trim(), siteUrl: origin(value.siteUrl), apiUrl: origin(value.apiUrl), adminEmail: email(value.adminEmail), password: password(value.password, value.passwordConfirmation), demoData: value.demoData ?? false }
}
export function parseEnv(content) {
  return Object.fromEntries(content.split(/\r?\n/).flatMap(line => {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
    return match ? [[match[1], match[2].trim().replace(/^(['"])(.*)\1$/, '$2')]] : []
  }))
}
export function setEnv(content, updates) {
  let result = content
  for (const [key, value] of Object.entries(updates)) {
    const line = `${key}='${value}'`
    const pattern = new RegExp(`^${key}=.*$`, 'm')
    result = pattern.test(result) ? result.replace(pattern, () => line) : `${result}\n${line}\n`
  }
  return result
}
export async function ask(label, fallback = '') {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try { return (await rl.question(`${label}${fallback ? ` [${fallback}]` : ''}: `)) || fallback } finally { rl.close() }
}
export async function hidden(label) {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) throw new Error('A terminal is required; use --non-interactive with JSON stdin')
  process.stdout.write(`${label}: `)
  return await new Promise((resolve, reject) => {
    let value = ''
    const done = (error) => {
      process.stdin.off('data', onData); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n')
      if (error) reject(error); else resolve(value)
    }
    const onData = chunk => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') { done(new Error('Cancelled')); return }
        if (character === '\r' || character === '\n') { done(); return }
        if (character === '\u007f' || character === '\b') value = Array.from(value).slice(0, -1).join('')
        else value += character
      }
    }
    process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.on('data', onData)
  })
}
export async function jsonInput() {
  let content = ''
  for await (const chunk of process.stdin) {
    content += chunk
    if (Buffer.byteLength(content) > 8192) throw new Error('Input too large')
  }
  try { return JSON.parse(content) } catch { throw new Error('Invalid JSON input') }
}
export function run(args, { input, capture = false, env = process.env, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const cleanEnv = { ...env }; delete cleanEnv.ADMIN_PASSWORD; delete cleanEnv.ADMIN_EMAIL
    const child = spawn(args[0], args.slice(1), { env: cleanEnv, cwd, stdio: [input === undefined ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit'] })
    let output = ''
    if (capture) {
      child.stdout.on('data', chunk => { output += chunk })
      // Never print a failed operator subprocess's unrestricted diagnostic output.
      child.stderr.on('data', chunk => { output += chunk })
    }
    child.on('error', () => reject(new Error('Cannot start required command')))
    child.stdin?.on('error', () => {})
    child.on('close', code => {
      if (code === 0) { resolve(output); return }
      const error = new Error(`Command failed (${args[0]}, exit ${code}); credentials were not printed`)
      let diagnostic = output
      if (typeof input === 'string') {
        try {
          const payload = JSON.parse(input)
          for (const [key, value] of Object.entries(payload)) if (/password/i.test(key) && typeof value === 'string') diagnostic = diagnostic.replaceAll(value, '[redacted]')
        } catch { /* No structured credentials in the input. */ }
      }
      Object.defineProperty(error, 'diagnostic', { value: diagnostic })
      reject(error)
    })
    if (input !== undefined) child.stdin.end(input)
  })
}
export function parseAdminResult(output, marker = 'ADMIN_RESULT ') {
  for (const raw of output.split(/\r?\n/)) {
    let message = raw.replace(/\u001b\[[0-9;]*m/g, '').trim()
    try {
      const record = JSON.parse(message)
      if (typeof record.message === 'string') message = record.message
    } catch { /* Development uses human-readable logger output. */ }
    const offset = message.indexOf(marker)
    if (offset < 0) continue
    try { return JSON.parse(message.slice(offset + marker.length)) } catch { /* Never forward raw logger contents. */ }
  }
  throw new Error('Missing operator result')
}
export async function admin(command) {
  const output = await run(['docker', 'compose', 'run', '--rm', '-T', '--no-deps', 'init', 'pnpm', 'exec', 'medusa', 'exec', './src/scripts/manage-admin.ts'], { input: JSON.stringify(command), capture: true })
  return parseAdminResult(output)
}
async function operator(action, automated) {
  const input = automated && action !== 'list' ? await jsonInput() : {}
  if (!automated && action !== 'list') input.email = await ask('Email администратора')
  const request = { action }
  if (action !== 'list') request.email = email(input.email)
  if (['create', 'password', 'email'].includes(action)) {
    if (!automated) { input.password = await hidden('Новый пароль'); input.passwordConfirmation = await hidden('Повтор пароля') }
    request.password = password(input.password, input.passwordConfirmation)
  }
  if (action === 'email') {
    request.newEmail = email(automated ? input.newEmail : await ask('Новый email (создается замена учетной записи)'))
    if (request.newEmail === request.email) throw new Error('Emails must differ')
  }
  if (['email', 'remove'].includes(action)) {
    request.confirmEmail = email(automated ? input.confirmEmail : await ask('Подтвердите удаляемый email'))
    if (request.confirmEmail !== request.email) throw new Error('Deletion confirmation does not match')
  }
  const result = await admin(request)
  console.log(JSON.stringify(result, null, 2))
}
export async function atomic(file, content) {
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, content, { mode: 0o600, flag: 'wx' })
  await rename(temporary, file)
}
export async function exists(file) { try { await lstat(file); return true } catch (error) { if (error.code === 'ENOENT') return false; throw error } }
async function install(automated) {
  if (await exists('.starter-install-production.json')) throw new Error('Production installation detected. Use make install-prod to resume; use docker compose for maintenance')
  const automatedInput = automated ? await jsonInput() : undefined
  const stateFile = '.starter-install.json'
  if (await exists(stateFile)) {
    const state = JSON.parse(await readFile(stateFile, 'utf8'))
    if (state.completed) { console.log('Установка уже завершена. Настройки и учетные записи не изменены. Запуск: make up; текущие администраторы: make admin-list.'); return }
  }
  let state = await exists(stateFile) ? JSON.parse(await readFile(stateFile, 'utf8')) : { steps: [] }
  const supplied = automated ? automatedInput : {
    storeName: await ask('Название магазина', 'Мой магазин'),
    siteUrl: await ask('Публичный URL витрины', 'http://localhost:3000'),
    apiUrl: await ask('Публичный URL Medusa', 'http://localhost:9000'),
    adminEmail: await ask('Email первого администратора'),
    password: await hidden('Пароль администратора'),
    passwordConfirmation: await hidden('Повтор пароля'),
  }
  const input = validateInstall(supplied)
  await run(['bash', 'infrastructure/scripts/check-prerequisites.sh'])
  const lock = '.starter-install.lock'
  await mkdir(lock, { mode: 0o700 })
  try {
    let content = await readFile(await exists('.env') ? '.env' : '.env.example', 'utf8')
    const existing = parseEnv(content)
    if (existing.ADMIN_PASSWORD) throw new Error('Legacy ADMIN_PASSWORD exists. Confirm access and remove it manually before using install; no changes made')
    if (!state.steps.includes('configured')) {
      // Refuse to adopt a pre-existing deployment; use its documented upgrade/restore path.
      if (existing.MEDUSA_PUBLISHABLE_KEY) throw new Error('Existing store configuration detected. Use make up/admin-*; install will not reset it')
      content = setEnv(content, { STORE_NAME: input.storeName, NUXT_PUBLIC_SITE_URL: input.siteUrl, MEDUSA_PUBLIC_URL: input.apiUrl, STORE_CORS: input.siteUrl, ADMIN_CORS: `${input.apiUrl},http://localhost:5173`, AUTH_CORS: `${input.siteUrl},${input.apiUrl},http://localhost:5173`, SEED_DEMO_DATA: String(input.demoData) })
      await atomic('.env', content)
      await run(['bash', 'infrastructure/scripts/generate-secrets.sh'])
      state.steps.push('configured'); await atomic(stateFile, JSON.stringify(state))
    }
    await run(['node', 'infrastructure/scripts/validate-env.mjs'])
    const step = async (name, fn) => {
      if (state.steps.includes(name)) return
      await fn(); state.steps.push(name); await atomic(stateFile, JSON.stringify(state))
    }
    await run(['docker', 'compose', 'build', 'medusa', 'storefront'])
    const mailpit = parseEnv(await readFile('.env', 'utf8')).MAILPIT_ENABLED === 'true'
    await run(['docker', 'compose', ...(mailpit ? ['--profile', 'mailpit'] : []), 'up', '-d', '--wait', 'postgres', 'redis', 'meilisearch', ...(mailpit ? ['mailpit'] : [])])
    await step('migrated', () => run(['docker', 'compose', 'run', '--rm', '--no-deps', 'init', 'sh', '/server/infrastructure/scripts/init.sh', 'migrate']))
    // A restored/existing database is never seeded or assigned a new bootstrap account.
    const check = await run(['docker', 'compose', 'exec', '-T', 'postgres', 'sh', '-ec', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc 'SELECT count(*) FROM public."user" WHERE deleted_at IS NULL'`], { capture: true })
    if (Number(check.trim()) > 0 && !state.steps.includes('seeded')) throw new Error('Existing administrators detected. No seed/account changes: use the restore/upgrade procedure')
    await step('seeded', () => run(['docker', 'compose', 'run', '--rm', '--no-deps', 'init', 'sh', '/server/infrastructure/scripts/init.sh', 'seed']))
    await step('administrator', async () => { const result = await admin({ action: 'bootstrap', email: input.adminEmail, password: input.password }); console.log(`Администратор: ${result.email}`) })
    if (parseEnv(await readFile('.env', 'utf8')).URL_REDIRECTS_ENABLED === 'true') await step('redirects', () => run(['docker', 'compose', 'run', '--rm', '--no-deps', 'init', 'pnpm', 'url-redirects:init']))
    await step('search', () => run(['docker', 'compose', 'run', '--rm', '--no-deps', 'init', 'pnpm', 'search:init']))
    await run(['docker', 'compose', 'up', '-d', '--no-deps', '--wait', 'medusa', 'storefront'])
    state.completed = true; await atomic(stateFile, JSON.stringify(state))
    const config = parseEnv(await readFile('.env', 'utf8'))
    const accounts = await admin({ action: 'list' })
    console.log(`Витрина: ${config.NUXT_PUBLIC_SITE_URL}\nAdmin: ${config.MEDUSA_PUBLIC_URL}/app\nАдминистраторы: ${accounts.users.map(user => user.email).join(', ')}`)
  } finally { await rm(lock, { recursive: true }) }
}
export async function main(argv = process.argv.slice(2)) {
  const [action, ...flags] = argv
  if (!['install', 'create', 'list', 'password', 'email', 'remove'].includes(action) || flags.some(flag => flag !== '--non-interactive')) throw new Error('Use install/create/list/password/email/remove [--non-interactive]; credentials only on stdin')
  if (action === 'install') await install(flags.includes('--non-interactive'))
  else await operator(action, flags.includes('--non-interactive'))
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main() } catch (error) { console.error(error.message); process.exitCode = 1 }
}
