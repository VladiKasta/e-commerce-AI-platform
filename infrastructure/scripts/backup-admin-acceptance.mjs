#!/usr/bin/env node
// Mutating acceptance ONLY in the dedicated disposable host-CLI layout.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { randomUUID, createHash, createHmac } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
const root = await fs.realpath(process.argv[2] ?? '.');
const config = parseEnv(await fs.readFile(path.join(root,'.env'),'utf8'));
assert.match(config.COMPOSE_PROJECT_NAME ?? '', /^ecommerce-backup-acceptance-[a-f0-9]+$/);
assert.equal(config.ADMIN_EMAIL,'backup-operator@example.test');
assert.ok(root.startsWith('/private/tmp/backup-admin-isolated-') || root.startsWith('/tmp/backup-admin-isolated-'),'Working-store acceptance is forbidden');
const base=config.MEDUSA_PUBLIC_URL, origin=config.ADMIN_CORS.split(',')[0];
let token;
async function call(route,init={}) {return fetch(base+route,{...init,headers:{...(token?{Authorization:'Bearer '+token}:{}),...init.headers},redirect:'manual'})}
const login=await call('/auth/user/emailpass',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:config.ADMIN_EMAIL,password:config.ADMIN_PASSWORD})});assert.equal(login.status,200);token=(await login.json()).token;
assert.equal((await call('/admin/backups',{headers:{Authorization:''}})).status,401);
const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const payload=part({alg:'HS256',typ:'JWT'})+'.'+part({actor_id:'user_not_operator',actor_type:'user',auth_identity_id:'test_other_identity',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300});
const other=payload+'.'+createHmac('sha256',config.JWT_SECRET).update(payload).digest('base64url');
assert.equal((await call('/admin/backups',{headers:{Authorization:'Bearer '+other}})).status,403);
const start=(id,body={},from=origin)=>call('/admin/backups',{method:'POST',headers:{Origin:from,'Content-Type':'application/json','Idempotency-Key':id},body:JSON.stringify(body)});
assert.equal((await start(randomUUID(),{},'https://evil.test')).status,403);
assert.equal((await start(randomUUID(),{path:'/etc/passwd'})).status,400);
assert.equal((await start('invalid')).status,400);
assert.equal((await call('/admin/backups/not-an-archive/download')).status,400);
if(process.argv[3]==='--unavailable'){assert.equal((await call('/admin/backups')).status,503);assert.equal((await fetch(base+'/health')).status,200);console.log('Unavailable runner returns503; store API remains healthy');process.exit(0)}
const before=await call('/admin/backups').then(r=>r.json());assert.ok(!JSON.stringify(before).includes(config.BACKUP_RUNNER_TOKEN));
const id=randomUUID(), started=await start(id);assert.equal(started.status,202);assert.equal((await start(id)).status,200);assert.equal((await start(randomUUID())).status,409);
let job;
for(let i=0;i<225;i++) { const r=await call('/admin/backups/jobs/'+id);assert.equal(r.status,200);job=(await r.json()).job;if(job.state!=='running')break;await new Promise(r=>setTimeout(r,200)); }
assert.equal(job.state,'completed');assert.match(job.sha256,/^[a-f0-9]{64}$/);
const downloaded=await call('/admin/backups/'+job.archive+'/download');assert.equal(downloaded.status,200);assert.match(downloaded.headers.get('content-disposition'),/attachment/);assert.equal((await call('/admin/backups/'+job.archive+'/download',{headers:{Authorization:''}})).status,401);
const file=path.join(path.dirname(root),'downloaded-backup.age');await pipeline(Readable.fromWeb(downloaded.body),createWriteStream(file,{mode:0o600}));
const digest=createHash('sha256');for await(const chunk of (await import('node:fs')).createReadStream(file))digest.update(chunk);assert.equal(digest.digest('hex'),job.sha256);
assert.equal((await start(id)).status,200);
await fs.writeFile(path.join(path.dirname(root),'acceptance-result.json'),JSON.stringify({job,download:file,checks:['native anonymous401','other actor403','Origin403','strict body400','invalid ID400','start202','same-key200','concurrent409','completed','encrypted stream SHA256 match']},null,2),{mode:0o600});
console.log('Isolated Admin backup acceptance passed; encrypted download hash matches CLI result');
