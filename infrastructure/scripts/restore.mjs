#!/usr/bin/env node
// Host-side restore of the existing format-1 backup; never merges/replaces a DB.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { productionLayout } from './production-layout.mjs';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { parseEnv } from './operator.mjs';

const exec = promisify(execFile);
const TREES = ['backend/static', 'backend/private', 'storefront/content', 'storefront/public'];
const PG = 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec ';
const PSQL = PG + 'psql -X -v ON_ERROR_STOP=1 -At -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"';
const EMPTY = "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";
const check = (condition, message) => { if (!condition) throw new Error(message); };
export function parseRestoreArgs(args) {
  const options = {};
  if (args.length === 1 && args[0] === '--help') return { help: true };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    check(['--archive', '--identity'].includes(flag) && !options[flag.slice(2)] && args[i + 1] && !args[i + 1].startsWith('--'), 'Usage: make restore (or node restore.mjs --archive PATH --identity PATH)');
    options[flag.slice(2)] = path.resolve(args[i + 1]);
  }
  return options;
}
export function checkEmptyDatabase(raw) { check(raw.trim() === '0', 'Refusing restore: target database is not empty. No --clean or automatic replacement is supported.'); }
export function checkFreshRedis(raw) { check(raw.trim() === '0', 'Refusing restore: Redis is not empty. Use a separate fresh environment; do not delete live queues.'); }
export function checkRestoreLayout(root, config) {
  const services = config.services || {};
  check(config.name && /^[a-z0-9][a-z0-9_-]*$/.test(config.name), 'Cannot identify Compose project.');
  const production = productionLayout(root, services);
  check(Object.keys(services).every(s => (production && ['worker', 'proxy'].includes(s)) || ['postgres', 'redis', 'meilisearch', 'medusa', 'storefront', 'init', 'mailpit'].includes(s)), 'Unsupported extra Compose services.');
  if (!production) for (const [service, directory] of [['medusa', 'backend'], ['storefront', 'storefront']]) {
    const volumes = services[service]?.volumes || [], target = '/server/' + directory;
    check((!services[service]?.working_dir || services[service].working_dir === target) && volumes.some(v => v.type === 'bind' && v.target === target && path.resolve(v.source) === path.join(root, directory)), 'Unsupported application mount/working directory.');
    check(!volumes.some(v => v.target !== target && TREES.filter(t => t.startsWith(directory + '/')).some(t => ('/server/' + t).startsWith(v.target + '/') || v.target.startsWith('/server/' + t))), 'Separate storage mounts are unsupported.');
  }
  const pg = services.postgres?.environment, env = services.medusa?.environment;
  check(pg?.POSTGRES_DB && pg.POSTGRES_USER && pg.POSTGRES_PASSWORD && services.redis && services.meilisearch, 'Missing local infrastructure configuration.');
  const url = new URL(env?.DATABASE_URL);
  check(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname === 'postgres' && ['', '5432'].includes(url.port) && decodeURIComponent(url.pathname.slice(1)) === pg.POSTGRES_DB && decodeURIComponent(url.username) === pg.POSTGRES_USER && decodeURIComponent(url.password) === pg.POSTGRES_PASSWORD, 'Only the configured local PostgreSQL is supported.');
  const internal = new URL(services.storefront?.environment?.NUXT_MEDUSA_URL);
  check(internal.protocol === 'http:' && internal.hostname === 'medusa' && (internal.port || '80') === String(env.PORT || '9000') && internal.pathname === '/', 'Storefront internal API URL must match the local Medusa port.');
  check(!env.FILE_PRIVATE_DIR || path.posix.resolve('/server/backend', env.FILE_PRIVATE_DIR) === '/server/backend/private', 'Unsupported private storage path.');
}
async function plainFile(file) {
  const st = await fs.lstat(file);
  check(st.isFile() && !st.isSymbolicLink(), 'Expected a regular local file.');
}
async function localTree(root, relative) {
  let current = root;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    try { const s = await fs.lstat(current); check(s.isDirectory() && !s.isSymbolicLink(), 'Storage path must be a real directory, without symlink parents.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
async function prompt(question, fallback = '', signal) {
  check(process.stdin.isTTY, 'Interactive terminal required; confirmation cannot be bypassed.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question + (fallback ? ` [${fallback}]` : '') + ': ', { signal })).trim() || fallback; }
  finally { rl.close(); }
}
export async function restore(root, options, ask = prompt, signal) {
  root = await fs.realpath(root);
  const commandOptions = { cwd: root, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 8 * 1024 * 1024, signal };
  // Child output may contain credentials, SQL data or tokens. Never forward it.
  const run = async (label, program, args) => {
    try { return (await exec(program, args, commandOptions)).stdout.trim(); }
    catch { throw new Error(`${label} failed; subprocess output suppressed to protect secrets.`); }
  };
  const base = ['compose', '--project-directory', root, '--env-file', path.join(root, '.env'), '-f', path.join(root, 'docker-compose.yml')];
  const docker = (label, args) => run(label, 'docker', [...base, ...args]);
  const inputFile = async (label, args, file, output = false) => {
    const fd = await fs.open(file, output ? 'wx' : 'r', 0o600);
    try {
      await new Promise((resolve, reject) => {
        const child = spawn('docker', [...base, ...args], { ...commandOptions, stdio: output ? ['ignore', fd.fd, 'ignore'] : [fd.fd, 'ignore', 'ignore'] });
        child.on('error', () => reject(new Error(label + ' failed.')));
        child.on('close', code => code === 0 ? resolve() : reject(new Error(label + ' failed.')));
      });
    } finally { await fd.close(); }
  };
  const host = (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST) || JSON.parse(await run('Docker context', 'docker', ['context', 'inspect']))[0]?.Endpoints?.docker?.Host;
  check(typeof host === 'string' && host.startsWith('unix://'), 'Only local Docker via Unix socket is supported.');
  const config = JSON.parse(await docker('Compose config', ['config', '--format', 'json']));
  checkRestoreLayout(root, config);
  for (const [service, expected] of [['medusa', '/server/backend'], ['storefront', '/server/storefront']]) {
    const imageName = config.services[service].image || `${config.name}-${service}`;
    const images = JSON.parse(await run('Local image inspection', 'docker', ['image', 'inspect', imageName]));
    check((config.services[service].working_dir || images[0]?.Config.WorkingDir) === expected, 'Matching local image required; build it before restore.');
  }
  const inspectProject = async () => {
    const ids = (await docker('Container lookup', ['ps', '-a', '-q'])).split(/\s+/).filter(Boolean);
    if (!ids.length) return;
    check(ids.every(id => /^[a-f0-9]{12,64}$/.test(id)), 'Invalid container identity.');
    const containers = JSON.parse(await run('Container inspection', 'docker', ['inspect', ...ids]));
    for (const c of containers) {
      const service = c.Config.Labels?.['com.docker.compose.service'];
      check(c.Config.Labels?.['com.docker.compose.project.working_dir'] === root, 'Compose project belongs to a different directory.');
      const active = !['exited', 'created', 'dead'].includes(c.State.Status);
      check(!active || !['worker', 'proxy'].includes(service), 'Stop worker and proxy before restore.');
      check(!(active && (service === 'init' || c.Config.Labels?.['com.docker.compose.oneoff']?.toLowerCase() === 'true')), 'Active maintenance/init container detected. Finish it before restore.');
      if (service === 'postgres') {
        const actual = Object.fromEntries(c.Config.Env.map(v => { const i = v.indexOf('='); return [v.slice(0, i), v.slice(i + 1)]; }));
        for (const key of ['POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']) check(actual[key] === config.services.postgres.environment[key], 'PostgreSQL container configuration differs from .env.');
      }
    }
  };
  await inspectProject();
  const currentEnv = parseEnv(await fs.readFile(path.join(root, '.env'), 'utf8'));
  const archive = options.archive || path.resolve(await ask('Путь к .tar.gz.age бэкапу', path.join(path.dirname(root), path.basename(root) + '-backups') + '/ИМЯ.tar.gz.age'));
  const identity = options.identity || path.resolve(await ask('Путь к age identity', path.join(homedir(), '.config/headless-template-backup/identity.txt')));
  await plainFile(archive); await plainFile(identity);
  const identityStat = await fs.stat(identity);
  check((identityStat.mode & 0o077) === 0, 'age identity must be private (chmod 600).');
  const lock = root + '.backup.lock';
  try { await fs.mkdir(lock, { mode: 0o700 }); } catch { throw new Error('Backup/restore lock exists. Do not remove a live lock.'); }
  let stage, began = false, success = false;
  const searchContainer = config.name + '-restore-search-' + randomUUID().slice(0, 8);
  try {
    stage = await fs.mkdtemp(path.join(path.dirname(root), '.' + path.basename(root) + '-restore-'));
    await fs.chmod(stage, 0o700);
    const space = await fs.statfs(stage, { bigint: true });
    check(space.bavail * space.bsize > BigInt((await fs.stat(archive)).size) + 128n * 1024n * 1024n, 'Insufficient free space for decryption.');
    await run('age decryption', 'age', ['--decrypt', '-i', identity, '-o', path.join(stage, 'archive.tar.gz'), archive]);
    await run('Backup integrity/path validation', 'python3', [fileURLToPath(new URL('./restore-archive.py', import.meta.url)), stage]);
    const backup = path.join(stage, 'backup');
    const manifest = JSON.parse(await fs.readFile(path.join(backup, 'manifest.json'), 'utf8'));
    for (const [file, version, field] of [['backend/package.json', manifest.source?.medusa, '@medusajs/medusa'], ['storefront/package.json', manifest.source?.nuxt, 'nuxt']]) {
      const pkg = JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
      check(version && pkg.dependencies?.[field] === version, 'Backup framework versions differ from current source. Use the matching release.');
    }
    const archiveEnv = parseEnv(await fs.readFile(path.join(backup, 'configuration/.env'), 'utf8'));
    check(currentEnv.MEDUSA_PUBLISHABLE_KEY && currentEnv.MEDUSA_PUBLISHABLE_KEY === archiveEnv.MEDUSA_PUBLISHABLE_KEY, 'Publishable key differs from backup. Review configuration manually.');
    for (const tree of TREES) await localTree(root, tree);
    // Refuse a running nonempty shop before stopping anything.
    const pgId = await docker('Postgres lookup', ['ps', '-q', 'postgres']);
    if (pgId) checkEmptyDatabase(await docker('Empty database check', ['exec', '-T', 'postgres', 'sh', '-ec', PSQL + ' -c "' + EMPTY + '"']));
    console.log(`Архив: ${archive}\nСнимок: ${manifest.dumpStartedAt}\nПроект: ${config.name}\nКаталог: ${root}\nБД: ${config.services.postgres.environment.POSTGRES_DB}`);
    console.log('Будут восстановлены пустая БД и четыре файловые директории, перестроен поиск. .env не заменяется.\nЗапуск в безопасном server-mode: без workers, SMTP и retention. Старые Redis-данные не очищаются.');
    check(await ask(`Для подтверждения введите RESTORE ${config.name}`) === `RESTORE ${config.name}`, 'Restore cancelled; no shop changes made.');
    check(JSON.stringify(JSON.parse(await docker('Configuration recheck', ['config', '--format', 'json']))) === JSON.stringify(config), 'Compose configuration changed during restore preparation.');
    await inspectProject();
    began = true;
    await docker('Stop applications', ['stop', 'medusa', 'storefront']);
    await docker('Infrastructure start', ['up', '-d', '--no-deps', '--wait', 'postgres', 'redis', 'meilisearch']);
    checkEmptyDatabase(await docker('Empty database recheck', ['exec', '-T', 'postgres', 'sh', '-ec', PSQL + ' -c "' + EMPTY + '"']));
    checkFreshRedis(await docker('Fresh Redis check', ['exec', '-T', 'redis', 'redis-cli', 'DBSIZE']));
    await inspectProject();
    const pgVersion = await docker('PG version', ['exec', '-T', 'postgres', 'sh', '-ec', PSQL + ' -c "SHOW server_version"']);
    check(pgVersion.split('.')[0] === String(manifest.postgresVersion).split('.')[0], 'PostgreSQL major version differs from backup.');
    const privileged = await docker('PG role privileges', ['exec', '-T', 'postgres', 'sh', '-ec', PSQL + ' -c "SELECT rolsuper OR rolcreatedb FROM pg_roles WHERE rolname=current_user"']);
    if (privileged === 't') console.warn('WARNING: PostgreSQL role has elevated privileges. Global roles are not restored by pg_dump; review least privilege separately.');
    await inputFile('Dump validation', ['exec', '-T', 'postgres', 'pg_restore', '--list'], path.join(backup, 'database/medusa.dump'));
    await fs.copyFile(path.join(root, '.env'), path.join(stage, 'before.env'));
    // Keep an exact rollback copy of each existing directory; no volume deletion.
    const previous = path.join(stage, 'before-files'); await fs.mkdir(previous);
    for (const tree of TREES) {
      try { await fs.cp(path.join(root, tree), path.join(previous, tree), { recursive: true, dereference: false, errorOnExist: true, force: false }); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    await inputFile('Pre-restore dump', ['exec', '-T', 'postgres', 'sh', '-ec', PG + 'pg_dump -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'], path.join(stage, 'before.dump'), true);
    console.log('Восстановление PostgreSQL...');
    await inputFile('pg_restore', ['exec', '-T', 'postgres', 'sh', '-ec', PG + 'pg_restore --exit-on-error --single-transaction --no-owner --no-acl -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'], path.join(backup, 'database/medusa.dump'));
    for (const tree of TREES) {
      await localTree(root, tree);
      await fs.rm(path.join(root, tree), { recursive: true, force: true });
      await fs.cp(path.join(stage, 'files', tree), path.join(root, tree), { recursive: true, errorOnExist: true, force: false });
    }
    console.log('Восстановление поискового индекса...');
    await docker('Search rebuild', ['run', '--rm', '--name', searchContainer, '--no-deps', '-e', 'MEDUSA_WORKER_MODE=server', '-e', 'NOTIFICATION_ENABLED=false', '-e', 'NOTIFICATION_RETENTION_ENABLED=false', 'medusa', '/server/backend/node_modules/.bin/medusa', 'exec', config.services.worker ? './src/scripts/search-reindex.js' : './src/scripts/search-reindex.ts']);
    const override = path.join(stage, 'safe-start.json');
    await fs.writeFile(override, JSON.stringify({ services: { medusa: { environment: { MEDUSA_WORKER_MODE: 'server', NOTIFICATION_ENABLED: 'false', NOTIFICATION_RETENTION_ENABLED: 'false' } } } }));
    await run('Safe application start', 'docker', [...base, '-f', override, 'up', '-d', '--no-deps', '--wait', 'medusa', 'storefront']);
    // Check HTTP from inside the service, independent of published host ports.
    for (const [service, url] of [['medusa', `http://127.0.0.1:${currentEnv.MEDUSA_PORT || '9000'}/health`], ['storefront', `http://127.0.0.1:${currentEnv.NUXT_PORT || '3000'}/api/health`]]) {
      await docker('HTTP health ' + service, ['exec', '-T', service, 'node', '-e', `fetch(${JSON.stringify(url)},{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))`]);
    }
    const apiProbe = `const base='http://127.0.0.1:'+process.env.PORT;const headers={'x-publishable-api-key':${JSON.stringify(currentEnv.MEDUSA_PUBLISHABLE_KEY)}};async function read(p){const r=await fetch(base+p,{headers,signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP');return r.json()}Promise.all([read('/store/products?limit=1'),read('/store/catalog?limit=1')]).then(([p,c])=>{if(!Number.isInteger(p.count)||!Number.isInteger(c.pagination?.total))process.exit(1);else console.log(JSON.stringify({store:p.count,catalog:c.pagination.total}))}).catch(()=>process.exit(1))`;
    const counts = JSON.parse(await docker('Store API and catalog check', ['exec', '-T', 'medusa', 'node', '-e', apiProbe]));
    console.log(`Проверка API: Store=${counts.store}, catalog=${counts.catalog}. Сверьте с исходным снимком и Sales Channel.`);
    await docker('Catalog SSR', ['exec', '-T', 'storefront', 'node', '-e', `fetch('http://127.0.0.1:${currentEnv.NUXT_PORT || '3000'}/catalog',{signal:AbortSignal.timeout(15000)}).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))`]);
    success = true;
    console.log(`Восстановление завершено. Страховочные копии: ${stage}\nПроверьте Admin, заказы, каталог и файлы. Workers/SMTP выключены до ручной приемки.\nПосле сверки внешних оплат и незавершенных операций: ${config.services.worker ? "см. docs/production.md" : "make up (включает обычный режим)"}.\nВозврат к штатному режиму требует осознанного решения: Redis не восстанавливается из бэкапа.`);
  } finally {
    if (began && !success) {
      const cleanupOptions = { ...commandOptions, signal: undefined };
      try { await exec('docker', ['stop', searchContainer], cleanupOptions); } catch { /* Container may not exist. */ }
      try { await exec('docker', [...base, 'stop', 'medusa', 'storefront'], cleanupOptions); } catch { /* No automatic rollback or restart after failure. */ }
      console.error(`Restore incomplete; applications left stopped. Check database state before any retry; nonempty DBs are refused. Private safety copies: ${stage}`);
    }
    // Cleanup only newly decrypted data; keep before-state and safe-start descriptor.
    try {
      if (stage) {
        for (const name of ['backup', 'files', 'archive.tar.gz']) await fs.rm(path.join(stage, name), { recursive: true, force: true });
        if (!began) await fs.rmdir(stage);
      }
    } finally { await fs.rmdir(lock); }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    const options = parseRestoreArgs(process.argv.slice(2));
    if (options.help) console.log('make restore\nInteractive, local Docker only. Requires Node.js, Python 3 (stdlib), age, matching source and .env.\nOnly an empty DB and fresh Redis; no reset, migrations, seed or automatic workers.');
    else await restore(fileURLToPath(new URL('../..', import.meta.url)), options, (question, fallback) => prompt(question, fallback, controller.signal), controller.signal);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { process.off('SIGINT', abort); process.off('SIGTERM', abort); }
}
