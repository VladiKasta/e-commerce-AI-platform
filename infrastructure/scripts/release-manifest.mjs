// Run from the source checkout. Only selected metadata leaves the deployment directory.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , directory, archive] = process.argv;
if (!directory || !archive?.endsWith('.tar.gz.age')) throw Error('Expected deployment directory and encrypted backup path');
const hash = data => createHash('sha256').update(data).digest('hex');
const read = file => readFileSync(file, 'utf8');
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const root = resolve(directory);
const compose = (...args) => run('docker', 'compose', '--project-directory', root, '--env-file', root + '/.env', '-f', root + '/docker-compose.yml', ...args);
const images = {};
for (const service of ['medusa', 'worker', 'storefront', 'proxy', 'postgres', 'redis', 'meilisearch']) {
  const id = compose('ps', '-q', service);
  if (!/^[a-f0-9]{12,64}$/.test(id)) throw Error('Expected one running container for ' + service);
  const [ref, digest, health] = run('docker', 'inspect', '--format', '{{.Config.Image}} {{.Image}} {{.State.Health.Status}}', id).split(' ');
  if (health !== 'healthy') throw Error('Unhealthy ' + service);
  images[service] = { ref, digest, platform: run('docker', 'image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', digest) };
}
if (images.worker.digest !== images.medusa.digest) throw Error('Worker image mismatch');
const migrations = {};
for (const [table, column] of Object.entries({ mikro_orm_migrations: 'name', link_module_migrations: 'table_name', script_migrations: 'script_name' })) {
  const sql = 'SELECT ' + column + ' FROM ' + table + (table === 'script_migrations' ? ' WHERE finished_at IS NOT NULL' : '') + ' ORDER BY ' + column + ' COLLATE "C"';
  const names = compose('exec', '-T', 'postgres', 'sh', '-ec', 'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"', 'manifest', sql);
  migrations[table] = { count: names ? names.split('\n').length : 0, sha256: hash(names) };
}
const backup = createHash('sha256');
for await (const chunk of createReadStream(archive)) backup.update(chunk);
const files = ['package.json', 'backend/package.json', 'storefront/package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.env.example', 'docker-compose.production.yml', 'infrastructure/production/Dockerfile', 'infrastructure/production/Dockerfile.dockerignore', 'infrastructure/production/nginx.conf.template'];
const sums = Object.fromEntries(files.map(file => [file, hash(readFileSync(file))]));
const pkg = name => JSON.parse(read(name + '/package.json')).dependencies;
console.log(JSON.stringify({
  revision: run('git', 'rev-parse', 'HEAD'), dirty: !!run('git', 'status', '--porcelain'),
  packageManager: JSON.parse(read('package.json')).packageManager,
  medusa: pkg('backend')['@medusajs/medusa'], nuxt: pkg('storefront').nuxt,
  base: read('infrastructure/production/Dockerfile').split(' ')[1],
  sums, deployedCompose: hash(read(root + '/docker-compose.yml')), images, migrations,
  backupSha256: backup.digest('hex')
}, null, 2));
