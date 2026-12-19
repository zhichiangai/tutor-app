const {timingSafeEqual,createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
const UUID=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
// Only forward the fields needed by the delivery script for this operation.
function deliveryResult(action,channel,data){
 if(action!=='claim'&&action!=='check'){
  if(typeof data!=='boolean')throw Error();
  return data;
 }
 if(data===null)return null;
 const {recipient,attempt,day,free_on,kind,invite,role}=data;
 if(typeof recipient!=='string'||recipient.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))throw Error();
 if(action==='check'){
  if(channel!=='event'||(role===undefined&&invite===undefined))return {recipient};
  if(!['student','parent'].includes(role)||typeof invite!=='string'||!UUID.test(invite))throw Error();
  return {recipient,role,invite};
 }
 if(typeof attempt!=='string'||!UUID.test(attempt))throw Error();
 if(channel==='event'){
  if(!['student','parent','request','turn','change','hour','day','month'].includes(kind))throw Error();
  return {recipient,attempt,kind};
 }
 if(![1,3,7,30,60].includes(day)||typeof free_on!=='string'||!/^\d{4}-\d\d-\d\d$/.test(free_on))throw Error();
 return {recipient,attempt,day,free_on};
}
async function handle(req,res,env,request){
 const reply=(code,data=null)=>{
  res.statusCode=code;
  res.setHeader('cache-control','no-store');
  res.setHeader('content-type','application/json');
  res.setHeader('x-content-type-options','nosniff');
  res.end(JSON.stringify(data));
 };
 const key=env.RENEWAL_QA_SHA256;
 const service=env.RENEWAL_QA_SERVICE_KEY||
   (env.V5_ADMIN_PRODUCTION_ENABLED==='true'&&env.V5_ADMIN_SERVICE_ROLE_KEY);
 const url=env.V4_PRODUCTION_SUPABASE_URL;
 if(env.RENEWAL_QA_ENABLED!=='true'||env.VERCEL_ENV!=='production'||
    req.headers.host!=='tutor.rapid4grad.com'||url!=='https://vctisuglfoxyuwlvyjee.supabase.co'||
    !service||!key||!/^[a-f0-9]{64}$/.test(key)||key===hash(service)||
    key===hash(env.V5_ADMIN_SERVICE_ROLE_KEY||'')||key===env.TUTOR_DIGEST_SHA256)return reply(503);
 if(req.method!=='POST'||req.headers.origin||req.headers['content-type']?.split(';')[0]!=='application/json')return reply(403);
 const supplied=req.headers['x-renewal-key'];
 if(typeof supplied!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(supplied)||
   !timingSafeEqual(Buffer.from(key),Buffer.from(hash(supplied))))return reply(401);
 const {action,ticket=null,channel='renewal'}=req.body||{};
 if(channel!=='renewal'&&channel!=='event')return reply(400);
 if(channel==='event'&&env.EVENT_QA_ENABLED!=='true')return reply(503);
 if(typeof action!=='string'||!['claim','sent','unknown','check','not_started'].includes(action)||
   (action==='claim'?ticket!==null:typeof ticket!=='string'||!UUID.test(ticket))||
   Object.keys(req.body).some(k=>!['action','ticket','channel'].includes(k)))return reply(400);
 try{
  const rpc=await request(url+'/rest/v1/rpc/'+(channel==='event'?'event_qa_exchange':'renew_qa_exchange'),{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{authorization:'Bearer '+service,apikey:service,'content-type':'application/json'},
   body:JSON.stringify({action,ticket})
  });
  if(!rpc.ok)return reply(503);
  return reply(200,{result:deliveryResult(action,channel,await rpc.json())});
 }catch{return reply(503)}
}
module.exports=(req,res)=>handle(req,res,process.env,fetch);
module.exports._test={handle};
