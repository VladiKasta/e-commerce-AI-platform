#!/usr/bin/env node
// Online, host-side backup for the current local-file Docker Compose layout.
// No database writes, container lifecycle changes, or npm dependencies.
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { productionLayout, checkMedia } from './production-layout.mjs';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const FILE_DIRS = ['backend/static', 'backend/private', 'storefront/content', 'storefront/public'];
const SERVICES = new Set(['postgres', 'redis', 'meilisearch', 'mailpit', 'medusa', 'storefront', 'init']);
const INFRA = new Set(['postgres', 'redis', 'meilisearch', 'mailpit']);
const PG_AUTH = 'export PGPASSWORD="$POSTGRES_PASSWORD"; ';
const PG_DUMP = PG_AUTH + 'exec pg_dump -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --lock-wait-timeout=5000';
const PG_INFO = PG_AUTH + 'exec psql -X -v ON_ERROR_STOP=1 -At -F "|" -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT current_setting(\'server_version\'), pg_database_size(current_database())"';
// Read only the known queues in the current Medusa installation. Scheduled
// delayed jobs in workflows-jobs/cleaner are intentionally not treated as work.
const QUEUES = ['RedisEventBusService:events-queue', 'bull:medusa-workflows', 'bull:medusa-workflows-jobs', 'bull:workflows-cleaner'];
const QUEUE_CHECK = `local result = {}
for i, q in ipairs(KEYS) do
  local n = redis.call('LLEN', q .. ':wait') + redis.call('LLEN', q .. ':active') + redis.call('LLEN', q .. ':paused') + redis.call('ZCARD', q .. ':prioritized') + redis.call('ZCARD', q .. ':waiting-children')
  if i <= 2 then n = n + redis.call('ZCARD', q .. ':delayed') end
  result[#result + 1] = n
  result[#result + 1] = redis.call('ZCARD', q .. ':failed')
end
return result`;

function check(ok, message) { if (!ok) throw new Error(message); }
export function parseArgs(args, env = process.env) {
  const options = { recipient: env.BACKUP_RECIPIENT || '', out: undefined };
  if (args.length === 1 && args[0] === '--help') return { help: true };
  const seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    check(['--recipient', '--out'].includes(flag) && !seen.has(flag) && args[i + 1] && !args[i + 1].startsWith('--'), 'Usage: node backup.mjs --recipient age1... [--out /path/outside/repo]');
    seen.add(flag);
    options[flag.slice(2)] = args[i + 1];
  }
  check(/^age1[0-9a-z]{58}$/.test(options.recipient), 'Specify an age X25519 PUBLIC recipient: --recipient age1... (not the private key).');
  return options;
}
function inside(parent, child) {
  const r = path.relative(parent, child);
  return r === '' || (!r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r));
}
function envMap(container) {
  return Object.fromEntries((container.Config.Env || []).map(s => {
    const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)];
  }));
}
function validPrivateDir(value = '') {
  return path.posix.resolve('/server/backend', String(value).trim() || 'private') === '/server/backend/private';
}
export function checkLayout(root, config, containers) {
  const production = productionLayout(root, config.services);
  const allowed = production ? new Set([...SERVICES, 'worker', 'proxy']) : SERVICES;
  check(config.services && Object.keys(config.services).every(s => allowed.has(s)), 'Unsupported Compose layout: review extra services before backup.');
  check(config.services.postgres && config.services.redis && config.services.medusa && config.services.storefront, 'Required Compose services are missing.');
  const mediaTargets = ['/server/backend/static', '/server/backend/private'];
  if (!production) {
    const volumes = config.services.medusa.volumes || [];
    check(volumes.some(v => v.type === 'bind' && v.target === '/server/backend' && path.resolve(v.source) === path.join(root, 'backend')), 'Unsupported backend mount.');
    check(!volumes.some(v => mediaTargets.some(t => v.target !== '/server/backend' && (t === v.target || t.startsWith(v.target + '/') || v.target.startsWith(t + '/')))), 'Unsupported separate media mount.');
  }
  for (const c of containers) {
    const s = c.Config.Labels?.['com.docker.compose.service'];
    check(allowed.has(s), 'Unknown container in the Compose project.');
    const oneoff = c.Config.Labels?.['com.docker.compose.oneoff']?.toLowerCase() === 'true';
    check(!oneoff || (!INFRA.has(s) && ['exited', 'created'].includes(c.State.Status)), 'Unexpected active one-off container; finish maintenance commands before backup.');
    if (s === 'init') check(['exited', 'created'].includes(c.State.Status), 'Initialization/migrations are running; finish them before backup.');
  }
  const unique = (s) => {
    const matches = containers.filter(c => c.Config.Labels?.['com.docker.compose.service'] === s);
    check(matches.length === 1, `Expected exactly one ${s} container.`);
    return matches[0];
  };
  const pg = unique('postgres'), redis = unique('redis'), medusa = unique('medusa'), storefront = unique('storefront');
  for (const [service, container] of Object.entries({ postgres: pg, redis, medusa, storefront })) {
    check(container.State.Status === 'running' && !container.State.Paused && !container.State.Restarting, `Keep ${service} running for online backup.`);
  }
  const current = envMap(medusa), pgEnv = envMap(pg), desired = config.services.medusa.environment || {};
  const pgDesired = config.services.postgres.environment || {};
  check(medusa.Config.WorkingDir === '/server/backend' && validPrivateDir(current.FILE_PRIVATE_DIR) && validPrivateDir(desired.FILE_PRIVATE_DIR), 'Custom File Module path or working directory is not supported.');
  if (production) {
    checkMedia(root, medusa.Mounts);
    const worker = unique('worker');
    checkMedia(root, worker.Mounts);
    check(worker.Image === medusa.Image && !storefront.Mounts.length, 'Unexpected live production layout.');
  } else {
    const backend = medusa.Mounts?.find(m => m.Destination === '/server/backend');
    const localBackend = path.join(root, 'backend');
    check(backend?.Type === 'bind' && [localBackend, '/host_mnt' + localBackend].includes(backend.Source), 'Live backend bind mount differs from the project directory.');
    check(!medusa.Mounts.some(m => mediaTargets.some(t => m.Destination !== '/server/backend' && (t === m.Destination || t.startsWith(m.Destination + '/') || m.Destination.startsWith(t + '/')))), 'Live container has an unsupported separate media mount.');
  }
  for (const key of ['DATABASE_URL', 'JWT_SECRET', 'COOKIE_SECRET', 'MEDUSA_PUBLIC_URL', 'FILE_PRIVATE_DIR', 'MEILISEARCH_MASTER_KEY']) {
    check((current[key] || '') === String(desired[key] ?? ''), `Compose configuration differs from the existing Medusa container (${key}); resolve before backup.`);
  }
  for (const key of ['POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']) {
    check(pgEnv[key] && pgEnv[key] === String(pgDesired[key] ?? ''), `Compose configuration differs from the existing PostgreSQL container (${key}); resolve before backup.`);
  }
  let db;
  try { db = new URL(current.DATABASE_URL); } catch { throw new Error('Unsupported database URL.'); }
  check(['postgres:', 'postgresql:'].includes(db.protocol) && db.hostname === 'postgres' && ['', '5432'].includes(db.port) && db.pathname === '/' + pgEnv.POSTGRES_DB, 'Only the current local Compose PostgreSQL database is supported.');
  return { database: pgEnv.POSTGRES_DB, postgresImage: pg.Config.Image, medusaImage: medusa.Config.Image };
}
export function checkQueues(raw) {
  const values = raw.trim().split(/\s+/);
  check(values.length === QUEUES.length * 2 && values.every(v => /^\d+$/.test(v) && Number.isSafeInteger(Number(v))), 'Cannot read Redis queue state.');
  return QUEUES.map((name, i) => ({ name, pending: Number(values[i * 2]), failed: Number(values[i * 2 + 1]) }));
}
function warnQueues(snapshot, phase) {
  for (const q of snapshot) {
    if (q.pending || q.failed) console.warn(`WARNING (${phase}): ${q.name}: pending=${q.pending}, failed=${q.failed}. Redis is not backed up; review workflows after restore.`);
  }
}
// Best-effort detection of concurrent changes, not a filesystem snapshot.
// Compare sorted path + stat metadata across the DB dump and file archive.
// ctime catches normal edits even when an application preserves mtime.
export async function scanInputs(root, inputs) {
  const hash = createHash('sha256');
  let bytes = 0n;
  async function visit(relative) {
    const file = path.join(root, relative);
    const st = await fs.lstat(file, { bigint: true });
    check(!st.isSymbolicLink() && (st.isDirectory() || st.isFile()), 'Unsupported symbolic link or special file in backup inputs.');
    if (st.isFile()) { check(st.nlink === 1n, 'Hard-linked backup input is unsupported.'); bytes += st.size; }
    hash.update(JSON.stringify([relative, st.isDirectory(), ...[st.dev, st.ino, st.mode, st.size, st.mtimeNs, st.ctimeNs].map(String)]) + '\n');
    if (st.isDirectory()) {
      for (const name of (await fs.readdir(file)).sort()) await visit(path.join(relative, name));
    }
  }
  for (const relative of inputs) await visit(relative);
  return { bytes, fingerprint: hash.digest('hex') };
}
async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function result(child, label) {
  return new Promise((resolve, reject) => {
    let failed = false;
    child.on('error', () => { failed = true; });
    child.on('close', code => failed || code !== 0 ? reject(new Error(`${label} failed; no backup published.`)) : resolve());
  });
}
async function run(label, program, args, opts) {
  try { return (await exec(program, args, { ...opts, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })).stdout.trim(); }
  catch { throw new Error(`${label} failed; no backup published.`); }
}
async function toFile(label, program, args, file, opts) {
  const fd = await fs.open(file, 'wx', 0o600);
  try { await result(spawn(program, args, { ...opts, stdio: ['ignore', fd.fd, 'ignore'] }), label); }
  finally { await fd.close(); }
}
async function fromFile(label, program, args, file, opts) {
  const fd = await fs.open(file, 'r');
  try { await result(spawn(program, args, { ...opts, stdio: [fd.fd, 'ignore', 'ignore'] }), label); }
  finally { await fd.close(); }
}
async function encrypt(stage, partial, recipient, opts) {
  const fd = await fs.open(partial, 'wx', 0o600);
  try {
    const tar = spawn('tar', ['-czf', '-', '-C', stage, '.'], { ...opts, stdio: ['ignore', 'pipe', 'ignore'] });
    const tarDone = result(tar, 'Archive creation');
    const age = spawn('age', ['-r', recipient], { ...opts, stdio: ['pipe', fd.fd, 'ignore'] });
    const ageDone = result(age, 'Encryption');
    const outcomes = await Promise.allSettled([tarDone, ageDone, pipeline(tar.stdout, age.stdin)]);
    check(outcomes.every(x => x.status === 'fulfilled'), 'Archive or encryption failed; no backup published.');
    await fd.sync();
  } finally { await fd.close(); }
}
const RESTORE = `# Restore (format 1)\n\nRestore ONLY into a separate empty environment first. Never restore over the running shop. This is an online logical PostgreSQL snapshot plus separately archived files, not a single atomic snapshot of all services. Review manifest.json for queue snapshots and limitations. Orders committed after the database snapshot are not in the archive.\n\n1. Keep the matching source revision/release and private age identity separately. This archive is not the application source. Inspect manifest.json and checksums.sha256 after decrypting and extracting your own trusted archive into a new private directory. Verify every checksum before proceeding.\n2. Use the same PostgreSQL major version and compatible application/source revision. Provision a fresh empty database and the least-privilege application owner using the matching Compose configuration; preserve/replace secrets deliberately. Do not start Medusa, workers or run seed.\n3. Restore database/medusa.dump with pg_restore --exit-on-error --single-transaction --no-owner --no-acl, connected to the EMPTY target database as the intended application owner. Do not use --clean or --create against an existing shop. Recreate any intentional custom grants/roles separately.\n4. Review the paths in storage/files.tar.gz; extract ONLY the listed backend/static, backend/private, storefront/content, storefront/public paths into the matching source layout. Never extract an untrusted archive; preserve file IDs and the private/public separation. Apply configuration from configuration/ deliberately; review domain/URL changes and secrets. External image URLs/S3 contents are not downloaded or included.\n5. Redis queues/cache and Meilisearch data are intentionally excluded. Start with fresh Redis and Meilisearch. Before enabling jobs or public access, reconcile pending workflows, payments, reservations and notifications to avoid replay of external effects. Disable outbound delivery during restore testing. Start the compatible app without demo seed; rebuild the search index using the project's search-init/reindex procedure, verify catalog, customers, orders, stock, CMS, SEO, media and authentication. Restore acceptance requires a real rehearsal.\n`;

export async function createBackup(projectRoot, options, signal) {
  const root = await fs.realpath(projectRoot);
  const opts = { cwd: root, signal, env: { ...process.env, LC_ALL: 'C' } };
  const compose = ['compose', '--project-directory', root, '--env-file', path.join(root, '.env'), '-f', path.join(root, 'docker-compose.yml')];
  const docker = (label, args) => run(label, 'docker', [...compose, ...args], opts);
  // The host-side media snapshot is valid only for a local Docker daemon.
  const host = (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST) || JSON.parse(await run('Docker context inspection', 'docker', ['context', 'inspect'], opts))[0]?.Endpoints?.docker?.Host;
  check(typeof host === 'string' && host.startsWith('unix://'), 'Only local Docker (Unix socket) is supported.');
  await run('age availability', 'age', ['--version'], opts);
  await run('tar availability', 'tar', ['--version'], opts);
  const config = JSON.parse(await docker('Compose configuration', ['config', '--format', 'json']));
  const ids = (await docker('Container listing', ['ps', '-a', '-q'])).split(/\s+/).filter(Boolean);
  check(ids.length > 0 && ids.every(x => /^[0-9a-f]{12,64}$/.test(x)), 'Cannot identify existing Compose containers.');
  const containers = JSON.parse(await run('Container inspection', 'docker', ['inspect', ...ids], opts));
  const layout = checkLayout(root, config, containers);
  const queueCheck = async () => checkQueues(await docker('Redis queue inspection', ['exec', '-T', 'redis', 'redis-cli', '--raw', 'EVAL_RO', QUEUE_CHECK, String(QUEUES.length), ...QUEUES]));
  const queuesBefore = await queueCheck();
  warnQueues(queuesBefore, "before");
  const info = await docker('PostgreSQL information', ['exec', '-T', 'postgres', 'sh', '-ec', PG_INFO]);
  const [pgVersion, pgBytes] = info.split('|');
  check(pgVersion && /^\d+$/.test(pgBytes || ''), 'Cannot determine PostgreSQL version/size.');
  let inputBytes = BigInt(pgBytes);
  const configFiles = ['.env', '.env.example', 'docker-compose.yml'];
  const inputs = [...FILE_DIRS, ...configFiles];
  inputBytes += (await scanInputs(root, inputs)).bytes;
  const requested = path.resolve(root, options.out || path.join(path.dirname(root), path.basename(root) + '-backups'));
  check(!inside(root, requested), 'Backup destination must be outside the repository.');
  await fs.mkdir(requested, { recursive: true, mode: 0o700 });
  const out = await fs.realpath(requested);
  check(!inside(root, out), 'Backup destination resolves inside the repository.');
  const outStat = await fs.stat(out);
  check(outStat.isDirectory() && (outStat.mode & 0o077) === 0, 'Backup destination must be a private directory (chmod 700).');
  const free = await fs.statfs(out, { bigint: true });
  check(free.bavail * free.bsize >= inputBytes * 2n + 128n * 1024n * 1024n, 'Insufficient estimated free space for staging and encrypted archive.');
  const lock = root + '.backup.lock';
  try { await fs.mkdir(lock, { mode: 0o700 }); }
  catch { throw new Error('Backup lock exists or cannot be created. Check for a running backup; never remove a live lock.'); }
  let stage, partial, digest, published = false;
  const id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
  const final = path.join(out, `shop-${id}.tar.gz.age`);
  try {
    stage = await fs.mkdtemp(path.join(out, '.stage-'));
    for (const dir of ['database', 'storage', 'configuration']) await fs.mkdir(path.join(stage, dir), { mode: 0o700 });
    partial = final + '.partial';
    const dump = path.join(stage, 'database/medusa.dump');
    console.log('Online backup: shop remains running. Avoid media/config changes, imports and migrations.');
    const before = await scanInputs(root, inputs);
    const dumpStartedAt = new Date().toISOString();
    console.log('1/4 PostgreSQL dump...');
    await toFile('pg_dump', 'docker', [...compose, 'exec', '-T', 'postgres', 'sh', '-ec', PG_DUMP], dump, opts);
    const dumpCompletedAt = new Date().toISOString();
    check((await fs.stat(dump)).size > 5, 'Empty PostgreSQL dump.');
    await fromFile('pg_restore --list', 'docker', [...compose, 'exec', '-T', 'postgres', 'pg_restore', '--list'], dump, opts);
    console.log('2/4 Files and configuration...');
    const files = path.join(stage, 'storage/files.tar.gz');
    await toFile('File archive', 'tar', ['-czf', '-', '-C', root, ...FILE_DIRS], files, opts);
    // Listing checks tar structure, not a restored application.
    await fromFile('File archive listing', 'tar', ['-tzf', '-'], files, opts);
    for (const f of configFiles) {
      const target = path.join(stage, 'configuration', f);
      await fs.copyFile(path.join(root, f), target);
      await fs.chmod(target, 0o600);
    }
    // Preserve effective Compose settings as reference, not a portable Compose file.
    await fs.writeFile(path.join(stage, 'configuration/compose.resolved.json'), JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
    let commit = null, dirty = null;
    try {
      commit = await run('Git revision', 'git', ['rev-parse', 'HEAD'], opts);
      dirty = Boolean(await run('Git status', 'git', ['status', '--porcelain'], opts));
    } catch { /* A source release may not be a Git checkout. */ }
    const pkg = async f => JSON.parse(await fs.readFile(path.join(root, f), 'utf8'));
    const after = await scanInputs(root, inputs);
    check(before.fingerprint === after.fingerprint, 'Media or configuration changed during backup; retry when those files are stable. Shop remains running.');
    // Validate the effective configuration and container set again, without lifecycle actions.
    const endConfig = JSON.parse(await docker('Compose configuration', ['config', '--format', 'json']));
    check(JSON.stringify(endConfig) === JSON.stringify(config), 'Compose configuration changed during backup; retry.');
    const endIds = (await docker('Container listing', ['ps', '-a', '-q'])).split(/\s+/).filter(Boolean);
    check(endIds.length === ids.length && endIds.every(x => ids.includes(x)), 'Container set changed during backup.');
    const endContainers = JSON.parse(await run('Container inspection', 'docker', ['inspect', ...endIds], opts));
    checkLayout(root, config, endContainers);
    for (const c of containers) {
      const end = endContainers.find(x => x.Id === c.Id);
      check(end && end.State.StartedAt === c.State.StartedAt, 'A container restarted during backup; retry.');
    }
    const queuesAfter = await queueCheck();
    warnQueues(queuesAfter, 'after');
    const manifest = { format: 1, id, createdAt: new Date().toISOString(), source: { commit, dirty, starterKit: (await pkg('package.json')).version, medusa: (await pkg('backend/package.json')).dependencies['@medusajs/medusa'], nuxt: (await pkg('storefront/package.json')).dependencies.nuxt, hostNode: process.version }, ...layout, postgresVersion: pgVersion, mode: 'online', dumpStartedAt, dumpCompletedAt, consistency: 'consistent PostgreSQL snapshot; separately copied files; metadata stability checked, not atomic across services', queueSnapshots: { before: queuesBefore, after: queuesAfter }, fileChangeCheck: 'path/stat metadata unchanged between scans; not proof of atomic consistency', fileDirectories: FILE_DIRS, includes: ['database/medusa.dump', 'storage/files.tar.gz', ...configFiles.map(f => 'configuration/' + f), 'configuration/compose.resolved.json'], excludes: ['source code', 'PostgreSQL global roles', 'Redis', 'Meilisearch', 'external image files', 'Docker images', 'logs', 'node_modules'], searchRebuildRequired: true, validation: 'pg_restore --list, tar listing; full restore not tested by this command' };
    await fs.writeFile(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    await fs.writeFile(path.join(stage, 'RESTORE.md'), RESTORE, { mode: 0o600 });
    const checksums = [];
    for (const f of [...manifest.includes, 'manifest.json', 'RESTORE.md']) checksums.push(`${await sha256(path.join(stage, f))}  ${f}`);
    await fs.writeFile(path.join(stage, 'checksums.sha256'), checksums.join('\n') + '\n', { mode: 0o600 });
    console.log('3/4 Encrypting archive...');
    await encrypt(stage, partial, options.recipient, opts);
    check(!signal?.aborted, 'Backup interrupted.');
    check((await fs.stat(partial)).size > 0, 'Empty encrypted archive.');
    digest = await sha256(partial);
    check(!signal?.aborted, 'Backup interrupted.');
    // Atomic no-overwrite publication, on the same filesystem.
    await fs.link(partial, final);
    published = true;
  } finally {
    // An uncatchable crash can leave a private stage and stale lock; see docs.
    try {
      try { if (partial) await fs.rm(partial, { force: true }); }
      finally { try { if (stage) await fs.rm(stage, { recursive: true, force: true }); } finally { await fs.rmdir(lock); } }
    } catch {
      throw new Error(`${published ? 'Encrypted archive published at ' + final + '. ' : ''}Backup cleanup failed; inspect private staging directory ${stage || out} and lock ${lock}.`);
    }
  }
  console.log('4/4 Backup created:', final);
  console.log('SHA-256 (encrypted file):', digest);
  console.log('Keep the archive and age private key separately. Restore rehearsal is still required.');
  return final;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  process.umask(0o077);
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) console.log('node infrastructure/scripts/backup.mjs --recipient age1... [--out /private/path/outside/repo]\nOnline backup; keep shop running. Requires local Docker Compose, age, tar, Node.js. Avoid concurrent media changes, imports and migrations.');
    else await createBackup(fileURLToPath(new URL('../..', import.meta.url)), options, controller.signal);
  } catch (error) {
    // Do not print raw process stderr/stack or config objects, which may contain secrets.
    const message = error?.code ? `Operation failed (${error.code}); check prerequisites, permissions and disk space.` : error instanceof SyntaxError ? 'Cannot parse configuration or Docker response.' : error.message;
    console.error(controller.signal.aborted ? 'Backup interrupted.' : message);
    process.exitCode = controller.signal.aborted ? 130 : 1;
  } finally {
    process.removeListener('SIGINT', abort);
    process.removeListener('SIGTERM', abort);
  }
}
