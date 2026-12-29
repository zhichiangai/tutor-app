// Only sealed bytes leave the production backend. No user-selected destinations.
const {createHash,timingSafeEqual,randomUUID,createHmac}=require('node:crypto');
const {adminConfig,privilegedRpc}=require('./v5-admin')._test;
const folder='1BI0K6xk604y2mclqC1QVcjbMgJaWHVg8',parent='1Xs0WF3ZDVKz-maWrTqc_QySn1NRn_-Ii';
const owner='zhichiang@rapid4grad.com';
const digest=x=>createHash('sha256').update(x).digest();
function ensure(x){if(!x)throw Error('verification failed')}
async function transfer(snapshot,env,send){
 const {at,sha,tables,cipher}=snapshot;
 ensure(/^[a-f0-9]{64}$/.test(sha)&&Number.isInteger(tables)&&tables>0);
 const bytes=Buffer.from(cipher,'base64');
 ensure(bytes.length>0&&bytes.length<=8388608&&bytes.toString('base64')===cipher.replace(/\s/g,''));
 const file='tutor-'+new Date(at).toISOString().replace(/[:.]/g,'-')+'.pgp';
 const put=await privateWriter(env,send);
 await put(file,bytes);
 await put(file+'.json',Buffer.from(JSON.stringify({at,tables,plaintextSHA256:sha,ciphertextSHA256:digest(bytes).toString('hex'),bytes:bytes.length})));
}
// Caller passes a server-generated version ID, never the account or original filename.
async function archivePortrait({id,sha,cipher},env,send){
 ensure(typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id));
 ensure(typeof sha==='string'&&/^[a-f0-9]{64}$/.test(sha));
 // PostgreSQL wraps base64 output at 76 characters. Reject noncanonical encodings.
 ensure(typeof cipher==='string'&&cipher.length<=46000);
 const encoded=cipher.replace(/\r?\n/g,'');
 const bytes=Buffer.from(encoded,'base64');
 ensure(bytes.length>0&&bytes.length<=32768&&bytes.toString('base64')===encoded);
 const put=await privateWriter(env,send);
 await put('portrait-'+id+'-'+sha+'.pgp',bytes);
}
async function privateWriter(env,send){
 const call=async(url,init={})=>{
  const r=await send(url,{...init,signal:AbortSignal.timeout(16000),redirect:'error'});
  ensure(r.ok);return r;
 };
 const auth=await (await call('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
  client_id:env.TUTOR_DRIVE_CLIENT_ID,client_secret:env.TUTOR_DRIVE_CLIENT_SECRET,
  refresh_token:env.TUTOR_DRIVE_REFRESH_TOKEN,grant_type:'refresh_token'
 })})).json();
 ensure(auth.access_token&&auth.scope==='https://www.googleapis.com/auth/drive.file');
 const headers={Authorization:'Bearer '+auth.access_token};
 const base='https://www.googleapis.com/drive/v3/files';
 const get=async path=>(await call(base+path,{headers})).json();
 const privateFile=x=>x.shared===false&&x.trashed===false&&x.owners?.length===1&&x.owners[0].emailAddress===owner;
 const dir=await get('/'+folder+'?fields=id,parents,trashed,shared,mimeType,owners(emailAddress)');
 ensure(privateFile(dir)&&dir.id===folder&&dir.parents?.[0]===parent&&dir.mimeType==='application/vnd.google-apps.folder');
 const put=async(name,body)=>{
  const q="'"+folder+"' in parents and trashed=false and name='"+name+"'";
  const result=await get('?'+new URLSearchParams({q,fields:'nextPageToken,incompleteSearch,files(id)'}));
  ensure(!result.incompleteSearch&&!result.nextPageToken&&result.files.length<=1);
  let id=result.files[0]?.id;
  if(!id){
   const boundary='backup-'+randomUUID();
   const meta=JSON.stringify({name,parents:[folder]});
   const payload=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+meta+'\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n'),body,Buffer.from('\r\n--'+boundary+'--\r\n')]);
   const uploaded=await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{
    method:'POST',headers:{...headers,'Content-Type':'multipart/related; boundary='+boundary},body:payload});
   id=(await uploaded.json()).id;
  }
  ensure(/^[a-zA-Z0-9_-]+$/.test(id||''));
  const item=await get('/'+id+'?fields=name,parents,trashed,shared,owners(emailAddress),size');
  ensure(privateFile(item)&&item.name===name&&item.parents?.[0]===folder&&Number(item.size)===body.length);
  const back=Buffer.from(await (await call(base+'/'+id+'?alt=media',{headers})).arrayBuffer());
  ensure(digest(back).equals(digest(body)));
 };
 return put;
}
async function handler(req,res,env,send){
 res.setHeader('Cache-Control','no-store');
 const end=code=>{res.statusCode=code;res.end(code===200?'verified':code===204?'':'unavailable')};
 // Vercel targets the exact production deployment host. Keep POST restore
 // reports and all administrative routes restricted to the canonical host.
 const scheduled=req.method==='GET'&&env.VERCEL_ENV==='production'&&
  /^tutor-app-v2-[a-z0-9-]+\.vercel\.app$/.test(env.VERCEL_URL||'')&&req.headers.host===env.VERCEL_URL;
 const cfg=adminConfig(scheduled?{headers:{host:'tutor.rapid4grad.com'}}:req,env);
 if(req.method==='POST'){
  if(cfg?.environment!=='production'||req.headers.origin||!/^[A-Za-z0-9_-]{43,128}$/.test(env.CRON_SECRET||''))return end(403);
  const {taken,seal,total,stamp}=req.body||{};
  if(typeof taken!=='string'||taken.length>40||!Number.isFinite(Date.parse(taken))||
    typeof seal!=='string'||!/^[a-f0-9]{64}$/.test(seal)||!Number.isSafeInteger(total)||total<1||
    !Number.isSafeInteger(stamp)||Math.abs(Date.now()-stamp)>300000)return end(400);
  const signature=createHmac('sha256',env.CRON_SECRET).update(['restore-v1',taken,seal,total,stamp].join('|')).digest('hex');
  if(!timingSafeEqual(digest(signature),digest(String(req.headers['x-restore-proof']||''))))return end(403);
  try{
   const ok=await privilegedRpc(send,cfg,'confirm_monthly_restore',{taken,seal,total});
   return end(ok===true?200:503);
  }catch{return end(503)}
 }
 if(cfg?.environment!=='production'||req.method!=='GET'||req.headers.origin||
 !/^[A-Za-z0-9_-]{43,128}$/.test(env.CRON_SECRET||'')||
 !timingSafeEqual(digest(req.headers.authorization||''),digest('Bearer '+env.CRON_SECRET))||
 !env.TUTOR_DRIVE_CLIENT_ID||!env.TUTOR_DRIVE_CLIENT_SECRET||!env.TUTOR_DRIVE_REFRESH_TOKEN)return end(403);
 const rpc=(name,args)=>privilegedRpc(send,cfg,name,args);
 let row;
 try{
  row=await rpc('claim_daily_export',{});
  if(!row)return end(204);
  await transfer(row,env,send);
  await rpc('finish_daily_export',{taken:row.at,passed:true});
  return end(200);
 }catch{
  if(row?.at)await rpc('finish_daily_export',{taken:row.at,passed:false}).catch(()=>{});
  return end(503);
 }
}
module.exports=(req,res)=>handler(req,res,process.env,fetch);
module.exports._test={transfer,handler,archivePortrait};
