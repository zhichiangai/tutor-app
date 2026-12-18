// Public synthetic check. Do not return operator, database or backup details.
const {adminConfig,privilegedRpc}=require('./v5-admin')._test;
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 const cfg=adminConfig(req,process.env);
 let ok=false;
 if(req.method==='GET'&&cfg?.environment==='production'){
  try{
   const [db,auth]=await Promise.all([
    privilegedRpc(fetch,cfg,'center_health',{}),
    fetch(cfg.url+'/auth/v1/health',{headers:{apikey:cfg.publishable},redirect:'error',signal:AbortSignal.timeout(9000)})
   ]);
   ok=db===true&&auth.ok;
  }catch{}
 }
 res.statusCode=ok?200:503;
 res.end(ok?'ready':'unavailable');
};
