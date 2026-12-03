import { Readable } from 'node:stream'
import type { AuthenticatedMedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { z } from '@medusajs/framework/zod'

const archive = z.string().regex(/^shop-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9]{8}\.tar\.gz\.age$/)
const job = z.object({ id: z.string().uuid(), state: z.enum(['running', 'completed', 'failed', 'unknown']), stage: z.number().int().min(0).max(4), started_at: z.string(), finished_at: z.string().optional(), archive: archive.optional(), archive_available: z.boolean().optional(), sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(), error: z.enum(['interrupted_check_cli_lock', 'backup_failed_check_operator_logs']).optional() }).strict()
const status = z.object({ jobs: z.array(job).max(20), archives: z.array(z.object({ id: archive, name: archive, size: z.number().nonnegative(), created_at: z.string() }).strict()).max(20), count: z.number().int().nonnegative(), busy: z.boolean() }).strict()
export class BackupAccessError extends Error { constructor(readonly status: number, message: string) { super(message) } }
export function backupAccess(actorId: string | undefined, origin?: string, mutation = false, config = process.env) {
  if (config.BACKUP_ADMIN_ENABLED !== 'true') throw new BackupAccessError(503, 'Резервное копирование через Admin не настроено')
  const allowed = (config.BACKUP_ADMIN_USER_IDS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  if (!actorId || !allowed.includes(actorId)) throw new BackupAccessError(403, 'Резервные копии доступны только назначенным операторам')
  if (mutation && (!origin || !(config.ADMIN_CORS ?? '').split(',').map(value => value.trim()).includes(origin))) throw new BackupAccessError(403, 'Недопустимый источник запроса')
  try {
    const url = new URL(config.BACKUP_RUNNER_URL ?? '')
    if (url.protocol !== 'http:' || !['host.docker.internal', '127.0.0.1', 'localhost'].includes(url.hostname) || !url.port || url.pathname !== '/' || url.search || url.hash || url.username || url.password || !/^[a-zA-Z0-9_-]{43,}$/.test(config.BACKUP_RUNNER_TOKEN ?? '')) throw new BackupAccessError(503, 'Исполнитель резервного копирования не настроен')
    return { url: url.origin, token: config.BACKUP_RUNNER_TOKEN! }
  } catch { throw new BackupAccessError(503, 'Исполнитель резервного копирования не настроен') }
}
async function handle(req: AuthenticatedMedusaRequest, res: MedusaResponse, operation: 'list' | 'start' | 'job' | 'download') {
  try {
    const config = backupAccess(req.auth_context?.actor_id, req.get('origin'), operation === 'start')
    if (Object.keys(req.query).length) throw new BackupAccessError(400, 'Неизвестные параметры')
    let target = '/status', body: { id: string } | undefined
    if (operation === 'start') {
      if (!req.is('application/json') || !z.object({}).strict().safeParse(req.body).success) throw new BackupAccessError(400, 'Ожидается пустой JSON объект')
      const id = z.string().uuid().safeParse(req.get('idempotency-key'))
      if (!id.success) throw new BackupAccessError(400, 'Требуется Idempotency-Key UUID')
      target = '/jobs'; body = { id: id.data }
    }
    if (operation === 'job') {
      const id = z.string().uuid().safeParse(req.params.id); if (!id.success) throw new BackupAccessError(400, 'Некорректный ID операции')
      target = `/jobs/${id.data}`
    }
    if (operation === 'download') {
      const id = archive.safeParse(req.params.id); if (!id.success) throw new BackupAccessError(400, 'Некорректный ID копии')
      target = `/archives/${id.data}`
    }
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5000)
    let upstream: Response
    try { upstream = await fetch(config.url + target, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${config.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: controller.signal, redirect: 'error' }) }
    catch { throw new BackupAccessError(503, 'Исполнитель резервного копирования недоступен') }
    finally { clearTimeout(timer) }
    if (!upstream.ok) { await upstream.body?.cancel(); throw new BackupAccessError(upstream.status === 409 ? 409 : upstream.status === 404 ? 404 : 503, upstream.status === 409 ? 'Копирование уже выполняется или требует проверки блокировки CLI' : upstream.status === 404 ? 'Копия или операция не найдена' : 'Исполнитель резервного копирования недоступен') }
    res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff')
    if (operation === 'download') {
      if (!upstream.body) throw new BackupAccessError(503, 'Архив недоступен')
      res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Disposition', `attachment; filename="${req.params.id}"`)
      const length = upstream.headers.get('content-length'); if (length && /^\d+$/.test(length)) res.setHeader('Content-Length', length)
      const stream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]); stream.on('error', () => res.destroy()); res.on('close', () => { controller.abort(); stream.destroy() }); stream.pipe(res); return
    }
    const parsed: unknown = await upstream.json()
    const value = operation === 'list' ? status.parse(parsed) : z.object({ job }).strict().parse(parsed)
    res.status(upstream.status).json(value)
  } catch (error) {
    if (res.headersSent) { res.destroy(); return }
    res.status(error instanceof BackupAccessError ? error.status : 503).json({ message: error instanceof BackupAccessError ? error.message : 'Не удалось прочитать состояние резервного копирования' })
  }
}
export const list = (req: AuthenticatedMedusaRequest, res: MedusaResponse) => handle(req, res, 'list')
export const start = (req: AuthenticatedMedusaRequest, res: MedusaResponse) => handle(req, res, 'start')
export const getJob = (req: AuthenticatedMedusaRequest, res: MedusaResponse) => handle(req, res, 'job')
export const download = (req: AuthenticatedMedusaRequest, res: MedusaResponse) => handle(req, res, 'download')
