// Run only after the isolated schema and candidates have been installed.
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import assert from 'node:assert/strict';
const host=process.env.QA_DIR;
assert.match(host||'',/^\/home\/ubuntu\/tutor-qa-1218\/temp\/qa\.\w{8}$/);
assert.equal(process.env.V4_E2E_LOCAL,'1');
const pg=createRequire(process.cwd()+'/setup.mjs')('../pgcheck/node_modules/pg');
const db=new pg.Client({host,port:55494,user:'postgres',database:'postgres'});
const home=mkdtempSync('/dev/shm/qa-backup-');
const gpg=(args,input)=>execFileSync('gpg',['--homedir',home,'--batch','--quiet',...args],
 {input,stdio:['pipe','pipe','pipe'],maxBuffer:16000000});
let stage='connection';
try{
 await db.connect();
 await db.query('begin');
 await db.query("set local timezone='UTC'");
 assert.equal((await db.query("select inet_server_addr() is null and current_setting('data_directory')=$1 ok",[host+'/db'])).rows[0].ok,true);
 const q=async(sql,args)=>(await db.query(sql,args)).rows;
 stage='pgcrypto';
 await q('create extension if not exists pgcrypto with schema extensions');
 await q('alter extension pgcrypto set schema extensions');
 stage='synthetic data';
 assert.equal((await q('select count(*) n from tutor_private.ops_backup_key'))[0].n,'0');
 const uid=randomUUID();
 await q("insert into auth.users(id,email) values($1,'drill@local.invalid')",[uid]);
 await q("insert into tutor_private.renew_qa values($1,'drill@local.invalid',now()+interval '1 hour',now())",[uid]);
 await q("insert into tutor_private.event_delivery values($1,'change','synthetic',gen_random_uuid(),now(),1,'sent')",[uid]);
 const [{id:w}]=await q('insert into public.workspaces(owner_id) values($1) returning id',[uid]);
 const [{id:student}]=await q("insert into public.students(teacher_id,workspace_id,name,hourly_rate) values($1,$2,'QA',400) returning id",[uid,w]);
 await q("insert into public.guardian_invites(teacher_id,student_id,email) values($1,$2,'parent@local.invalid')",[uid,student]);
 stage='temporary key';
 gpg(['--generate-key'],Buffer.from('%no-protection\nKey-Type: RSA\nKey-Length: 2048\nKey-Usage: sign\nSubkey-Type: RSA\nSubkey-Length: 2048\nSubkey-Usage: encrypt\nName-Real: QA\nName-Email: qa@local.invalid\nExpire-Date: 1d\n%commit\n'));
 await q('insert into tutor_private.ops_backup_key(pub) values($1)',[gpg(['--export','qa@local.invalid'])]);
 stage='snapshot';
 await q('select tutor_private.ops_snapshot()');
 await q('select tutor_private.ops_snapshot()');
 const copies=await q('select * from tutor_private.ops_backup');
 assert.equal(copies.length,1);
 const [{ciphertext,sha256,table_count}]=copies;
 stage='checksum';
 const raw=gpg(['--decrypt'],ciphertext);
 assert.equal(createHash('sha256').update(raw).digest('hex'),sha256);
 const body=JSON.parse(raw);
 const names=(await q("select table_schema||'.'||table_name n from information_schema.tables where table_schema in ('public','tutor_private') and table_type='BASE TABLE' and table_name not in ('ops_backup','ops_backup_key')")).map(r=>r.n);
 assert.equal(table_count,names.length);
 assert.deepEqual(Object.keys(body).sort(),names.sort());
 assert.equal(body['tutor_private.event_delivery'].some(r=>r.uid===uid),true);
 assert.equal(raw.includes(Buffer.from('BEGIN PGP PRIVATE KEY')),false);
 stage='typed restore';
 const restored=new Map(names.map((n,i)=>[n,'restored_'+i]));
 for(const [name,target] of restored){
  assert.match(name,/^(public|tutor_private)\.[a-z0-9_]+$/);
  const table=name.split('.').map(s=>'"'+s+'"').join('.');
  await q('create temporary table '+target+' (like '+table+' including constraints including indexes)');
  await q('insert into '+target+' select * from jsonb_populate_recordset(null::'+table+',$1::jsonb)',[JSON.stringify(body[name])]);
  const [{ok}]=await q('select not exists((select to_jsonb(t) from '+target+' t except all select to_jsonb(t) from '+table+' t) union all (select to_jsonb(t) from '+table+' t except all select to_jsonb(t) from '+target+' t)) ok');
  assert.ok(ok);
 }
 stage='foreign keys';
 const refs=await q(`select ns.nspname||'.'||s.relname src,nt.nspname||'.'||t.relname dst,
   string_agg(quote_ident(a.attname),',' order by k.ord) as src_cols,
   string_agg(quote_ident(b.attname),',' order by k.ord) as dst_cols
   from pg_constraint c join pg_class s on s.oid=c.conrelid join pg_namespace ns on ns.oid=s.relnamespace
   join pg_class t on t.oid=c.confrelid join pg_namespace nt on nt.oid=t.relnamespace
   cross join lateral unnest(c.conkey,c.confkey) with ordinality k(x,y,ord)
   join pg_attribute a on a.attrelid=s.oid and a.attnum=k.x
   join pg_attribute b on b.attrelid=t.oid and b.attnum=k.y
   where c.contype='f' and c.conrelid=any($1::regclass[]) and c.confrelid=any($1::regclass[])
   group by c.oid,ns.nspname,s.relname,nt.nspname,t.relname`,[names]);
 assert.ok(refs.some(r=>r.src==='public.guardian_invites'&&r.dst==='public.students'));
 for(const r of refs){
  await q('alter table '+restored.get(r.src)+' add foreign key ('+r.src_cols+') references '+restored.get(r.dst)+' ('+r.dst_cols+')');
 }
 console.log('PASS internal foreign keys:',refs.length);
 console.log('PASS synthetic encrypted snapshot, duplicate suppression, SHA256, typed restore:',table_count);
} catch(e){
 console.error('FAIL',stage,e.code||e.name,e.code==='39000'?e.message.slice(0,90):'');process.exitCode=1;
} finally{
 await db.query('rollback').catch(()=>{});
 await db.end();
 try{execFileSync('gpgconf',['--homedir',home,'--kill','gpg-agent'])}finally{
  if(/^\/dev\/shm\/qa-backup-[a-zA-Z0-9]{6}$/.test(home))rmSync(home,{recursive:true});
 }
}
