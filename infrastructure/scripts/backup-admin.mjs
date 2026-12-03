#!/usr/bin/env node
// Narrow host-side adapter: the existing CLI remains the only backup engine.
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { constants, createReadStream } from 'node:fs';
import { timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

export const archivePattern = /^shop-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9]{8}\.tar\.gz\.age$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const json = (res, status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); };
const authenticated = (header, token) => {
  const expected = Buffer.from(`Bearer ${token}`), received = Buffer.from(header ?? '');
  return received.length === expected.length && timingSafeEqual(received, expected);
};
async function readFile(file) { const fd = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW); try { if (!(await fd.stat()).isFile()) throw new Error('not_file'); return await fd.readFile('utf8'); } finally { await fd.close(); } }
async function digest(file) { const hash = createHash('sha256'); for await (const chunk of createReadStream(file)) hash.update(chunk); return hash.digest('hex'); }
export function backupCommand(root, recipient) {
  return { executable: process.execPath, args: [path.join(root, 'infrastructure/scripts/backup.mjs'), '--recipient', recipient], cwd: root, shell: false };
}
async function launch(root, recipient, env, progress) {
  const command = backupCommand(root, recipient);
  const child = spawn(command.executable, command.args, { cwd: command.cwd, shell: command.shell, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', chunk => {
    output = (output + chunk.toString()).slice(-65536);
    const stages = [...output.matchAll(/([1-4])\/4 /g)]; if (stages.length) progress(Number(stages.at(-1)[1]));
  });
  // Drain stderr, but never expose raw command errors/configuration to HTTP clients.
  child.stderr.resume();
  await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', code => code === 0 ? resolve() : reject(new Error('cli_failed'))); });
  const found = output.match(/4\/4 Backup created: (.+)/);
  if (!found) throw new Error('missing_archive');
  return path.basename(found[1].trim());
}
export async function createBackupAdmin({ root, token, recipient, env = process.env, run = launch }) {
  root = await fs.realpath(root);
  if (!/^[a-zA-Z0-9_-]{43,}$/.test(token) || !/^age1[0-9a-z]{58}$/.test(recipient)) throw new Error('Invalid runner configuration');
  const out = path.join(path.dirname(root), `${path.basename(root)}-backups`), state = path.join(out, '.admin-state');
  await fs.mkdir(out, { recursive: true, mode: 0o700 });
  if ((await fs.lstat(out)).isSymbolicLink() || ((await fs.stat(out)).mode & 0o077)) throw new Error('Backup directory must be private');
  await fs.mkdir(state, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  if ((await fs.lstat(state)).isSymbolicLink() || ((await fs.stat(state)).mode & 0o077)) throw new Error('State directory must be private');
  const save = async job => { const temp = path.join(state, `.${randomUUID()}.tmp`); await fs.writeFile(temp, JSON.stringify(job), { mode: 0o600, flag: 'wx' }); await fs.rename(temp, path.join(state, `${job.id}.json`)); };
  const jobs = async () => {
    const result = [];
    for (const name of await fs.readdir(state)) if (uuid.test(name.replace(/\.json$/, '')) && name.endsWith('.json')) {
      const job = JSON.parse(await readFile(path.join(state, name))); result.push(job);
    }
    return result.sort((a, b) => b.started_at.localeCompare(a.started_at));
  };
  for (const job of await jobs()) if (job.state === 'running') await save({ ...job, state: 'unknown', error: 'interrupted_check_cli_lock' });
  const archives = async () => {
    const result = [];
    for (const name of await fs.readdir(out)) if (archivePattern.test(name)) { const st = await fs.lstat(path.join(out, name)); if (st.isFile() && !st.isSymbolicLink()) result.push({ id: name, name, size: st.size, created_at: st.mtime.toISOString() }); }
    return result.sort((a, b) => b.name.localeCompare(a.name));
  };
  let active = null;
  // Completion is historical; file availability is computed on every read.
  const describeJob = async (job, files) => {
    const current = active?.id === job.id ? active : job;
    if (current.state !== 'completed') return current;
    const existing = files ?? await archives();
    return { ...current, archive_available: existing.some(file => file.id === current.archive) };
  };
  const lockExists = async () => { try { await fs.lstat(`${root}.backup.lock`); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } };
  const execute = async job => {
    try {
      const name = await run(root, recipient, env, stage => { job.stage = stage; });
      if (!archivePattern.test(name)) throw new Error('invalid_result');
      const file = path.join(out, name), st = await fs.lstat(file);
      if (!st.isFile() || st.isSymbolicLink() || !st.size) throw new Error('invalid_result');
      job.archive = name; job.sha256 = await digest(file); job.state = 'completed'; job.finished_at = new Date().toISOString();
    } catch { job.state = 'failed'; job.error = 'backup_failed_check_operator_logs'; job.finished_at = new Date().toISOString(); }
    finally { try { await save(job); } finally { active = null; } }
  };
  const server = http.createServer(async (req, res) => {
    try {
      if (!authenticated(req.headers.authorization, token)) return json(res, 401, { error: 'unauthorized' });
      if (req.headers.origin) return json(res, 403, { error: 'browser_access_forbidden' });
      const url = new URL(req.url, 'http://localhost');
      if (url.search) return json(res, 400, { error: 'invalid_query' });
      if (req.method === 'GET' && url.pathname === '/status') {
        const all = await archives(); return json(res, 200, { jobs: await Promise.all((await jobs()).slice(0, 20).map(job => describeJob(job, all))), archives: all.slice(0, 20), count: all.length, busy: Boolean(active) || (await jobs()).some(job => ['unknown', 'running'].includes(job.state)) || await lockExists() });
      }
      if (req.method === 'GET' && url.pathname.startsWith('/jobs/')) {
        const id = url.pathname.slice(6); if (!uuid.test(id)) return json(res, 400, { error: 'invalid_id' });
        const job = (await jobs()).find(item => item.id === id); return json(res, job ? 200 : 404, job ? { job: await describeJob(job) } : { error: 'not_found' });
      }
      if (req.method === 'POST' && url.pathname === '/jobs') {
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') return json(res, 415, { error: 'json_required' });
        let body = ''; for await (const chunk of req) { body += chunk.toString(); if (Buffer.byteLength(body) > 1024) return json(res, 413, { error: 'body_too_large' }); }
        let input; try { input = JSON.parse(body); } catch { return json(res, 400, { error: 'invalid_body' }); }
        if (!input || Object.keys(input).length !== 1 || typeof input.id !== 'string' || !uuid.test(input.id)) return json(res, 400, { error: 'invalid_body' });
        const history = await jobs();
        const previous = history.find(item => item.id === input.id);
        if (previous) return json(res, 200, { job: await describeJob(previous) });
        // Synchronous reservation precedes every await: concurrent HTTP starts cannot both win.
        if (active?.id === input.id) return json(res, 200, { job: active });
        if (active || history.some(item => ['unknown', 'running'].includes(item.state))) return json(res, 409, { error: 'backup_busy' });
        const job = { id: input.id, state: 'running', stage: 0, started_at: new Date().toISOString() }; active = job;
        try {
          if (await lockExists()) { active = null; return json(res, 409, { error: 'cli_lock_exists' }); }
          await save(job);
        } catch { active = null; throw new Error('state_unavailable'); }
        json(res, 202, { job }); void execute(job).catch(() => { /* Status storage failure is not returned as success. */ }); return;
      }
      if (req.method === 'GET' && url.pathname.startsWith('/archives/')) {
        const name = url.pathname.slice(10); if (!archivePattern.test(name)) return json(res, 400, { error: 'invalid_archive' });
        let fd; try { fd = await fs.open(path.join(out, name), constants.O_RDONLY | constants.O_NOFOLLOW); } catch { return json(res, 404, { error: 'not_found' }); }
        const st = await fd.stat(); if (!st.isFile()) { await fd.close(); return json(res, 404, { error: 'not_found' }); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        const stream = fd.createReadStream(); stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res); return;
      }
      json(res, 404, { error: 'not_found' });
    } catch { if (!res.headersSent) json(res, 500, { error: 'runner_unavailable' }); else res.destroy(); }
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000;
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.umask(0o077);
    const root = await fs.realpath(process.argv[2] ?? fileURLToPath(new URL('../..', import.meta.url)));
    const config = parseEnv(await fs.readFile(path.join(root, '.env'), 'utf8'));
    const url = new URL(config.BACKUP_RUNNER_URL);
    if (url.protocol !== 'http:' || !['host.docker.internal', '127.0.0.1', 'localhost'].includes(url.hostname) || !url.port || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('Invalid runner URL');
    const server = await createBackupAdmin({ root, token: config.BACKUP_RUNNER_TOKEN, recipient: config.BACKUP_RECIPIENT, env: { ...process.env, ...config } });
    server.on('error', () => { console.error('Backup runner listener unavailable'); process.exitCode = 1; });
    server.listen(Number(url.port), '127.0.0.1', () => console.log('Backup runner listening on private host loopback'));
  } catch { console.error('Backup runner configuration unavailable; inspect root .env and private directory permissions'); process.exitCode = 1; }
}
