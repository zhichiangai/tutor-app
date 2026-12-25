import pg from '../../../pgcheck/node_modules/pg/lib/index.js';
import files from '../../api/lesson-files.js';
import admin from '../../api/v5-admin.js';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const socket=process.env.QA_DIR;
assert.match(socket,/^\/home\/ubuntu\/tutor-qa-1218\/temp\/qa\.\w{8}$/);
const db=new pg.Pool({host:socket,port:55494,user:'postgres',database:'postgres',allowExitOnIdle:true});
const host='tutor-preview.vercel.app',ref='q'.repeat(20);
const env={VERCEL_ENV:'preview',VERCEL_URL:host,V5_ADMIN_PREVIEW_ENABLED:'true',V4_PREVIEW_SUPABASE_PROJECT_REF:ref,V4_PREVIEW_SUPABASE_URL:'https://'+ref+'.supabase.co',V4_PREVIEW_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',V5_ADMIN_SERVICE_ROLE_KEY:'test',V5_ADMIN_OPERATOR_UIDS:randomUUID()};
const storage=new Map();
async function local(url,init){
 const path=new URL(url).pathname;
 if(path==='/auth/v1/user')return fetch('http://127.0.0.1:59991/user',init);
 if(path.startsWith('/storage/v1/object/')){
  if(init.method==='POST'){assert.ok(!storage.has(path));storage.set(path,init.body);return Response.json({})}
  return new Response(storage.get(path))
 }
 if(init.headers.apikey!=='test')return fetch('http://127.0.0.1:59992'+path.replace('/rest/v1',''),init);
 const fn=path.split('/').pop(),data=JSON.parse(init.body);
 assert.match(fn,/^[a-z_]+$/);
 const args=Object.keys(data).map((k,i)=>{assert.match(k,/^[a-z_]+$/);return k+'=> $'+(i+1)});
 const row=(await db.query('select public.'+fn+'('+args.join(',')+') as value',Object.values(data))).rows[0];
 return Response.json(row.value??null)
}
export async function wire(p){
 await p.route('**/api/lesson-files',async r=>{
  const req=r.request(),headers={...req.headers(),host,origin:'https://'+host};
  const res={setHeader(){},end(body){this.body=body}};
  await files._test.handle({method:'POST',headers,body:req.postDataJSON()},res,env,local);
  await r.fulfill({status:res.statusCode,contentType:'application/json',body:res.body})
 })
}
export async function fixtureScan(){
 const rows=(await db.query('select public.lesson_scan_queue() as q')).rows[0].q;
 assert.equal(rows.length,1);
 const f=rows[0];await db.query('select public.complete_lesson_file($1,$2,$3,$4,$5)',[f.id,f.uploader,f.bytes,f.mime,f.checksum]);
}
export async function operator(p){
 const {rows}=await db.query("select id from auth.users where email like '%@local.invalid' limit 1");
 assert.ok(rows.length);
 const client=await db.connect();
 try{
 const r=await client.query("select public.center_data('all') as result, public.lesson_capacity() as capacity,public.recovery_summary() as recovery,public.ops_health_counts() as health,public.in_person_counts() as visits");
 const {result,capacity,recovery,health,visits}=r.rows[0];
 const guard=await client.query(`select
   has_function_privilege('anon','public.visit_agreement(text,uuid,uuid,jsonb,text)','execute') as anon,
   has_function_privilege('authenticated','public.in_person_counts()','execute') as admin,
   has_table_privilege('authenticated','tutor_private.trial_notes','select') as trials,
   has_table_privilege('authenticated','tutor_private.visit_terms','update') as edits,
   exists(select from tutor_private.visit_terms where stamp<>'null'::jsonb) as stale,
   exists(select from public.find_teacher_pages('',null)) as listed`);
 assert.ok(Object.values(guard.rows[0]).every(x=>x===false));
 console.log('private grants, change invalidation and directory lock PASS');
 assert.equal(visits.locked,true);assert.equal(visits.trials,1);
 assert.equal(capacity.ready,1);
 await p.evaluate(async data=>{const {renderOps}=await import('/v2/ops-ui.js');renderOps(data)}, {...result,capacity,recovery,health,visits});
 }finally{client.release()}
}
