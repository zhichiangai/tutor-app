import test from 'node:test';
import assert from 'node:assert/strict';
import notify from '../api/ecpay-notify.js';
import checkout from '../api/ecpay-checkout.js';

const env={VERCEL_ENV:'production',ECPAY_ENV:'production',ECPAY_HASH_KEY:'fixture-key',ECPAY_HASH_IV:'fixture-iv',
 ECPAY_MERCHANT_ID:'1234567',V4_PRODUCTION_SUPABASE_SERVICE_ROLE_KEY:'fixture',
 V4_PRODUCTION_SUPABASE_URL:'https://vctisuglfoxyuwlvyjee.supabase.co'};
const sample={MerchantID:env.ECPAY_MERCHANT_ID,MerchantTradeNo:'QA1220',RtnCode:'1',PeriodType:'M',
 Frequency:'1',ExecTimes:'999',FirstAuthAmount:'99',Amount:'99',gwsr:'101',TotalSuccessTimes:'2',
 ProcessDate:'2024/03/01 10:00:00',AuthCode:'QAONLY'};
async function run(fields={},handler=notify._test.handle,result=true){
 const form={...sample,...fields};
 form.CheckMacValue??=checkout._test.ecpayMac(form,env.ECPAY_HASH_KEY,env.ECPAY_HASH_IV);
 const calls=[];
 const req={method:'POST',headers:{host:'tutor.rapid4grad.com'},body:new URLSearchParams(form).toString()};
 const res={setHeader(){},end(body){this.body=body}};
 await handler(req,res,{env,fetchImpl:async(url,opts)=>{
  calls.push([url,JSON.parse(opts.body)]);
  return {ok:true,json:async()=>result};
 }});
 return [res.statusCode,res.body,calls];
}
test('正式回呼保持關閉，測試介面只轉交核對需要的欄位',async()=>{
 assert.deepEqual(await run({},notify),[503,'0|DISABLED',[]]);
 assert.deepEqual(await run(),[200,'1|OK',[[env.V4_PRODUCTION_SUPABASE_URL+'/rest/v1/rpc/renew_period_receipt',
  {order_no:'QA1220',serial:'101',amount:99,sequence_no:2,processed:'2024-03-01T10:00:00+08:00'}]]]);
 assert.equal((await run({},undefined,false))[0],503);
});
test('續費模擬、異常日期、非月繳、金額不符與錯誤檢查碼均不得入帳',async()=>{
 for(const fields of [{Amount:'100'},{SimulatePaid:'1'},{RtnCode:'0'},{TotalAmount:'99'},
  {ProcessDate:'2024/02/31 12:00:00'},{ProcessDate:'2099/02/01 00:01:00'},
  {Frequency:'2'},{PeriodType:'Y'},{gwsr:' '},{TotalSuccessTimes:'1'},{CheckMacValue:'0'.repeat(64)}])
  assert.deepEqual(await run(fields),[400,'0|ERROR',[]]);
});
test('首期回覆缺欄位或訂單不一致時不取消任何既有訂閱',async()=>{
 const form={MerchantID:env.ECPAY_MERCHANT_ID,MerchantTradeNo:'QA1220',TotalAmount:'99',RtnCode:'1',TradeNo:'TX1'};
 const req={method:'POST',headers:{host:'tutor.rapid4grad.com'},body:{...form,
  CheckMacValue:checkout._test.ecpayMac(form,env.ECPAY_HASH_KEY,env.ECPAY_HASH_IV)}};
 for(const result of [null,{}, {paid:false},{paid:true,finalized:false,new_merchant_trade_no:'OTHER',old_merchant_trade_no:'OLD'},
  {paid:true,finalized:false,new_merchant_trade_no:'QA1220',old_merchant_trade_no:'QA1220'}]){
  const res={setHeader(){},end(){}};
  let calls=0;
  await notify._test.handle(req,res,{env,fetchImpl:async()=>{calls++;return {ok:true,json:async()=>result}}});
  assert.equal(res.statusCode,503);assert.equal(calls,1);
 }
});
