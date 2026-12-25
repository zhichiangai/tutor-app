// Private V5 operator API — isolated Preview by default, Production only with
// an explicit server-side enable flag and UID allowlist.
// Never expose service credentials, JWTs, or student/payment records.
const PRODUCTION_REF='vctisuglfoxyuwlvyjee';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLISHABLE=/^sb_publishable_[A-Za-z0-9_-]+$/;
function send(res,status,payload){
 res.statusCode=status;
 for(const [key,val] of Object.entries({
  'cache-control':'no-store, max-age=0','pragma':'no-cache',
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer',
  'content-type':'application/json; charset=utf-8'
 }))res.setHeader(key,val);
 return res.end(JSON.stringify(payload));
}
function adminConfig(req,env){
 const host=String(req.headers?.host||'').toLowerCase().split(':')[0];
 const prefix=env.VERCEL_ENV==='production'?'V4_PRODUCTION_SUPABASE':'V4_PREVIEW_SUPABASE';
 const ref=env[prefix+'_PROJECT_REF']||'';
 const url=env[prefix+'_URL']||'';
 const publishable=env[prefix+'_PUBLISHABLE_KEY']||'';
 const serviceKey=env.V5_ADMIN_SERVICE_ROLE_KEY||'';
 const allowlist=(env.V5_ADMIN_OPERATOR_UIDS||'').split(',').map(x=>x.trim().toLowerCase())
   .filter(x=>UUID.test(x));
 const isolatedPreview=env.VERCEL_ENV==='preview'&&env.V5_ADMIN_PREVIEW_ENABLED==='true'&&
  /^[a-z]{20}$/.test(ref)&&ref!==PRODUCTION_REF&&url==='https://'+ref+'.supabase.co'&&
  host===String(env.VERCEL_URL||'').toLowerCase()&&host.endsWith('.vercel.app');
 const approvedProduction=env.VERCEL_ENV==='production'&&env.V5_ADMIN_PRODUCTION_ENABLED==='true'&&
  ref===PRODUCTION_REF&&url==='https://'+PRODUCTION_REF+'.supabase.co'&&
  host==='tutor.rapid4grad.com';
 if((!isolatedPreview&&!approvedProduction)||!PUBLISHABLE.test(publishable)||
    !serviceKey||allowlist.length!==1)return null;
 return {url,publishable,serviceKey,allowlist,environment:approvedProduction?'production':'preview'};
}
async function jsonFetch(fetchImpl,url,{method='GET',headers={},body}={}){
 const response=await fetchImpl(url,{
  method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),
  redirect:'error',signal:AbortSignal.timeout(10000)
 });
 const data=await response.json().catch(()=>null);
 return {ok:response.ok,status:response.status,data};
}
function isSafeReason(reason){
 return typeof reason==='string'&&reason.trim().length>=10&&reason.trim().length<=500;
}
async function authorizedCaller(req,cfg,fetchImpl){
 const value=String(req.headers?.authorization||'');
 const jwt=/^Bearer ([A-Za-z0-9_.-]+)$/.exec(value)?.[1];
 if(!jwt||jwt.length>8192)return null;
 const answer=await jsonFetch(fetchImpl,cfg.url+'/auth/v1/user',{
  headers:{apikey:cfg.publishable,authorization:'Bearer '+jwt}
 });
 const user=answer.ok?answer.data:null;
 if(!user?.id||!UUID.test(user.id)||user.is_anonymous===true)return null;
 return {id:user.id,approved:cfg.allowlist.includes(user.id.toLowerCase())};
}
async function privilegedRpc(fetchImpl,cfg,name,payload){
 const response=await jsonFetch(fetchImpl,cfg.url+'/rest/v1/rpc/'+name,{
  method:'POST',headers:{apikey:cfg.serviceKey,
    ...(!cfg.serviceKey.startsWith('sb_secret_')?{authorization:'Bearer '+cfg.serviceKey}:{}),
    'content-type':'application/json','accept':'application/json'},
  body:payload
 });
 if(!response.ok)throw Error('operator_database_unavailable');
 return response.data;
}
function decodeBody(body){
 if(body&&typeof body==='object'&&!Array.isArray(body)){
  try{body=JSON.stringify(body)}catch{return null}
 }
 if(typeof body!=='string'||Buffer.byteLength(body)>16000)return null;
 if(typeof body==='string'&&body.length<=16000){
  try{
   const parsed=JSON.parse(body);
   return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null;
  }catch{return null}
 }
 return null;
}
async function handle(req,res,{env=process.env,fetchImpl=fetch}={}){
 const cfg=adminConfig(req,env);
 if(!cfg)return send(res,404,{error:'not_available'});
 if(req.method!=='GET'&&req.method!=='POST')
  return send(res,405,{error:'method_not_allowed'});
 const ct=String(req.headers?.['content-type']||'').toLowerCase();
 if(req.method==='POST'){
  if(ct.split(';')[0].trim()!=='application/json')return send(res,415,{error:'json_required'});
  const origin=String(req.headers?.origin||'');
  const host=String(req.headers?.host||'').toLowerCase();
  if(origin!=='https://'+host)return send(res,403,{error:'origin_denied'});
  if(Number(req.headers?.['content-length']||0)>16000)
   return send(res,413,{error:'payload_too_large'});
 }
 let caller;
 try{caller=await authorizedCaller(req,cfg,fetchImpl)}
 catch{return send(res,503,{error:'identity_service_unavailable'})}
 if(!caller)return send(res,401,{error:'unauthorized'});
 if(!caller.approved)return send(res,403,{error:'operator_denied'});
 if(req.method==='GET'){
  if(String(req.url||'').split('?')[1]?.split('&').includes('access=1'))
   return send(res,200,{authorized:true,environment:cfg.environment});
  try{
   const scope=/[?]center=(live|test|all)$/.exec(String(req.url||''))?.[1];
   if(scope){
    const [data,counts,recovery,capacity,visits]=await Promise.all([
     privilegedRpc(fetchImpl,cfg,'center_data',{p_scope:scope}),
     privilegedRpc(fetchImpl,cfg,'ops_health_counts',{}).catch(()=>null),
     privilegedRpc(fetchImpl,cfg,'recovery_summary',{}).catch(()=>null),
     privilegedRpc(fetchImpl,cfg,'lesson_capacity',{}).catch(()=>null),
     privilegedRpc(fetchImpl,cfg,'in_person_counts',{}).catch(()=>null)
    ]);
    if(data?.scope!==scope||!Array.isArray(data.workspaces))throw Error();
    const keys=['expectedTables','review','lateGrants','scheduled','late','pendingCancel'];
    const health=keys.every(k=>Number.isSafeInteger(counts?.[k])&&counts[k]>=0)&&
     counts.expectedTables>0&&counts.late<=counts.scheduled?Object.fromEntries(keys.map(k=>[k,counts[k]])):null;
    return send(res,200,{...data,health,recovery,capacity,visits});
   }
   if(String(req.url||'').endsWith('?ops=1')){
    const [workspaces,ops]=await Promise.all(['v5_admin_snapshot','ops_dashboard'].map(name=>privilegedRpc(fetchImpl,cfg,name,{})));
    if(!Array.isArray(workspaces)||!ops?.checked_at)throw Error();
    return send(res,200,{workspaces,ops});
   }
   const data=await privilegedRpc(fetchImpl,cfg,'v5_admin_snapshot',{});
   return send(res,200,{workspaces:Array.isArray(data)?data:[]});
  }catch{return send(res,503,{error:'operator_database_unavailable'})}
 }
 const input=decodeBody(req.body);
 if(!input)return send(res,400,{error:'invalid_body'});
 if(['cost','ticket','notice','publish','withdraw','note','proposal'].includes(input.action)){
  if(input.confirm!=='CENTER '+input.action||JSON.stringify(input).length>8000)
   return send(res,400,{error:'confirmation_mismatch'});
  try{
   await privilegedRpc(fetchImpl,cfg,'center_action',{p_actor:caller.id,p_action:input.action,p_data:input});
   return send(res,200,{ok:true});
  }catch{return send(res,409,{error:'conflict'})}
 }
 if(['reply','announce'].includes(input.action)){
  const announcement=input.action==='announce';
  if(!announcement&&!UUID.test(String(input.id)))return send(res,400,{error:'invalid_ticket'});
  if(typeof input.body!=='string'||input.body.trim().length<2||input.body.length>(announcement?500:800)||
     input.confirm!==(announcement?'PUBLISH':'REPLY'))return send(res,400,{error:'invalid_message'});
  try{
   await privilegedRpc(fetchImpl,cfg,'ops_manage',{p_actor:caller.id,p_action:input.action,p_data:{body:input.body,id:input.id}});
   return send(res,200,{ok:true});
  }catch{return send(res,409,{error:'conflict'})}
 }
 const id=input.workspace_id;
 if(!UUID.test(String(id||''))||!isSafeReason(input.reason))
  return send(res,400,{error:'invalid_workspace_or_reason'});
 let rpcName,args,phrase,legacyPhrase=null;
 if(input.action==='grant'){
  if(!['free','pro','team'].includes(input.plan)||
    !Number.isSafeInteger(input.extra_students)||input.extra_students<0||
    input.extra_students>100000)
    return send(res,400,{error:'invalid_entitlement'});
  // Accept older operator confirmation text during the Pro -> Plus display transition.
   phrase='SET '+(input.plan==='pro'?'PLUS':input.plan.toUpperCase())+' '+id.slice(0,8);
   if(input.plan==='pro')legacyPhrase='SET PRO '+id.slice(0,8);
  rpcName='v5_admin_apply_plan';
  args={p_workspace_id:id,p_plan:input.plan,
    p_extra_students:input.extra_students,p_operator_label:caller.id,
    p_reason:input.reason.trim()};
  if(input.revision||cfg.environment==='production'){
   if(!input.revision||!['trial','manual','test','gift','education','credit'].includes(input.kind)||
    ![0,7,30,90,365].includes(input.days)||(!input.days&&input.kind==='trial'))
    return send(res,409,{error:'refresh_required'});
   rpcName='ops_manage';
   args={p_actor:caller.id,p_action:'access',p_data:input};
  }
 }else if(input.action==='gift_space'){
  if(![25,50,100].includes(input.mb)||![7,30,90].includes(input.days))return send(res,400,{error:'invalid_capacity'});
  phrase='SPACE '+id.slice(0,8)+' '+input.mb+' '+input.days;
  rpcName='gift_lesson_space';
  args={wid:id,operator_id:caller.id,mb:input.mb,days:input.days,note:input.reason.trim()};
 }else if(input.action==='release_qa'){
  if(!Number.isSafeInteger(input.expected_count)||input.expected_count<1)
   return send(res,400,{error:'invalid_expected_count'});
  phrase='RELEASE QA '+input.expected_count+' '+id.slice(0,8);
  rpcName='v5_admin_release_qa_seats';
  args={p_workspace_id:id,p_expected_count:input.expected_count,
    p_operator_user_id:caller.id,p_reason:input.reason.trim()};
 }else return send(res,400,{error:'invalid_action'});
 if(input.confirm!==phrase&&(!legacyPhrase||input.confirm!==legacyPhrase))
   return send(res,400,{error:'confirmation_mismatch'});
 try{
  const data=await privilegedRpc(fetchImpl,cfg,rpcName,args);
  return send(res,200,{ok:true,...(rpcName==='v5_admin_release_qa_seats'?
    {released:Number(data||0)}:{})});
 }catch{return send(res,409,{error:'operator_action_not_applied_check_state'})}
}
module.exports=async function v5Admin(req,res){return handle(req,res)};
module.exports._test={handle,adminConfig,privilegedRpc,authorizedCaller};
