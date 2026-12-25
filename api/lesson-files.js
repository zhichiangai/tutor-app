const {adminConfig,privilegedRpc,authorizedCaller}=require('./v5-admin')._test;
const {createHmac,timingSafeEqual}=require('node:crypto');
const size=3000000,uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const valid=(i,n)=>Number.isSafeInteger(i)&&i>=0&&i<Math.ceil(n/size);
async function handle(req,res,env=process.env,send=fetch){
 res.setHeader('Cache-Control','private,no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 const end=(code,data={})=>{res.statusCode=code;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))};
 const cfg=adminConfig(req,env);
 if(!cfg||req.method!=='POST'||!/^application\/json\b/i.test(req.headers['content-type']||''))return end(403);
 const b=req.body||{}, {op,id,index,mode}=b;
 const rpc=(name,args)=>privilegedRpc(send,cfg,name,args);
 const object=async(method,key,body)=>{
  const r=await send(cfg.url+'/storage/v1/object/tutor-private/'+key,{method,body,redirect:'error',signal:AbortSignal.timeout(25000),
   headers:{apikey:cfg.serviceKey,...(!cfg.serviceKey.startsWith('sb_secret_')?{authorization:'Bearer '+cfg.serviceKey}:{}),'content-type':method==='DELETE'?'application/json':'application/octet-stream','x-upsert':'false'}});
  if(!r.ok)throw Error('storage');return r
 };
 const read=async n=>{
  if(!valid(index,n))return end(400);
  const r=await object('GET',id+'/'+index);
  const data=Buffer.from(await r.arrayBuffer());
  if(data.length!==Math.min(size,n-size*index))throw Error('length');
  return end(200,{part:data.toString('base64')})
 };
 try{
  if(op==='scan'){
   if(req.headers.origin||!env.CRON_SECRET||typeof b.stamp!=='number'||Math.abs(Date.now()-b.stamp)>120000)return end(403);
   const mac=createHmac('sha256',env.CRON_SECRET).update('scan-v1|'+JSON.stringify(b)).digest('hex');
   const sig=req.headers['x-scan-proof'];
   if(!/^[a-f0-9]{64}$/.test(sig||'')||!timingSafeEqual(Buffer.from(sig),Buffer.from(mac)))return end(403);
   const rows=await rpc('lesson_scan_queue',{});
   if(b.task==='list')return end(200,{rows});
   const row=rows.find(x=>x.id===id);if(!row||!uuid.test(id))return end(404);
   if(b.task==='reject'){
    await object('DELETE','',JSON.stringify({prefixes:Array.from({length:Math.ceil(row.bytes/size)},(_,i)=>id+'/'+i)}));
    if(!await rpc('reject_lesson_file',{fid:id}))throw Error();
    return end(200)
   }
   if(row.state!=='queued')return end(403);
   if(b.task==='read')return await read(row.bytes);
   if(b.task==='clean'&&row.checksum===b.hash){
    await rpc('complete_lesson_file',{fid:id,actor:row.uploader,actual_size:row.bytes,actual_type:row.mime,clean_hash:b.hash});
    return end(200)
   }
   return end(400)
  }
  if(req.headers.origin!=='https://'+req.headers.host)return end(403);
  const user=await authorizedCaller(req,cfg,send);if(!user)return end(401);
  const actor=user.id;
  const allowed=cfg.environment!=='production'||env.TUTOR_FILES_RELEASE==='open'||
   (env.TUTOR_FILES_TESTERS||'').split(',').includes(require('node:crypto').createHash('sha256').update(actor).digest('hex'));
  if(op==='access')return end(200,{allowed,trial:allowed&&env.TUTOR_FILES_RELEASE!=='open'});
  if(!allowed)return end(403);
  if(op==='reserve'){
   if(!uuid.test(b.sid)||typeof b.label!=='string'||!b.label.trim()||b.label.length>120||/[\x00-\x1f/\\:\u202a-\u202e\u2066-\u2069]/.test(b.label)||
   !({'application/pdf':/\.pdf$/i,'image/png':/\.png$/i,'image/jpeg':/\.jpe?g$/i,'image/webp':/\.webp$/i}[b.mime]?.test?.(b.label))||
   !Number.isSafeInteger(b.bytes)||b.bytes<1||b.bytes>50000000||typeof b.family!=='boolean'||
   !['image/png','image/jpeg','image/webp','application/pdf'].includes(b.mime))return end(400);
   // Only linked students can create new attachments. Existing files remain readable.
   if(b.family)return end(403);
   const check=await send(cfg.url+'/rest/v1/rpc/lesson_upload_targets?select=id&id=eq.'+b.sid,{
    method:'POST',redirect:'error',headers:{apikey:cfg.publishable,authorization:req.headers.authorization,'Content-Type':'application/json'},
    body:JSON.stringify({mode:'student'})
   });
   if(!check.ok)return end(503);
   const targets=await check.json();
   if(!Array.isArray(targets)||!targets.some(t=>t.id===b.sid))return end(403);
   const fid=await rpc('reserve_lesson_file',{actor,sid:b.sid,filename:b.label,media:b.mime,size_bytes:b.bytes,for_family:b.family});
   return end(200,{id:fid})
  }
  if(!uuid.test(id))return end(400);
  if(op==='part'){
   const n=await rpc('lesson_file_reservation',{actor,fid:id});
   if(!valid(index,n)||typeof b.part!=='string'||b.part.length>4000000)return end(400);
   const data=Buffer.from(b.part,'base64');
   if(data.length!==Math.min(size,n-index*size)||data.toString('base64')!==b.part)return end(400);
   await object('POST',id+'/'+index,data);
   return end(200)
  }
  if(op==='queue'&&/^[a-f0-9]{64}$/.test(b.hash)){
   const total=await rpc('lesson_file_reservation',{actor,fid:id});
   if(!total)return end(409);
   const sum=require('node:crypto').createHash('sha256');
   for(let i=0;i<Math.ceil(total/size);i++){
    const data=Buffer.from(await (await object('GET',id+'/'+i)).arrayBuffer());
    if(data.length!==Math.min(size,total-size*i))return end(409);
    sum.update(data);
   }
   if(sum.digest('hex')!==b.hash)return end(409);
   return end(await rpc('queue_lesson_file',{actor,fid:id,hash:b.hash})?200:409)
  }
  if(op==='download'&&['teacher','student','parent'].includes(mode)){
   const r=await send(cfg.url+'/rest/v1/rpc/lesson_file_list',{method:'POST',redirect:'error',headers:{authorization:req.headers.authorization,apikey:cfg.publishable,'content-type':'application/json'},body:JSON.stringify({mode})});
   if(!r.ok)return end(403);
   const row=(await r.json()).find(x=>x.id===id);
   if(!row)return end(403);
   return await read(row.bytes)
  }
  return end(400)
 }catch{return end(503)}
}
module.exports=(req,res)=>handle(req,res);
module.exports._test={handle};
