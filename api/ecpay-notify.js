const {ecpayMac}=require('./ecpay-checkout')._test;
function send(res,status,text){
 res.statusCode=status;res.setHeader('cache-control','no-store, max-age=0');
 res.setHeader('content-type','text/plain; charset=utf-8');return res.end(text);
}
function parseBody(body){
 if(typeof body==='string'&&Buffer.byteLength(body)>16000)return null;
 const entries=typeof body==='string'?new URLSearchParams(body):
  body&&typeof body==='object'&&!Array.isArray(body)?Object.entries(body):null;
 if(!entries)return null;
 const seen=new Set(),fields=Object.create(null);
 let size=0;
 for(const [key,value] of entries){
  if(!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key)||seen.has(key.toLowerCase())||
    !(typeof value==='string'||Number.isSafeInteger(value)))return null;
  size+=key.length+Buffer.byteLength(String(value));
  if(size>16000||seen.size>=100)return null;
  seen.add(key.toLowerCase());
  fields[key]=value;
 }
 return fields;
}
function equalMac(a,b){
 if(typeof a!=='string'||typeof b!=='string'||!/^[A-F0-9]{64}$/i.test(a)||a.length!==b.length)return false;
 return require('node:crypto').timingSafeEqual(Buffer.from(a.toUpperCase()),Buffer.from(b));
}
function decodeProviderResponse(response,text){
 const type=String(response.headers?.get?.('content-type')||'').toLowerCase();
 if(type.includes('json')){try{return JSON.parse(text)}catch{return null}}
 return Object.fromEntries(new URLSearchParams(text));
}
async function cancelPreviousSubscription({tradeNo,merchant,key,iv,fetchImpl,now}){
 const fields={MerchantID:merchant,MerchantTradeNo:tradeNo,Action:'Cancel',
  TimeStamp:Math.floor(now()/1000)};
 fields.CheckMacValue=ecpayMac(fields,key,iv);
 const response=await fetchImpl('https://payment.ecpay.com.tw/Cashier/CreditCardPeriodAction',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
  headers:{'content-type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams(fields).toString()
 });
 const data=decodeProviderResponse(response,await response.text());
 if(!response.ok||!data||data.MerchantID!==merchant||data.MerchantTradeNo!==tradeNo||
  !equalMac(data.CheckMacValue,ecpayMac(data,key,iv))||
  ![1,90100149].includes(Number(data.RtnCode)))throw Error('ecpay_cancel_failed');
}
async function handle(req,res,{env=process.env,fetchImpl=fetch}={}){
 if(req.method!=='POST')return send(res,405,'0|ERROR');
 const host=String(req.headers?.host||'').toLowerCase().split(':')[0];
 if(env.VERCEL_ENV!=='production'||env.ECPAY_ENV!=='production'||host!=='tutor.rapid4grad.com')
  return send(res,503,'0|ERROR');
 const form=parseBody(req.body),key=env.ECPAY_HASH_KEY||'',iv=env.ECPAY_HASH_IV||'';
 const merchant=env.ECPAY_MERCHANT_ID||'';
 const serviceKey=env.V4_PRODUCTION_SUPABASE_SERVICE_ROLE_KEY||'';
 const url=env.V4_PRODUCTION_SUPABASE_URL||'';
 if(!form||!key||!iv||!merchant||!serviceKey||!/^https:\/\/[a-z]{20}\.supabase\.co$/.test(url))
  return send(res,503,'0|ERROR');
 if(form.MerchantID!==merchant||!equalMac(form.CheckMacValue,ecpayMac(form,key,iv))||
    String(form.SimulatePaid??'0')!=='0'||!/^\d+$/.test(form.TotalAmount)||
    !/^\d+$/.test(form.RtnCode)||!form.TradeNo)return send(res,400,'0|ERROR');
 const amount=Number(form.TotalAmount),rtn=Number(form.RtnCode);
 if(!/^[A-Za-z0-9]{1,20}$/.test(String(form.MerchantTradeNo||''))||
  !Number.isSafeInteger(amount)||amount<1||!Number.isSafeInteger(rtn))
  return send(res,400,'0|ERROR');
 try{
  const response=await fetchImpl(url+'/rest/v1/rpc/v57_prepare_ecpay_callback',{
   method:'POST',redirect:'error',headers:{apikey:serviceKey,authorization:'Bearer '+serviceKey,
    'content-type':'application/json'},
   body:JSON.stringify({p_merchant_trade_no:form.MerchantTradeNo,p_amount_twd:amount,
    p_rtn_code:rtn,p_period_no:String(form.PeriodNo||''),p_trade_no:String(form.TradeNo||'')})
  });
  if(!response.ok)return send(res,503,'0|ERROR');
  const state=await response.json();
  if(state?.paid!==true)return send(res,200,'1|OK');
  if(state?.finalized===true)return send(res,200,'1|OK');
  const oldTrade=state?.old_merchant_trade_no;
  if(oldTrade){
   if(!/^[A-Za-z0-9]{1,20}$/.test(oldTrade))return send(res,503,'0|ERROR');
   await cancelPreviousSubscription({tradeNo:oldTrade,merchant,key,iv,fetchImpl,now:Date.now});
  }
  const finalized=await fetchImpl(url+'/rest/v1/rpc/v57_finalize_ecpay_callback',{
   method:'POST',redirect:'error',headers:{apikey:serviceKey,authorization:'Bearer '+serviceKey,
    'content-type':'application/json'},
   body:JSON.stringify({p_new_trade_no:String(state?.new_merchant_trade_no||form.MerchantTradeNo),
    p_old_trade_no:oldTrade||null})
  });
  if(!finalized.ok)return send(res,503,'0|ERROR');
  return send(res,200,'1|OK');
 }catch{return send(res,503,'0|ERROR')}
}
// Closed beta: even populated gateway settings must not enable live payment.
module.exports=async(req,res)=>send(res,503,'0|DISABLED');
module.exports._test={handle,parseBody,equalMac,cancelPreviousSubscription};
