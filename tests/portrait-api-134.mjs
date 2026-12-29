// All HTTP destinations, identities, image headers and RPC results are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const {handle}=createRequire(import.meta.url)('../api/teacher-portrait.js')._test;
const owner='11111111-1111-4111-8111-111111111111';
const ticket='22222222-2222-4222-8222-222222222222';
const old='33333333-3333-4333-8333-333333333333';
const host='portrait-test.vercel.app',project='abcdefghijklmnopqrst';
const url='https://'+project+'.supabase.co';
const env={
 VERCEL_ENV:'preview',VERCEL_URL:host,V5_ADMIN_PREVIEW_ENABLED:'true',
 V4_PREVIEW_SUPABASE_PROJECT_REF:project,V4_PREVIEW_SUPABASE_URL:url,
 V4_PREVIEW_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',
 V5_ADMIN_SERVICE_ROLE_KEY:'sb_secret_synthetic',V5_ADMIN_OPERATOR_UIDS:old
};
const headers={host,origin:'https://'+host,authorization:'Bearer synthetic.jwt',
 'content-type':'application/json; charset=utf-8'};
const bucket={id:'tutor-portraits',name:'tutor-portraits',public:false,
 file_size_limit:24576,allowed_mime_types:['image/webp']};
const prefix='data:image/webp;base64,';
function sample(n=52){
 const b=Buffer.alloc(n);
 b.write('RIFF');b.writeUInt32LE(n-8,4);b.write('WEBPVP8 ',8);
 b.writeUInt32LE(n-20,16);b[20]=0x30;b.set([157,1,42],23);
 b.writeUInt16LE(256,26);b.writeUInt16LE(256,28);
 return b;
}
const digest=b=>createHash('sha256').update(b).digest('hex');
const bytes=sample(),payload=bytes.toString('base64'),image=prefix+payload;
const sha=digest(bytes),photo='portrait:'+ticket+':'+sha,previous='portrait:'+old+':'+sha;
const slug='test-teacher',cipher='synthetic-cipher';
const draft={slug,title:'測試',bio:'測試文字',subjects:'算術',photo:image,published:false};
const page={slug,appearance:{photo},published:false,updated_at:'2026-12-29T08:00:00Z'};
const save={op:'save',draft},mine={op:'mine',photo},visit={op:'public',photo,handle:slug};
const permit={ticket,sha,cipher,previous};
const json=(data,status=200)=>({status,ok:status>=200&&status<300,json:async()=>data});
async function invoke(body,overrides={}){
 const calls=[],errors=[];
 const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v},end(s){this.data=JSON.parse(s)}};
 const req={method:overrides.method||'POST',body,headers:{...headers,...overrides.headers}};
 const steps={
  verify:json({id:owner}),mine:json(page),public:json({slug,photo}),prepare:json(permit),
  check:json(bucket),create:json({}),write:json({}),commit:json(page),remove:json({}),
  read:{ok:true,arrayBuffer:async()=>bytes},...overrides.steps
 };
 const paths={
  'GET /auth/v1/user':'verify','POST /rest/v1/rpc/my_teacher_page':'mine',
  'POST /rest/v1/rpc/open_brand':'public','POST /rest/v1/rpc/portrait_prepare':'prepare',
  'POST /rest/v1/rpc/portrait_commit':'commit','GET /storage/v1/bucket/tutor-portraits':'check',
  'POST /storage/v1/bucket':'create','DELETE /storage/v1/object/tutor-portraits':'remove',
  ['POST /storage/v1/object/tutor-portraits/'+ticket+'.webp']:'write',
  ['GET /storage/v1/object/tutor-portraits/'+ticket+'.webp']:'read'
 };
 async function send(target,init){
  const op=paths[init.method+' '+target.slice(url.length)];
  if(!op||!target.startsWith(url+'/')||init.redirect!=='error')errors.push('unexpected destination or method');
  const user=op==='verify'||op==='mine',service=!user&&op!=='public';
  if(init.headers.apikey!==(service?env.V5_ADMIN_SERVICE_ROLE_KEY:env.V4_PREVIEW_SUPABASE_PUBLISHABLE_KEY)||
    init.headers.authorization!==(user?headers.authorization:undefined))errors.push('wrong credential boundary');
  calls.push({op,body:typeof init.body==='string'?JSON.parse(init.body):init.body,headers:init.headers});
  const step=steps[op];
  return typeof step==='function'?step():step;
 }
 async function archive(data,config,sender){
  calls.push({op:'archive',body:data});
  if(config!==env||send!==sender)errors.push('wrong archive context');
  if(overrides.archiveError)throw Error(cipher);
 }
 await handle(req,res,overrides.env||env,send,archive);
 assert.deepEqual(errors,[]);
 assert.equal(res.headers['x-content-type-options'],'nosniff');
 assert.match(res.headers['cache-control'],/private,\s*no-store/);
 assert.match(res.headers['content-type'],/^application\/json/);
 if(res.statusCode!==200)assert.deepEqual(res.data,{});
 return {code:res.statusCode,data:res.data,calls,ops:calls.map(c=>c.op),find:name=>calls.find(x=>x.op===name)};
}

test('限制部署環境、同來源、JSON 格式、大小及登入身分',async()=>{
 for(const [data,options,status] of [
  [save,{env:{}},404],[save,{method:'GET'},405],[save,{headers:{origin:'https://invalid.test'}},403],
  [save,{headers:{origin:undefined}},403],[save,{headers:{'content-type':'application/jsonp'}},415],
  [save,{headers:{'content-length':'999999'}},413],[{...save,x:'大'.repeat(20000)},{},413],
  ['{',{},400],[[],{},400],[{op:'remove',id:old},{},400],[mine,{headers:{authorization:''}},401],
  [save,{headers:{authorization:undefined}},401]
 ]){
  const r=await invoke(data,options);
  assert.equal(r.code,status);assert.deepEqual(r.ops,[]);
 }
 for(const actor of [null,{id:'invalid'},{id:owner,is_anonymous:true}]){
  const r=await invoke(save,{steps:{verify:json(actor)}});
  assert.equal(r.code,401);assert.deepEqual(r.ops,['verify']);
 }
});

test('私人查詢帶本人登入憑證，公開查詢只帶發布用金鑰及精確個人代稱',async()=>{
 const r=await invoke(mine);
 assert.deepEqual(r.ops,['verify','mine','read']);assert.deepEqual(r.find('mine').body,{});
 assert.deepEqual(r.data,{image});
 for(const auth of [undefined,headers.authorization]){
  const out=await invoke(JSON.stringify(visit),{headers:{authorization:auth}});
  assert.deepEqual(out.ops,['public','read']);
  assert.deepEqual(out.find('public').body,{handle:slug,studio_page:false});
  assert.deepEqual(out.data,{image});
 }
});
test('未發布、他人照片、錯誤欄位與失效參照都不讀取儲存空間',async()=>{
 for(const [data,wrong] of [[visit,null],[visit,{appearance:{photo}}],[visit,{photo:previous}],
  [mine,{photo}],[mine,{appearance:{photo:previous}}],[mine,null]]){
  const r=await invoke(data,{steps:{[data.op]:json(wrong)}});
  assert.equal(r.code,404);assert.ok(!r.ops.includes('read'));
 }
 for(const input of [image,photo.toUpperCase(),photo+'\n',photo.replace('-4222-','-3222-'),
   photo.replace('-8222-','-6222-'),photo.replace(sha,'../file'),[photo]]){
  const r=await invoke({...visit,photo:input});
  assert.equal(r.code,400);assert.deepEqual(r.ops,[]);
 }
 for(const handle of ['','abc/../x','Upper','h'.repeat(41),null]){
  const r=await invoke({...visit,handle});assert.equal(r.code,400);assert.deepEqual(r.ops,[]);
 }
});
test('讀取會驗證 SHA、長度與 WebP 結構，損壞資料不回傳',async()=>{
 for(const corrupt of [sample(72),Buffer.alloc(30),Buffer.alloc(26000)]){
  const r=await invoke(visit,{steps:{read:{ok:true,arrayBuffer:async()=>corrupt}}});
  assert.equal(r.code,503);
 }
 const invalid=Buffer.alloc(128),ref='portrait:'+ticket+':'+digest(invalid);
 const r=await invoke({...visit,photo:ref},{steps:{public:json({photo:ref}),read:{ok:true,arrayBuffer:async()=>invalid}}});
 assert.equal(r.code,503);
});
test('只接收正規 Base64 單幀 256 方形 WebP，不允許送入舊參照、任意網址或管理欄位',async()=>{
 const rejected=[photo,null,{},'https://invalid.test','data:image/jpeg;base64,'+payload,
  prefix+payload+'\n',prefix+sample(24578).toString('base64'),prefix+'AAAA'];
 for(const i of [0,4,8,12,15,16,20,23,24,26,28]){
  const bad=sample();bad[i]^=1;rejected.push(prefix+bad.toString('base64'));
 }
 for(const change of [...rejected.map(photo=>({photo})),{owner_id:old},{listed:true}]){
  const r=await invoke({op:'save',draft:{...draft,...change}});
  assert.equal(r.code,400);assert.deepEqual(r.ops,['verify']);
 }
 const boundary=await invoke({op:'save',draft:{...draft,photo:prefix+sample(24576).toString('base64')}},
  {steps:{prepare:json({error:'limit'})}});
 assert.equal(boundary.code,429);
});
test('先讀回核對，再封存密文、提交名片、清除舊照，兩次傳入同份無圖片草稿',async()=>{
 const r=await invoke({...save,actor:old,ticket:old,previous:photo});
 assert.equal(r.code,200);assert.deepEqual(r.data,{page});
 assert.deepEqual(r.ops,['verify','prepare','check','write','read','archive','commit','remove']);
 const fields={...draft,photo:''};
 assert.deepEqual(r.find('prepare').body,{actor:owner,draft:fields,payload});
 assert.deepEqual(r.find('commit').body,{actor:owner,ticket,draft:fields});
 assert.deepEqual(r.find('archive').body,{id:ticket,sha,cipher});
 assert.deepEqual(r.find('write').body,bytes);
 assert.equal(r.find('write').headers['x-upsert'],'false');
 assert.equal(r.find('write').headers['content-type'],'image/webp');
 assert.deepEqual(r.find('remove').body,{prefixes:[old+'.webp']});
});
test('只有明確缺少私有桶才建立，建立後重新讀取並驗證',async()=>{
 for(const first of [json({},404),json({statusCode:'404',message:'Bucket not found'},400)]){
  const checks=[first,json(bucket)];
  const r=await invoke(save,{steps:{check:()=>checks.shift()}});
  assert.equal(r.code,200);
  assert.deepEqual(r.ops.slice(2,6),['check','create','check','write']);
  assert.deepEqual(r.find('create').body,bucket);
 }
 for(const create of [json({},409),json({statusCode:'409'},400)]){
  const concurrent=[json({},404),json(bucket)];
  const r=await invoke(save,{steps:{check:()=>concurrent.shift(),create}});
  assert.equal(r.code,200);assert.deepEqual(r.ops.slice(2,6),['check','create','check','write']);
 }
 const checks=[json({},404),json({...bucket,public:true})];
 const bad=await invoke(save,{steps:{check:()=>checks.shift()}});
 assert.equal(bad.code,503);assert.deepEqual(bad.ops,['verify','prepare','check','create','check']);
});
test('桶權限、型別或容量不符及無權限時禁止變更',async()=>{
 const incompatible=[{public:true},{public:null},{id:'other'},{name:'bad'},{file_size_limit:24577},
  {allowed_mime_types:['image/webp','image/jpeg']},{allowed_mime_types:null}];
 for(const check of [...incompatible.map(v=>json({...bucket,...v})),json({},403),json({},500),
   json({statusCode:404,message:'Other error'},400),json({statusCode:403,message:'Bucket not found'},400)]){
  const r=await invoke(save,{steps:{check}});assert.equal(r.code,503);assert.deepEqual(r.ops,['verify','prepare','check']);
 }
});
test('移除照片只提交空照片，不建桶、不備份、不接收前端刪除路徑',async()=>{
 const clean={...page,appearance:{photo:''}};
 for(const value of [previous,photo,null,'../../asset',image]){
  const r=await invoke({op:'save',draft:{...draft,photo:''},previous},{
   steps:{prepare:json({ticket,sha:'',cipher:'',previous:value}),commit:json(clean)}
  });
  assert.equal(r.code,200);
  assert.deepEqual(r.ops,['verify','prepare','commit',...(value===previous?['remove']:[])]);
  if(value===previous)assert.deepEqual(r.find('remove').body,{prefixes:[old+'.webp']});
  assert.equal(r.find('prepare').body.payload,'');
 }
});
test('保留配額、衝突與權限錯誤狀態，伺服器不回傳原始錯誤',async()=>{
 for(const [error,code] of [['stale',409],['limit',429],['capacity',507],['denied',403],['unexpected',503]]){
  const r=await invoke(save,{steps:{prepare:json({error,debug:cipher})}});
  assert.equal(r.code,code);assert.deepEqual(r.ops,['verify','prepare']);
 }
 for(const bad of [{ticket:'../bad'},{ticket:ticket.toUpperCase().replace('2','X')},{sha:'0'.repeat(64)},
   {cipher:''},{previous:photo}]){
  const r=await invoke(save,{steps:{prepare:json({...permit,...bad})}});
  assert.equal(r.code,503);assert.deepEqual(r.ops,['verify','prepare']);
 }
});
test('未確認上傳成功不清除；讀回或備份失敗只清除本次已上傳的新檔',async()=>{
 const disconnected=()=>{throw Error(cipher)};
 for(const write of [disconnected,json({},409)]){
  const r=await invoke(save,{steps:{write}});
  assert.equal(r.code,503);assert.deepEqual(r.ops,['verify','prepare','check','write']);
 }
 for(const options of [{steps:{read:disconnected}},{steps:{read:{ok:true,arrayBuffer:async()=>sample(64)}}},{archiveError:true}]){
  const r=await invoke(save,options);
  assert.equal(r.code,503);assert.ok(!r.ops.includes('commit'));
  assert.deepEqual(r.find('remove').body,{prefixes:[ticket+'.webp']});
 }
});
test('確認交易因版本衝突或重複網址回滾，只清除這次暫存的新物件',async()=>{
 for(const error of ['stale','duplicate']){
  const r=await invoke(save,{steps:{commit:json({error})}});
  assert.equal(r.code,409);assert.deepEqual(r.ops.slice(-2),['commit','remove']);
  assert.deepEqual(r.find('remove').body,{prefixes:[ticket+'.webp']});
 }
});
test('提交後若斷線、逾時或回傳舊照，保留兩份物件；已提交的成功結果不因清理失敗而重送',async()=>{
 for(const commit of [()=>{throw Error(cipher)},json(null),json({appearance:{photo:previous}}),json({error:'unavailable'})]){
  const r=await invoke(save,{steps:{commit}});
  assert.ok([503,409].includes(r.code));assert.equal(r.ops.at(-1),'commit');
 }
 const r=await invoke(save,{steps:{remove:json({},503)}});
 assert.equal(r.code,200);assert.deepEqual(r.data,{page});
});
