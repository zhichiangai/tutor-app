// The card RPC determines visibility. A reference is never a bearer credential.
const {createHash}=require('node:crypto');
const {adminConfig,authorizedCaller,privilegedRpc}=require('./v5-admin')._test;
const prefix='data:image/webp;base64,',maxBytes=24576,maxBody=49152;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validId=id=>typeof id==='string'&&idPattern.test(id);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const cardFields=new Set(['slug','title','subjects','bio','photo','headline','area','method',
 'duration','trial','fees','contact','published','tone','layout','updated_at']);
function reference(value){
 if(typeof value!=='string'||value.length!==110)return null;
 const [kind,id,sha]=value.split(':');
 return kind==='portrait'&&validId(id)&&/^[0-9a-f]{64}$/.test(sha)?{id,sha}:null;
}

// Exactly one lossy VP8 keyframe. No extra RIFF chunks (metadata, animation, etc.).
function validWebp(bytes){
 if(bytes.length<32||bytes.length>maxBytes||bytes.toString('latin1',0,4)!=='RIFF'||
    bytes.toString('latin1',8,16)!=='WEBPVP8 '||bytes.readUInt32LE(4)+8!==bytes.length)return false;
 const len=bytes.readUInt32LE(16);
 return len>=11&&20+len+(len%2)===bytes.length&&(len%2===0||bytes[bytes.length-1]===0)&&
  (bytes[20]&1)===0&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42&&
  bytes.readUInt16LE(26)===256&&bytes.readUInt16LE(28)===256;
}
function decodePhoto(value){
 if(typeof value!=='string'||!value.startsWith(prefix)||value.length>prefix.length+maxBytes/3*4)return null;
 const payload=value.slice(prefix.length),bytes=Buffer.from(payload,'base64');
 return validWebp(bytes)&&bytes.toString('base64')===payload?bytes:null;
}

function storage(cfg,send){
 const bucket=cfg.url+'/storage/v1/object/tutor-portraits';
 const admin={apikey:cfg.serviceKey,...(!cfg.serviceKey.startsWith('sb_secret_')?{authorization:'Bearer '+cfg.serviceKey}:{})};
 async function bucketConfig(create=false){
  const options={id:'tutor-portraits',name:'tutor-portraits',public:false,file_size_limit:maxBytes,allowed_mime_types:['image/webp']};
  return send(cfg.url+'/storage/v1/bucket'+(create?'':'/'+options.id),{
   method:create?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{...admin,'content-type':'application/json'},body:create?JSON.stringify(options):undefined
  });
 }
 async function missing(response){
  if(response.status===404)return true;
  if(response.status!==400)return false;
  const error=await response.json();
  return [404,'404'].includes(error?.statusCode)&&error.message==='Bucket not found';
 }
 async function request(method,id,bytes){
  if(!validId(id))throw Error();
  const remove=method==='DELETE',key=id+'.webp';
  const result=await send(remove?bucket:bucket+'/'+key,{
   method,redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{...admin,
    ...(remove?{'content-type':'application/json'}:method==='POST'?{'content-type':'image/webp','x-upsert':'false'}:{})},
   body:remove?JSON.stringify({prefixes:[key]}):bytes
  });
  if(!result.ok)throw Error();
  return result;
 }
 return {
  async ensurePrivate(){
   let response=await bucketConfig();
   if(!response.ok&&await missing(response)){
    const created=await bucketConfig(true);
    // A concurrent first upload may have created the same bucket.
    if(!created.ok&&created.status!==409&&!(created.status===400&&
       String((await created.json())?.statusCode)==='409'))throw Error();
    response=await bucketConfig();
   }
   if(!response.ok)throw Error();
   const info=await response.json();
   if(info?.id!=='tutor-portraits'||info.name!=='tutor-portraits'||info.public!==false||
      info.file_size_limit!==maxBytes||!Array.isArray(info.allowed_mime_types)||
      info.allowed_mime_types.length!==1||info.allowed_mime_types[0]!=='image/webp')throw Error();
  },
  write:(id,bytes)=>request('POST',id,bytes),
  remove:id=>request('DELETE',id),
  async read(id,sha){
   const result=await request('GET',id);
   if(Number(result.headers?.get?.('content-length'))>maxBytes)throw Error();
   const bytes=Buffer.from(await result.arrayBuffer());
   if(!validWebp(bytes)||digest(bytes)!==sha)throw Error();
   return bytes;
  }
 };
}
async function visibleReference(req,body,cfg,send){
 const mine=body.op==='mine';
 const result=await send(cfg.url+'/rest/v1/rpc/'+(mine?'my_teacher_page':'open_brand'),{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{'content-type':'application/json',apikey:cfg.publishable,...(mine?{authorization:req.headers.authorization}:{})},
  body:JSON.stringify(mine?{}:{handle:body.handle,studio_page:false})
 });
 if(!result.ok)throw Error();
 const page=await result.json();
 const photo=mine?page?.appearance?.photo:page?.photo;
 return photo===body.photo?reference(photo):null;
}

function failureCode(error){
 switch(error){
  case 'limit':return 429;
  case 'capacity':return 507;
  case 'stale':case 'duplicate':case 'conflict':return 409;
  case 'denied':case 'forbidden':return 403;
  case 'invalid':return 400;
  default:return 503;
 }
}
async function handle(req,res,env=process.env,send=fetch,archive=require('./backup-drive')._test.archivePortrait){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Type','application/json; charset=utf-8');
 const end=(code,data={})=>{res.statusCode=code;return res.end(JSON.stringify(data))};
 const cfg=adminConfig(req,env);
 if(!cfg)return end(404);
 if(req.method!=='POST')return end(405);
 if(req.headers.origin!=='https://'+req.headers.host||req.headers.host.includes(':'))return end(403);
 if(String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json')return end(415);
 let body;
 try{
  const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);
  if(Number(req.headers['content-length'])>maxBody||Buffer.byteLength(raw)>maxBody)return end(413);
  body=JSON.parse(raw);
 }catch{return end(400)}
 if(!record(body)||!['public','mine','save'].includes(body.op))return end(400);
 const store=storage(cfg,send);
 let uploaded=null,committing=false;
 try{
  if(body.op==='public'&&(typeof body.handle!=='string'||!/^[a-z][a-z0-9-]{2,39}$/.test(body.handle)))return end(400);
  const caller=body.op==='public'?null:await authorizedCaller(req,cfg,send);
  if(body.op!=='public'&&!caller)return end(401);
  if(body.op!=='save'){
   if(!reference(body.photo))return end(400);
   const ref=await visibleReference(req,body,cfg,send);
   if(!ref)return end(404);
   const data=await store.read(ref.id,ref.sha);
   return end(200,{image:prefix+data.toString('base64')});
  }

  const {draft}=body;
  if(!record(draft)||Object.keys(draft).some(k=>!cardFields.has(k)))return end(400);
  const removing=draft.photo==='',bytes=removing?null:decodePhoto(draft.photo);
  if(!removing&&!bytes)return end(400);
  const actor=caller.id,fields={...draft,photo:''};
  const prepared=await privilegedRpc(send,cfg,'portrait_prepare',{
   actor,draft:fields,payload:bytes?bytes.toString('base64'):''
  });
  if(prepared?.error)return end(failureCode(prepared.error));
  const {ticket,sha,cipher,previous}=prepared||{};
  if(!validId(ticket)||sha!==(bytes?digest(bytes):''))return end(503);
  const prior=reference(previous);
  const photo=bytes?'portrait:'+ticket+':'+sha:'';
  if(bytes){
   if(prior?.id===ticket||typeof cipher!=='string'||!cipher||cipher.length>46000)return end(503);
   await store.ensurePrivate();
   await store.write(ticket,bytes);
   uploaded=ticket;
   if(!(await store.read(ticket,sha)).equals(bytes))throw Error();
   await archive({id:ticket,sha,cipher},env,send);
  }else if(cipher!=='')return end(503);

  // Once commit is sent, a timeout is ambiguous. Do not roll back either
  // object on an error here, since the card may already point at the new one.
  committing=true;
  const page=await privilegedRpc(send,cfg,'portrait_commit',{actor,ticket,draft:fields});
  if(page?.error){
   // These are explicit transaction rollbacks. A timeout or an unexpected
   // response can also follow a successful commit, so never infer failure.
   if(uploaded&&['stale','duplicate'].includes(page.error))await store.remove(uploaded).catch(()=>{});
   return end(failureCode(page.error));
  }
  if(page?.appearance?.photo!==photo)return end(503);
  if(prior&&prior.id!==ticket)await store.remove(prior.id).catch(()=>{});
  return end(200,{page});
 }catch{
  if(uploaded&&!committing)await store.remove(uploaded).catch(()=>{});
  return end(503);
 }
}
module.exports=(req,res)=>handle(req,res);
module.exports._test={handle};
