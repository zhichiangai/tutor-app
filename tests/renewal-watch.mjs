import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import notify from '../api/ecpay-notify.js';
import digest from '../api/ops-digest.js';
const sample={fromDay:'2026-12-01',throughDay:'2026-12-03',joined:2,completed:8,teachers:3,
 activePlans:1,support:2,review:0,savedTables:85,expectedTables:88,backupFresh:true,
 allReview:3,lateGrants:1,lateChecks:2,pendingCancel:0};
test('管理摘要只回傳白名單統計，未授權時不查詢',async()=>{
 const key='x'.repeat(48);
 const verifier=(await import('node:crypto')).createHash('sha256').update(key).digest('hex');
 const env={TUTOR_DIGEST_SHA256:verifier,VERCEL_ENV:'production',V5_ADMIN_PRODUCTION_ENABLED:'true',
  V4_PRODUCTION_SUPABASE_URL:'https://vctisuglfoxyuwlvyjee.supabase.co',V5_ADMIN_SERVICE_ROLE_KEY:'fixture'};
 let count=0;
 const res={setHeader(){},end(body){this.data=JSON.parse(body)}};
 const get=secret=>digest._test.handle({method:'POST',headers:{host:'tutor.rapid4grad.com','x-tutor-digest':secret}},res,env,
  async()=>{count++;return {ok:true,json:async()=>({...sample,email:'private@local.invalid'})}});
 await get(verifier);assert.equal(res.statusCode,403);assert.equal(count,0);
 await get('y'.repeat(48));assert.equal(res.statusCode,403);assert.equal(count,0);
 await get(key);assert.deepEqual(res.data,sample);assert.equal(count,1);
});
test('拒絕重複、巢狀及超量回呼欄位',()=>{
 for(const body of ['TotalAmount=99&totalAmount=99',{amount:[]},{amount:'家'.repeat(6000)},'__proto__=x'])
  assert.equal(notify._test.parseBody(body),null);
});
test('三天一次，連續異常只通知一次，恢復後可再次通知',()=>{
 let day=1,fail=false;
 const values=new Map([['TUTOR_OPERATOR','qa']]), mail=[];
 const ctx={
  ScriptApp:{AuthMode:{FULL:'full'},requireScopes(){throw Error('missing scope')}},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>values.get(k),setProperty:(k,v)=>values.set(k,v)})},
  Session:{getEffectiveUser:()=>({getEmail:()=>'qa'})},
  Utilities:{formatDate:(_,tz,fmt)=>fmt==='HH'?'09':'2026-12-0'+day},
  UrlFetchApp:{fetch:url=>({getResponseCode:()=>url.includes('ecpay')?503:200,getContentText:()=>url.includes('ecpay')?'closed_beta':url.includes('health')?(fail?'fail':'ready'):'好好上課'})},
  GmailApp:{sendEmail:(to,title)=>mail.push(title)},
  v4InspectSender_:()=>({senderAvailable:true,remainingRecipients:100,sender:'tutor-notify@rapid4grad.com'})
 };
 vm.runInNewContext(fs.readFileSync('integrations/google-apps-script/v4-notifications/TutorWatch.gs','utf8'),ctx);
 const run=ctx.tutorWatch1220;
 values.set('tutorWatchState','{"bad":2,"total":2,"streak":2}');
 assert.throws(run,/missing scope/);
 assert.equal(values.has('tutorWatchVerified'),false);
 ctx.ScriptApp.requireScopes=()=>{};
 run();assert.equal(JSON.parse(values.get('tutorWatchVerified')).bad,0);
 assert.equal(JSON.parse(values.get('tutorWatchState')).bad,2);
 for(day=1;day<=7;day++){run();run()}
 assert.equal(mail.length,2);
 fail=true;run();run();run();assert.equal(mail.length,3);
 fail=false;run();fail=true;run();run();assert.equal(mail.length,4);
 const fetch=ctx.UrlFetchApp.fetch;
 ctx.UrlFetchApp.fetch=url=>url.includes('checkout')?{getResponseCode:()=>200,getContentText:()=>'open'}:fetch(url);
 run();assert.equal(mail.length,4);
 run();run();assert.equal(mail.length,5);
 ctx.UrlFetchApp.fetch=fetch;fail=false;
 values.delete('tutorWatchVerified');
 let date='2026-12-30',hour='08';
 ctx.Utilities.formatDate=(_,tz,fmt)=>fmt==='HH'?hour:date;
 run();date='2027-01-01';run();
 date='2027-01-02';hour='07';run();assert.equal(mail.length,5);
 hour='08';
 const sender=ctx.v4InspectSender_;
 ctx.v4InspectSender_=()=>({...sender(),remainingRecipients:0});
 assert.throws(run,/寄件設定/);
 ctx.v4InspectSender_=sender;
 ctx.GmailApp.sendEmail=(_,title)=>{mail.push(title);throw Error('lost')};
 assert.throws(run,/lost/);run();run();assert.equal(mail.length,6);
 assert.equal(JSON.parse(values.get('tutorWatchVerified')).unconfirmed,1);
 ctx.GmailApp.sendEmail=(_,title,body)=>mail.push(body);
 date='2027-01-05';run();run();assert.equal(mail.length,7);
 assert.match(mail[6],/1 封寄件結果不明，最近一次為 2027-01-02/);
 assert.equal(JSON.parse(values.get('tutorWatchVerified')).unconfirmed,undefined);
 values.delete('TUTOR_OPERATOR');assert.throws(run);
});
test('備份表數不符時獨立提示，不將查詢失敗當成零',()=>{
 const ctx={UrlFetchApp:{fetch:()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify(sample)})}};
 vm.runInNewContext(fs.readFileSync('integrations/google-apps-script/v4-notifications/TutorWatch.gs','utf8'),ctx);
 const props={getProperty:()=> 'x'.repeat(48)};
 assert.match(ctx.tutorDigest_(props),/表數不符/);
 assert.match(ctx.tutorDigest_(props),/寄件待查 3，逾期授權 1，待取消訂閱 0，測試排程待查 2/);
 ctx.UrlFetchApp.fetch=()=>{throw Error()};
 assert.match(ctx.tutorDigest_(props),/暫時無法讀取/);
});
