import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBackupAdmin, backupCommand } from './backup-admin.mjs';
const token = 't'.repeat(43), recipient = 'age1'+'q'.repeat(58), name = 'shop-2026-12-03T14-38-25-920Z-227f1e33.tar.gz.age';
async function fixture(t, run, seed) {
 const dir=await fs.mkdtemp('/private/tmp/backup-admin-unit-'),root=path.join(dir,'shop'),out=path.join(dir,'shop-backups'); await fs.mkdir(root);await fs.mkdir(out,{mode:0o700});
 if(seed)await seed({root,out});
 const server=await createBackupAdmin({root,token,recipient,run:run? (...args)=>run({root,out},...args):async()=>{throw new Error('private configuration secret')}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve)); const base=`http://127.0.0.1:${server.address().port}`;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true})});
 const request=(url,init={})=>fetch(base+url,{...init,headers:{Authorization:'Bearer '+token,...init.headers}});
 const start=(id=randomUUID(),extra={})=>request('/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,...extra})});
 return {root,out,request,start};
}
async function settled(request) { for(let i=0;i<100;i++){const value=await request('/status').then(r=>r.json());if(!value.jobs.some(j=>j.state==='running'))return value;await new Promise(r=>setTimeout(r,10))}throw new Error('job did not settle') }
test('fixed command uses the existing CLI without shell or HTTP arguments',()=>{const c=backupCommand('/safe/project',recipient);assert.equal(c.shell,false);assert.deepEqual(c.args,['/safe/project/infrastructure/scripts/backup.mjs','--recipient',recipient])});
test('runner authentication, Origin and strict input boundaries',async t=>{
 const {request,start}=await fixture(t);assert.equal((await request('/status',{headers:{Authorization:'Bearer wrong'}})).status,401);
 assert.equal((await request('/status',{headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal((await start(randomUUID(),{command:'whoami'})).status,400);
 assert.equal((await request('/jobs',{method:'POST',body:'{}'})).status,415);
 assert.equal((await request('/status?path=/etc/passwd')).status,400);
 assert.equal((await request('/archives/not-an-archive')).status,400);
});
test('one active operation, idempotency, stages, persisted result and encrypted download',async t=>{
 let finish,started=0;const gate=new Promise(r=>finish=r);
 const f=await fixture(t,async ({out},root,recipient,env,progress)=>{started++;progress(2);await gate;await fs.writeFile(path.join(out,name),'encrypted-test-data',{mode:0o600});return name});
 const id=randomUUID();assert.equal((await f.start(id)).status,202);
 const duplicate=await f.start(id);assert.equal(duplicate.status,200);assert.equal((await duplicate.json()).job.id,id);
 assert.equal((await f.start()).status,409);assert.equal((await f.request('/status').then(r=>r.json())).jobs[0].stage,2);
 finish();const status=await settled(f.request);assert.equal(started,1);assert.equal(status.jobs[0].state,'completed');assert.match(status.jobs[0].sha256,/^[a-f0-9]{64}$/);
 const download=await f.request('/archives/'+name);assert.equal(download.status,200);assert.equal(await download.text(),'encrypted-test-data');assert.match(download.headers.get('content-disposition'),/attachment/);
 assert.equal((await fs.stat(path.join(f.out,'.admin-state',id+'.json'))).mode&0o777,0o600);
 assert.equal((await f.start(id)).status,200);
});
test('concurrent starts cannot both reserve the runner',async t=>{
 let finish;const gate=new Promise(r=>finish=r);const f=await fixture(t,async()=>{await gate;throw new Error('failure')});
 const results=await Promise.all([f.start(),f.start()]);assert.deepEqual(results.map(r=>r.status).sort(),[202,409]);finish();await settled(f.request);
});
test('CLI failure exposes no raw stderr or secrets',async t=>{const f=await fixture(t);await f.start();const status=await settled(f.request);assert.equal(status.jobs[0].state,'failed');assert.ok(!JSON.stringify(status).includes('private configuration secret'))});
test('existing CLI lock prevents a new Admin operation and is preserved',async t=>{const f=await fixture(t);await fs.mkdir(f.root+'.backup.lock');assert.equal((await f.start()).status,409);assert.ok((await fs.stat(f.root+'.backup.lock')).isDirectory())});
test('restart marks an unfinished operation unknown and requires operator review',async t=>{
 const id=randomUUID();const f=await fixture(t,null,async({out})=>{await fs.mkdir(path.join(out,'.admin-state'),{mode:0o700});await fs.writeFile(path.join(out,'.admin-state',id+'.json'),JSON.stringify({id,state:'running',stage:1,started_at:new Date().toISOString()}),{mode:0o600})});
 assert.equal((await f.request('/jobs/'+id).then(r=>r.json())).job.state,'unknown');assert.equal((await f.start()).status,409);
});
test('partial files and symlinks are never listed or downloaded',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.out,name+'.partial'),'partial');await fs.writeFile(path.join(f.root,'secret'),'not-an-archive');await fs.symlink(path.join(f.root,'secret'),path.join(f.out,name));
 assert.equal((await f.request('/status').then(r=>r.json())).archives.length,0);assert.equal((await f.request('/archives/'+name)).status,404);
});
test('completed operation survives a missing archive and reports current file availability',async t=>{
 const f=await fixture(t,async({out})=>{await fs.writeFile(path.join(out,name),'encrypted-test-data',{mode:0o600});return name});
 const id=randomUUID();await f.start(id);const initial=await settled(f.request);assert.equal(initial.jobs[0].archive_available,true);
 await fs.unlink(path.join(f.out,name));
 const missing=await f.request('/status').then(r=>r.json());assert.equal(missing.archives.length,0);assert.equal(missing.count,0);assert.equal(missing.jobs[0].state,'completed');assert.equal(missing.jobs[0].archive_available,false);assert.equal(missing.jobs[0].sha256,initial.jobs[0].sha256);
 assert.equal((await f.request('/jobs/'+id).then(r=>r.json())).job.archive_available,false);
 assert.equal((await f.start(id).then(r=>r.json())).job.archive_available,false);
 assert.equal((await f.request('/archives/'+name)).status,404);
 await fs.writeFile(path.join(f.out,name),'encrypted-test-data',{mode:0o600});
 assert.equal((await f.request('/status').then(r=>r.json())).jobs[0].archive_available,true);
 const stored=JSON.parse(await fs.readFile(path.join(f.out,'.admin-state',id+'.json'),'utf8'));assert.equal(stored.state,'completed');assert.equal(stored.archive_available,undefined);
});
