import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseRestoreArgs, checkEmptyDatabase, checkFreshRedis, checkRestoreLayout } from './restore.mjs';

test('restore args contain paths only; no destructive or confirmation bypass flags', () => {
  assert.deepEqual(parseRestoreArgs([]), {});
  assert.equal(parseRestoreArgs(['--help']).help, true);
  assert.ok(path.isAbsolute(parseRestoreArgs(['--archive', 'a.age']).archive));
  for (const args of [['--clean'], ['--yes'], ['--archive'], ['--archive','a','--archive','b'], ['--force','true']]) assert.throws(() => parseRestoreArgs(args));
});
test('database and Redis gates fail closed, including malformed output', () => {
  checkEmptyDatabase('0\n'); checkFreshRedis('0');
  for (const value of ['1','-1','','ERROR','0\n1']) { assert.throws(() => checkEmptyDatabase(value)); assert.throws(() => checkFreshRedis(value)); }
});
function layout() {
  return { name:'restore-test', services:{ postgres:{environment:{POSTGRES_DB:'test',POSTGRES_USER:'test',POSTGRES_PASSWORD:'secret'}},redis:{},meilisearch:{},
    medusa:{working_dir:'/server/backend',environment:{DATABASE_URL:'postgres://test:secret@postgres:5432/test'},volumes:[{type:'bind',source:'/test/backend',target:'/server/backend'}]},
    storefront:{working_dir:'/server/storefront',environment:{NUXT_MEDUSA_URL:'http://medusa:9000'},volumes:[{type:'bind',source:'/test/storefront',target:'/server/storefront'}]} } };
}
test('restore supports only the local reviewed layout and exact DB credentials', () => {
  checkRestoreLayout('/test',layout());
  for (const mutate of [c=>c.services.medusa.environment.DATABASE_URL='postgres://test:secret@remote/test', c=>c.services.medusa.environment.DATABASE_URL='postgres://test:wrong@postgres/test',c=>c.services.medusa.volumes[0].source='/main/backend',c=>c.services.medusa.volumes.push({target:'/server/backend/private',source:'/main/private',type:'bind'}),c=>c.services.worker={},c=>c.services.storefront.environment.NUXT_MEDUSA_URL='http://medusa:1111',c=>c.services.medusa.environment.FILE_PRIVATE_DIR='/outside']) {const c=layout();mutate(c);assert.throws(()=>checkRestoreLayout('/test',c));}
});
test('archive validator rejects traversal, symlinks, duplicate files, bad checksums and incomplete payload', async t => {
  const root=await mkdtemp(path.join(tmpdir(),'restore-validation-'));t.after(()=>rm(root,{recursive:true,force:true}));
  for (const kind of ['traversal','symlink','duplicate','checksum','incomplete','appledouble','valid']) {
    const dir=path.join(root,kind);await mkdir(dir);
    const code=String.raw`
import io,tarfile,json,hashlib,sys
from pathlib import Path
p=Path(sys.argv[1]);kind=sys.argv[2]
def member(t,name,data=b'',link=False):
 m=tarfile.TarInfo(name);m.size=len(data)
 if link:m.type=tarfile.SYMTYPE;m.linkname='/tmp/outside';m.size=0
 t.addfile(m,io.BytesIO(data) if not link else None)
files=io.BytesIO()
with tarfile.open(fileobj=files,mode='w:gz') as t:
 for tree in ['backend/static','backend/private','storefront/content','storefront/public']:
  m=tarfile.TarInfo(tree);m.type=tarfile.DIRTYPE;t.addfile(m)
 if kind=='traversal':member(t,'backend/private/../../outside',b'bad')
 if kind=='symlink':member(t,'backend/private/link',link=True)
 if kind=='duplicate':member(t,'backend/private/x',b'a');member(t,'backend/private/x',b'b')
entries={'database/medusa.dump':b'PGDMP','storage/files.tar.gz':files.getvalue(),'configuration/.env':b'SECRET=not-to-log','configuration/.env.example':b'','configuration/docker-compose.yml':b'','configuration/compose.resolved.json':b'{}','RESTORE.md':b'','manifest.json':json.dumps({'format':1,'fileDirectories':['backend/static','backend/private','storefront/content','storefront/public']}).encode()}
entries['checksums.sha256']=''.join(hashlib.sha256(v).hexdigest()+'  '+k+'\n' for k,v in entries.items()).encode()
if kind=='checksum':entries['database/medusa.dump']=b'corrupt'
if kind=='incomplete':del entries['RESTORE.md']
if kind=='appledouble':entries['._manifest.json']=b'ignored macOS metadata'
with tarfile.open(p/'archive.tar.gz','w:gz') as t:
 for k,v in entries.items():member(t,k,v)
`;
    const fixture=spawnSync('python3',['-c',code,dir,kind],{encoding:'utf8'});assert.equal(fixture.status,0,fixture.stderr);
    const r=spawnSync('python3',['infrastructure/scripts/restore-archive.py',dir],{encoding:'utf8'});
    if(kind==='valid'||kind==='appledouble')assert.equal(r.status,0,r.stderr);else {assert.notEqual(r.status,0,kind);assert.doesNotMatch(r.stderr,/not-to-log/);}
  }
});
test('help documents prerequisites without touching Docker or asking for secrets', () => {
 const r=spawnSync(process.execPath,['infrastructure/scripts/restore.mjs','--help'],{encoding:'utf8'});assert.equal(r.status,0);assert.match(r.stdout,/empty DB/);
});

test('production restore requires matching worker, media and persistent Redis', () => {
  const config = layout();
  const s = config.services;
  s.medusa.image = 'api:release';
  Object.assign(s.medusa.environment, { MEDUSA_WORKER_MODE: 'server', REDIS_URL: 'redis://redis:6379' });
  s.medusa.volumes = ['static', 'private'].map(name => ({
    type: 'bind', source: '/test/backend/' + name, target: '/server/backend/' + name
  }));
  s.worker = structuredClone(s.medusa);
  s.worker.environment.MEDUSA_WORKER_MODE = 'worker';
  s.proxy = {};
  s.redis.volumes = [{ type: 'volume', source: 'redis_data', target: '/data' }];
  s.storefront.image = 'web:release';
  delete s.storefront.volumes;
  checkRestoreLayout('/test', config);
  for (const change of [
    x => { x.worker.image = 'other'; },
    x => { x.worker.volumes[0].source = '/elsewhere'; },
    x => { x.redis.volumes = []; },
    x => { delete x.redis.volumes[0].source; },
    x => { x.medusa.environment.MEDUSA_WORKER_MODE = 'shared'; },
    x => { delete x.proxy; }
  ]) {
    const copy = structuredClone(config);
    change(copy.services);
    assert.throws(() => checkRestoreLayout('/test', copy));
  }
});
