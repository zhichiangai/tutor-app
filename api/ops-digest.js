const {timingSafeEqual,createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
async function handle(req,res,env,request){
 const end=(code,result=null)=>{
  res.statusCode=code;
  res.setHeader('cache-control','no-store');
  res.setHeader('content-type','application/json');
  res.setHeader('x-content-type-options','nosniff');
  res.end(JSON.stringify(result));
 };
 const key=env.TUTOR_DIGEST_SHA256, supplied=req.headers['x-tutor-digest'];
 const url=env.V4_PRODUCTION_SUPABASE_URL, service=env.V5_ADMIN_SERVICE_ROLE_KEY;
 if(env.VERCEL_ENV!=='production'||req.headers.host!=='tutor.rapid4grad.com'||
   env.V5_ADMIN_PRODUCTION_ENABLED!=='true'||url!=='https://vctisuglfoxyuwlvyjee.supabase.co'||
   !service||!key||!/^[a-f0-9]{64}$/.test(key)||key===hash(service)||key===env.RENEWAL_QA_SHA256)return end(503);
 if(req.method!=='POST'||req.headers.origin||typeof supplied!=='string'||
   !/^[A-Za-z0-9_-]{43,128}$/.test(supplied)||!timingSafeEqual(Buffer.from(key),Buffer.from(hash(supplied))))return end(403);
 try{
  const r=await request(url+'/rest/v1/rpc/ops_report_summary',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{apikey:service,authorization:'Bearer '+service,'content-type':'application/json'},body:'{}'
  });
  if(!r.ok)return end(503);
  const data=await r.json(),safe={};
  for(const k of ['joined','completed','teachers','activePlans','support','review','savedTables','expectedTables','allReview','lateGrants','lateChecks','pendingCancel']){
   if(!Number.isSafeInteger(data[k])||data[k]<0)return end(503);
   safe[k]=data[k];
  }
  for(const k of ['fromDay','throughDay']){
   if(typeof data[k]!=='string'||!/^\d{4}-\d\d-\d\d$/.test(data[k]))return end(503);
   safe[k]=data[k];
  }
  if(typeof data.backupFresh!=='boolean')return end(503);
  return end(200,{...safe,backupFresh:data.backupFresh});
 }catch{return end(503)}
}
module.exports=(req,res)=>handle(req,res,process.env,fetch);
module.exports._test={handle};
