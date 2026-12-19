const {timingSafeEqual}=require('node:crypto');
const UUID=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
async function handle(req,res,env,request){
 const reply=(code,data=null)=>{
  res.statusCode=code;
  res.setHeader('cache-control','no-store');
  res.setHeader('content-type','application/json');
  res.setHeader('x-content-type-options','nosniff');
  res.end(JSON.stringify(data));
 };
 const key=env.RENEWAL_QA_KEY,service=env.RENEWAL_QA_SERVICE_KEY;
 const url=env.V4_PRODUCTION_SUPABASE_URL;
 if(env.RENEWAL_QA_ENABLED!=='true'||env.VERCEL_ENV!=='production'||
    req.headers.host!=='tutor.rapid4grad.com'||url!=='https://vctisuglfoxyuwlvyjee.supabase.co'||
    !service||!key||key===service||!/^[A-Za-z0-9_-]{43,128}$/.test(key))return reply(503);
 if(req.method!=='POST'||req.headers.origin||req.headers['content-type']?.split(';')[0]!=='application/json')return reply(403);
 const supplied=req.headers['x-renewal-key'];
 if(typeof supplied!=='string'||Buffer.byteLength(supplied)!==key.length||
   !timingSafeEqual(Buffer.from(key),Buffer.from(supplied)))return reply(401);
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
  return reply(200,{result:await rpc.json()});
 }catch{return reply(503)}
}
module.exports=(req,res)=>handle(req,res,process.env,fetch);
module.exports._test={handle};
