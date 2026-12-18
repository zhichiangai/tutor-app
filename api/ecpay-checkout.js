const crypto=require('node:crypto');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function send(res,status,payload){
 res.statusCode=status;res.setHeader('cache-control','no-store, max-age=0');
 res.setHeader('x-content-type-options','nosniff');
 res.setHeader('content-type','application/json; charset=utf-8');
 return res.end(JSON.stringify(payload));
}
function ecpayMac(params,hashKey,hashIv){
 const entries=Object.entries(params).filter(([key])=>key.toLowerCase()!=='checkmacvalue')
  .sort(([a],[b])=>a.toLowerCase()<b.toLowerCase()?-1:a.toLowerCase()>b.toLowerCase()?1:0);
 const raw='HashKey='+hashKey+'&'+entries.map(([key,value])=>key+'='+String(value)).join('&')+'&HashIV='+hashIv;
 const encoded=encodeURIComponent(raw).toLowerCase().replace(/%20/g,'+')
  .replace(/%2d/g,'-').replace(/%5f/g,'_').replace(/%2e/g,'.')
  .replace(/%21/g,'!').replace(/%2a/g,'*').replace(/%28/g,'(').replace(/%29/g,')');
 return crypto.createHash('sha256').update(encoded,'utf8').digest('hex').toUpperCase();
}
function bodyObject(body){
 if(body&&typeof body==='object'&&!Array.isArray(body))return body;
 if(typeof body==='string'&&body.length<12000){try{return JSON.parse(body)}catch{return null}}
 return null;
}
async function handle(req,res,{env=process.env,fetchImpl=fetch,now=()=>new Date()}={}){
 if(req.method!=='POST')return send(res,405,{error:'method_not_allowed'});
 const host=String(req.headers?.host||'').toLowerCase().split(':')[0];
 const origin=String(req.headers?.origin||'');
 if(!origin||new URL(origin).host.toLowerCase()!==String(req.headers?.host||'').toLowerCase())
  return send(res,403,{error:'origin_denied'});
 if(Number(req.headers?.['content-length']||0)>8000)return send(res,413,{error:'payload_too_large'});
 if(env.VERCEL_ENV!=='production'||env.ECPAY_ENV!=='production'||host!=='tutor.rapid4grad.com')
  return send(res,503,{error:'production_payment_not_enabled'});
 const config={url:env.V4_PRODUCTION_SUPABASE_URL||'',
  publishable:env.V4_PRODUCTION_SUPABASE_PUBLISHABLE_KEY||'',
  merchant:env.ECPAY_MERCHANT_ID||'',hashKey:env.ECPAY_HASH_KEY||'',hashIv:env.ECPAY_HASH_IV||''};
 if(!/^https:\/\/[a-z]{20}\.supabase\.co$/.test(config.url)||
   !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishable)||
   !/^[A-Za-z0-9]{1,10}$/.test(config.merchant)||config.hashKey.length<8||config.hashIv.length<8)
  return send(res,503,{error:'payment_setup_unavailable'});
 const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(String(req.headers?.authorization||''))?.[1];
 if(!token)return send(res,401,{error:'login_required'});
 const input=bodyObject(req.body),plan=input?.plan_code;
 if(!['pro','team'].includes(plan))return send(res,400,{error:'invalid_plan'});
 let identity;
 try{
  const r=await fetchImpl(config.url+'/auth/v1/user',{headers:{apikey:config.publishable,authorization:'Bearer '+token},redirect:'error'});
  identity=r.ok?await r.json():null;
 }catch{return send(res,503,{error:'identity_service_unavailable'})}
 if(!identity?.id||!UUID.test(identity.id)||identity.is_anonymous===true)return send(res,401,{error:'login_required'});
 let order;
 try{
  const r=await fetchImpl(config.url+'/rest/v1/rpc/v57_start_plan_checkout',{
   method:'POST',redirect:'error',headers:{apikey:config.publishable,authorization:'Bearer '+token,
    'content-type':'application/json'},body:JSON.stringify({p_plan_code:plan})
  });
  order=r.ok?await r.json():null;
 }catch{return send(res,503,{error:'order_service_unavailable'})}
 const amount=plan==='pro'?99:399;
 if(!order||!/^T[A-F0-9]{19}$/.test(order.merchant_trade_no||'')||
   order.plan_code!==plan||order.amount_twd!==amount)return send(res,409,{error:'order_not_ready'});
 const gateway=env.ECPAY_ENV==='production'?
  'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5':
  'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5';
 const base='https://'+host;
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now());
 const get=k=>parts.find(x=>x.type===k)?.value||'00';
 const fields={MerchantID:config.merchant,MerchantTradeNo:order.merchant_trade_no,
  MerchantTradeDate:get('year')+'/'+get('month')+'/'+get('day')+' '+get('hour')+':'+get('minute')+':'+get('second'),
  PaymentType:'aio',TotalAmount:amount,TradeDesc:'Tutor plan subscription',
  ItemName:plan==='pro'?'Tutor Plus monthly subscription':'Tutor Team monthly subscription',
  ReturnURL:base+'/api/ecpay-notify',PeriodReturnURL:base+'/api/ecpay-notify',
  ClientBackURL:base+'/v2/index.html?billing=returned',ChoosePayment:'Credit',
  EncryptType:1,PeriodAmount:amount,PeriodType:'M',Frequency:1,ExecTimes:999};
 fields.CheckMacValue=ecpayMac(fields,config.hashKey,config.hashIv);
 return send(res,200,{gateway:gateway,fields:fields});
}
// Closed beta: even populated gateway settings must not enable live payment.
module.exports=async(req,res)=>send(res,503,{error:'closed_beta'});
module.exports._test={handle,ecpayMac};
