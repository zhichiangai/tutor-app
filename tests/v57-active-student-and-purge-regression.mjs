import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const require=createRequire(import.meta.url);
const {ecpayMac}=require('../api/ecpay-checkout.js')._test;
const {handle:notify}=require('../api/ecpay-notify.js')._test;
const sql=read('supabase/migrations/20261209181512_v57_active_student_seats_and_teacher_confirmed_deletion.sql');
const app=read('v2/app.js');
const plans=read('v2/v5-plans.js');
const confirm=read('v2/site-confirm.js');

test('plans count active students and enforce Free 3, Plus 20, Team 100',()=>{
 assert.match(plans,/free:\{name:'Free',price:'免費',student:3/);
 assert.match(plans,/pro:\{name:'Plus',price:'NT\$99／月',student:20/);
 assert.match(plans,/team:\{name:'Team',price:'NT\$399／月',student:100/);
 assert.match(plans,/同時使用中的學生/);
 assert.match(sql,/where s\.workspace_id=new\.workspace_id and not s\.is_archived/);
 assert.match(sql,/where s\.workspace_id=v_workspace and not s\.is_archived/);
 assert.match(sql,/where s\.workspace_id=w\.id and not s\.is_archived/);
});

test('archive preserves history, frees a seat, and authenticated RPC checks the teacher owner',()=>{
 assert.match(sql,/create or replace function public\.v4_set_student_archived/);
 assert.match(sql,/s\.id=p_student_id and s\.teacher_id=v_actor for update/);
 assert.match(sql,/cancelled_from=coalesce\(cancelled_from,current_date\)/);
 assert.match(sql,/before insert or update on public\.v5_team_students/);
 assert.match(sql,/alter table public\.v5_team_students\s+add column if not exists is_archived/);
 assert.match(app,/封存會保留學生、課程、付款和帳號連結/);
 assert.match(app,/恢復後，這位學生會重新計入目前方案的學生名額/);
});

test('permanent removal is explicit, teacher scoped, and removes corrections before protected lessons',()=>{
 assert.match(sql,/create or replace function public\.v4_delete_student_permanently/);
 assert.match(sql,/s\.id=p_student_id and s\.teacher_id=v_actor for update/);
 assert.match(sql,/v4_student_purge_is_authorized/);
 assert.match(sql,/delete from public\.payment_batch_correction_items/);
 assert.match(sql,/delete from public\.payment_batch_corrections/);
 assert.match(sql,/delete from public\.guardian_invites where teacher_id=v_actor and student_id=p_student_id/);
 assert.match(sql,/delete from public\.student_guardians where teacher_id=v_actor and student_id=p_student_id/);
 assert.match(sql,/delete from public\.recurring_schedules where teacher_id=v_actor and student_id=p_student_id/);
 assert.match(sql,/delete from public\.payment_batches where teacher_id=v_actor and student_id=p_student_id/);
 assert.match(sql,/delete from public\.lesson_records where owner_id=v_actor and student_id=p_student_id/);
 assert.match(sql,/delete from public\.v4_connection_requests where teacher_id=v_actor and student_id=p_student_id/);
 assert.match(sql,/delete from tutor_private\.v4_invitation_links where created_by=v_actor and student_id=p_student_id/);
 assert.match(sql,/其他管理者建立的帳號邀請/);
 assert.match(sql,/delete from public\.v4_lesson_qa_marks/);
 assert.match(sql,/delete from tutor_private\.v4_lesson_qa_audit/);
 assert.match(sql,/delete from tutor_private\.v4_qa_receipt_reconciliation_authorizations/);
 assert.match(app,/confirmationPhrase:student\.name/);
 assert.match(app,/其他學生的資料不會受到影響/);
 assert.match(confirm,/confirmationPhrase/);
});

test('ECPay signature follows the published SHA256 sample',()=>{
 const params={TradeDesc:'促銷方案',PaymentType:'aio',MerchantTradeDate:'2023/03/12 15:30:23',
  MerchantTradeNo:'ecpay20230312153023',MerchantID:'3002607',
  ReturnURL:'https://www.ecpay.com.tw/receive.php',ItemName:'Apple iphone 15',
  TotalAmount:30000,ChoosePayment:'ALL',EncryptType:1};
 assert.equal(ecpayMac(params,'pwFHCqoQZGmho4w6','EkRm7iFT261dpevs'),
  '6C51C9E6888DE861FD62FB1DD17029FC742634498FD813DC43D4243B5685B840');
});

test('checkout and callback endpoints never grant a plan from browser-return parameters',()=>{
 const checkout=read('api/ecpay-checkout.js');
 const callback=read('api/ecpay-notify.js');
 assert.match(checkout,/v57_start_plan_checkout/);
 assert.match(checkout,/payment-stage\.ecpay\.com\.tw/);
 assert.match(checkout,/payment\.ecpay\.com\.tw/);
 assert.match(callback,/ecpayMac\(form,key,iv\)/);
 assert.match(callback,/v57_prepare_ecpay_callback/);
 assert.match(callback,/v57_finalize_ecpay_callback/);
 assert.match(callback,/CreditCardPeriodAction/);
 assert.doesNotMatch(callback,/req\.query/);
});

test('the 43+19(+1) replay remains frozen and explicitly excludes the Migration 65 candidate',()=>{
 const builder=read('tests/local/v5-real43-history-builder.mjs');
 assert.match(builder,/separatelyReviewedCandidate='20261209181512_v57_active_student_seats_and_teacher_confirmed_deletion\.sql'/);
 assert.match(builder,/name!==separatelyReviewedCandidate/);
 const browserWorkflow=read('.github/workflows/v4-browser-e2e.yml');
 assert.match(browserWorkflow,/migration65-candidate\.sql/);
 const candidateWorkflow=read('.github/workflows/v57-student-lifecycle-candidate.yml');
 assert.match(candidateWorkflow,/supabase migration up --local/);
 assert.match(candidateWorkflow,/v57-migration65-schema-smoke\.mjs/);
});

test('Plus to Team callback stops the existing ECPay subscription before changing entitlement',async()=>{
 const key='SyntheticHashKey123',iv='SyntheticHashIV123',merchant='1234567';
 const incoming={MerchantID:merchant,MerchantTradeNo:'NEW123',TotalAmount:399,RtnCode:1,
  PeriodNo:'P-1',TradeNo:'TX-1'};
 incoming.CheckMacValue=ecpayMac(incoming,key,iv);
 const calls=[];
 const fetchImpl=async(url,options={})=>{
  calls.push({url,options});
  if(url.endsWith('/v57_prepare_ecpay_callback'))return {ok:true,json:async()=>({
   paid:true,finalized:false,old_merchant_trade_no:'OLD123',new_merchant_trade_no:'NEW123'})};
  if(url.endsWith('/CreditCardPeriodAction')){
   const cancelled={MerchantID:merchant,MerchantTradeNo:'OLD123',RtnCode:1,RtnMsg:'Success'};
   cancelled.CheckMacValue=ecpayMac(cancelled,key,iv);
   return {ok:true,headers:{get:()=> 'application/json'},text:async()=>JSON.stringify(cancelled)};
  }
  if(url.endsWith('/v57_finalize_ecpay_callback'))return {ok:true};
  throw Error('Unexpected endpoint');
 };
 const req={method:'POST',headers:{host:'tutor.rapid4grad.com'},body:incoming};
 const res={setHeader(){},end(value){this.body=value}};
 await notify(req,res,{env:{VERCEL_ENV:'production',ECPAY_ENV:'production',
  ECPAY_MERCHANT_ID:merchant,ECPAY_HASH_KEY:key,ECPAY_HASH_IV:iv,
  V4_PRODUCTION_SUPABASE_SERVICE_ROLE_KEY:'service-key',
  V4_PRODUCTION_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co'},fetchImpl});
 assert.equal(res.statusCode,200);
 assert.equal(res.body,'1|OK');
 assert.match(calls[1].url,/CreditCardPeriodAction$/);
 assert.match(calls[2].url,/v57_finalize_ecpay_callback$/);
});
