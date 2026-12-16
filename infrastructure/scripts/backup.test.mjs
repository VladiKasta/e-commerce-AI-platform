import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs, checkQueues, checkLayout } from './backup.mjs';

const recipient = 'age1' + 'a'.repeat(58); // accepted by argument parser; mock age only
const DIRS = ['backend/static', 'backend/private', 'storefront/content', 'storefront/public'];
const env = { DATABASE_URL: 'postgres://medusa:test-only@postgres/medusa', JWT_SECRET: 'test-secret', COOKIE_SECRET: 'test-cookie', FILE_PRIVATE_DIR: '', MEDUSA_PUBLIC_URL: 'http://localhost:9000', MEILISEARCH_MASTER_KEY: 'test-meili' };
const pgEnv = { POSTGRES_USER: 'postgres', POSTGRES_PASSWORD: 'test-bootstrap', POSTGRES_DB: 'medusa' };
function fixture(root) {
  const volumes = [{ type: 'bind', source: path.join(root, 'backend'), target: '/server/backend' }, { type: 'volume', target: '/server/backend/node_modules' }];
  const config = { services: { medusa: { environment: env, volumes }, postgres: { environment: pgEnv }, redis: {}, storefront: {}, init: {} } };
  const make = (name, status, e = {}, extra = {}) => ({ Id: ({postgres:'a',redis:'b',medusa:'c',storefront:'d',init:'e'})[name].repeat(64), State: { Status: status }, Config: { Image: name, Labels: { 'com.docker.compose.service': name }, Env: Object.entries(e).map(([k,v])=>`${k}=${v}`), ...extra }, Mounts: name === 'medusa' ? [{ Type: 'bind', Source: path.join(root, 'backend'), Destination: '/server/backend' }] : [] });
  return { config, containers: [make('postgres','running',pgEnv), make('redis','running'), make('medusa','running',env,{WorkingDir:'/server/backend'}), make('storefront','running'),make('init','exited')] };
}
test('requires public recipient and rejects unknown/repeated options', () => {
  assert.deepEqual(parseArgs(['--recipient',recipient],{}),{recipient,out:undefined});
  assert.throws(()=>parseArgs(['--recipient','AGE-SECRET-KEY-1ABC'],{}),/PUBLIC/);
  assert.throws(()=>parseArgs(['--unknown','foo'],{}),/Usage/);
  assert.throws(()=>parseArgs(['--recipient',recipient,'--recipient',recipient],{}),/Usage/);
});
test('queue snapshots report pending and failed jobs without rejecting online backups', () => {
  assert.ok(checkQueues('0\n0\n0\n0\n0\n0\n0\n0').every(q=>q.pending===0 && q.failed===0));
  assert.equal(checkQueues('1\n0\n0\n0\n0\n0\n0\n0')[0].pending,1);
  assert.equal(checkQueues('0\n0\n0\n0\n0\n0\n0\n1')[3].failed,1);
  assert.throws(()=>checkQueues('ERR wrong type'),/Cannot read/);
});
test('layout accepts both patched bootstrap and original database role, requires running shop and refuses custom storage/config drift', () => {
  const root = '/tmp/project';
  let {config,containers}=fixture(root);
  assert.equal(checkLayout(root,config,containers).database,'medusa');
  config.services.postgres.environment={...pgEnv,POSTGRES_USER:'medusa'};
  containers[0].Config.Env=Object.entries(config.services.postgres.environment).map(([k,v])=>`${k}=${v}`);
  assert.equal(checkLayout(root,config,containers).database,'medusa');
  containers[2].State.Status='exited';
  assert.throws(()=>checkLayout(root,config,containers),/Keep medusa running/);
  ({config,containers}=fixture(root));
  containers[4].State.Status='running';
  assert.throws(()=>checkLayout(root,config,containers),/Initialization/);
  ({config,containers}=fixture(root));
  config.services.medusa.environment={...env,FILE_PRIVATE_DIR:'/custom/private'};
  assert.throws(()=>checkLayout(root,config,containers),/Custom/);
  ({config,containers}=fixture(root));
  config.services.medusa.environment={...env,JWT_SECRET:'changed'};
  assert.throws(()=>checkLayout(root,config,containers),/JWT_SECRET/);
});

// Real tar and filesystem; fake Docker/age commands exercise orchestration and
// failure handling, NOT PostgreSQL, actual encryption or full restore.
const fakeDocker = `#!/usr/bin/env node
const fs=require('node:fs');const a=process.argv.slice(2);const f=JSON.parse(fs.readFileSync(process.env.TEST_FIXTURE,'utf8'));const mode=process.env.TEST_MODE;
fs.appendFileSync(process.env.TEST_COMMANDS,JSON.stringify(a)+'\\n');
if(a[0]==='context') console.log(JSON.stringify([{Endpoints:{docker:{Host:'unix:///tmp/docker.sock'}}}]));
else if(a[0]==='inspect') console.log(JSON.stringify(f.containers));
else if(a.includes('config')) console.log(JSON.stringify(f.config));
else if(a.includes('ps')) console.log(f.containers.map(c=>c.Id).join('\\n'));
else if(a.includes('EVAL_RO')) console.log(mode==='badqueue'?'ERR invalid':mode==='queue'?'1\\n2\\n0\\n0\\n0\\n0\\n0\\n0':'0\\n0\\n0\\n0\\n0\\n0\\n0\\n0');
else if(a.some(x=>x.includes('pg_database_size'))) console.log('17.12|1024');
else if(a.some(x=>x.includes('exec pg_dump'))) {process.stdout.write('PGDMP mock database');if(mode==='dump')process.exitCode=9;if(mode==='media-change')fs.appendFileSync('backend/static/example.txt','changed');if(mode==='config-change')fs.appendFileSync('.env','changed');if(mode==='restart'){f.containers[2].State.StartedAt='later';fs.writeFileSync(process.env.TEST_FIXTURE,JSON.stringify(f));}}
else if(a.includes('pg_restore')) {const b=fs.readFileSync(0,'utf8');if(!b.startsWith('PGDMP')||mode==='list')process.exitCode=1;}
else process.exitCode=98;`;
const fakeAge = `#!/usr/bin/env node
if(process.argv.includes('--version')) console.log('mock age');
else if(process.env.TEST_MODE==='encrypt') {process.stdin.resume();process.stdin.on('end',()=>{process.exitCode=2;});}
else process.stdin.pipe(process.stdout);`;
async function setup(t, mode='ok') {
  const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'backup-test-')));
  t.after(()=>fs.rm(base,{recursive:true,force:true}));
  const root=path.join(base,'project'), out=path.join(base,'backups'), bin=path.join(base,'bin');
  await fs.mkdir(path.join(root,'infrastructure/scripts'),{recursive:true});
  await fs.mkdir(bin);
  await fs.mkdir(out,{mode:0o700});
  for (const file of ['backup.mjs', 'production-layout.mjs']) await fs.copyFile(fileURLToPath(new URL('./' + file,import.meta.url)),path.join(root,'infrastructure/scripts/' + file));
  for(const d of DIRS){await fs.mkdir(path.join(root,d),{recursive:true});await fs.writeFile(path.join(root,d,'example.txt'),d);}
  for(const f of ['.env','.env.example','docker-compose.yml'])await fs.writeFile(path.join(root,f),'mock-only');
  for(const [f,v] of [['package.json',{version:'0.1.0'}],['backend/package.json',{dependencies:{'@medusajs/medusa':'2.23.0'}}],['storefront/package.json',{dependencies:{nuxt:'4.7.0'}}]])await fs.writeFile(path.join(root,f),JSON.stringify(v));
  await fs.writeFile(path.join(bin,'docker'),fakeDocker,{mode:0o700});
  await fs.writeFile(path.join(bin,'age'),fakeAge,{mode:0o700});
  const spec=path.join(base,'fixture.json');await fs.writeFile(spec,JSON.stringify(fixture(root)));
  const commands=path.join(base,'commands.jsonl');
  const run=(args=[])=>spawnSync(process.execPath,[path.join(root,'infrastructure/scripts/backup.mjs'),'--recipient',recipient,'--out',out,...args],{cwd:root,env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,DOCKER_HOST:'',DOCKER_CONTEXT:'',TEST_FIXTURE:spec,TEST_MODE:mode,TEST_COMMANDS:commands},encoding:'utf8',timeout:30000});
  return {base,root,out,run,commands};
}
test('successful mock backup includes dump, files, config, manifest, and valid checksums; no plaintext staging remains',async t=>{
  const {base,out,root,run,commands}=await setup(t);const r=run();assert.equal(r.status,0,r.stderr+' '+r.stdout);
  const names=await fs.readdir(out);assert.equal(names.length,1);assert.match(names[0],/\.tar\.gz\.age$/);
  assert.equal((await fs.stat(path.join(out,names[0]))).mode&0o777,0o600);
  const extract=path.join(base,'extract');await fs.mkdir(extract);
  // Fake age is pass-through ONLY in this test fixture.
  const tar=spawnSync('tar',['-xzf',path.join(out,names[0]),'-C',extract]);assert.equal(tar.status,0);
  const manifest=JSON.parse(await fs.readFile(path.join(extract,'manifest.json'),'utf8'));
  assert.equal(manifest.postgresVersion,'17.12');assert.deepEqual(manifest.fileDirectories,DIRS);assert.equal(manifest.mode,'online');assert.match(manifest.consistency,/not atomic/);assert.ok(manifest.dumpStartedAt<=manifest.dumpCompletedAt);
  const calls=(await fs.readFile(commands,'utf8')).trim().split('\n').map(JSON.parse);
  for(const a of calls)assert.ok(!a.some(x=>['stop','start','restart','kill','down','up','rm','pause','unpause'].includes(x)),JSON.stringify(a));
  for(const line of (await fs.readFile(path.join(extract,'checksums.sha256'),'utf8')).trim().split('\n')){
    const [sum,file]=line.split('  ');assert.equal(createHash('sha256').update(await fs.readFile(path.join(extract,file))).digest('hex'),sum);
  }
  const media=spawnSync('tar',['-tzf',path.join(extract,'storage/files.tar.gz')],{encoding:'utf8'});assert.equal(media.status,0);for(const d of DIRS)assert.ok(media.stdout.includes(d+'/example.txt'));
  await assert.rejects(fs.stat(root+'.backup.lock'),{code:'ENOENT'});
});
test('active and failed jobs are recorded, not a reason to interrupt the store or backup',async t=>{
  const {base,out,run}=await setup(t,'queue');const r=run();assert.equal(r.status,0,r.stderr);assert.match(r.stderr,/pending=1, failed=2/);
  const [name]=await fs.readdir(out);const read=spawnSync('tar',['-xOzf',path.join(out,name),'./manifest.json'],{encoding:'utf8'});assert.equal(read.status,0);
  const manifest=JSON.parse(read.stdout);assert.equal(manifest.queueSnapshots.before[0].pending,1);assert.equal(manifest.queueSnapshots.after[0].failed,2);
});
for(const mode of ['badqueue','dump','list','encrypt','media-change','config-change','restart'])test(`failure (${mode}) does not publish or leave staging/lock`,async t=>{
  const {root,out,run}=await setup(t,mode);const r=run();assert.notEqual(r.status,0);assert.deepEqual(await fs.readdir(out),[]);await assert.rejects(fs.stat(root+'.backup.lock'),{code:'ENOENT'});
});
test('pre-existing backup lock prevents concurrent backup',async t=>{
  const {root,out,run}=await setup(t);await fs.mkdir(root+'.backup.lock');const r=run();assert.notEqual(r.status,0);assert.match(r.stderr,/lock exists/);assert.deepEqual(await fs.readdir(out),[]);assert.ok((await fs.stat(root+'.backup.lock')).isDirectory());
});
