import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import api from '../api/renewal-qa.js';

const secret='z'.repeat(48),address='qa@local.invalid';
import {createHash} from 'node:crypto';
const verifier=createHash('sha256').update(secret).digest('hex');
const env={RENEWAL_QA_SHA256:verifier,RENEWAL_QA_ENABLED:'true',RENEWAL_QA_SERVICE_KEY:'fixture',
 VERCEL_ENV:'production',V4_PRODUCTION_SUPABASE_URL:'https://vctisuglfoxyuwlvyjee.supabase.co'};
const headers={host:'tutor.rapid4grad.com','content-type':'application/json','x-renewal-key':secret};
test('寄件 API 預設停用，拒絕瀏覽器來源、未授權與指定收件人',async()=>{
 const invoke=async(h,body,e=env)=>{
  const res={setHeader(){},end(){}};
  let called=false;
  await api._test.handle({headers:h,body,method:'POST'},res,e,async()=>{called=true;return {ok:true,json:async()=>null}});
  assert.equal(called,res.statusCode===200);
  return res.statusCode;
 };
 const claim={action:'claim'};
 const shared={...env,RENEWAL_QA_SERVICE_KEY:undefined,V5_ADMIN_SERVICE_ROLE_KEY:'server-only'};
 assert.equal(await invoke(headers,claim,shared),503);
 shared.V5_ADMIN_PRODUCTION_ENABLED='true';
 assert.equal(await invoke(headers,claim,shared),200);
 assert.equal(await invoke(headers,claim,{...shared,VERCEL_ENV:'preview'}),503);
 assert.equal(await invoke(headers,claim,{...shared,V5_ADMIN_SERVICE_ROLE_KEY:secret}),503);
 assert.equal(await invoke(headers,claim,{...shared,TUTOR_DIGEST_SHA256:verifier}),503);
 assert.equal(await invoke({...headers,'x-renewal-key':verifier},claim,shared),401);
 assert.equal(await invoke(headers,claim,{}),503);
 assert.equal(await invoke(headers,claim,{...env,RENEWAL_QA_SERVICE_KEY:secret}),503);
 assert.equal(await invoke({...headers,origin:'https://example.org'},claim),403);
 assert.equal(await invoke({...headers,'x-renewal-key':'y'.repeat(48)},claim),401);
 assert.equal(await invoke(headers,{...claim,recipient:address}),400);
 assert.equal(await invoke(headers,claim),200);
 assert.equal(await invoke(headers,{...claim,channel:'event'}),503);
 assert.equal(await invoke(headers,{...claim,channel:'event'},{...env,EVENT_QA_ENABLED:'true'}),200);
 assert.equal(await invoke(headers,{...claim,channel:'anything'}),400);
});
const invite='01234567-1234-1234-1234-0123456789ab';
test('通知 API 依動作限制回傳欄位，拒絕錯誤收件人與非預期回報',async()=>{
 const invoke=async(action,channel,data)=>{
  const res={setHeader(){},end(body){this.data=JSON.parse(body)}};
  await api._test.handle({headers,method:'POST',body:{action,channel,ticket:action==='claim'?null:invite}},
   res,{...env,EVENT_QA_ENABLED:'true'},async()=>({ok:true,json:async()=>data}));
  return [res.statusCode,res.data];
 };
 const event={recipient:address,kind:'parent',attempt:invite};
 const renewal={recipient:address,day:60,free_on:'2027-02-01',attempt:invite};
 const extra={...event,...renewal,role:'parent',invite,notes:'private'};
 assert.deepEqual(await invoke('claim','event',extra),[200,{result:event}]);
 assert.deepEqual(await invoke('claim','renewal',extra),[200,{result:renewal}]);
 assert.deepEqual(await invoke('check','renewal',extra),[200,{result:{recipient:address}}]);
 assert.deepEqual(await invoke('check','event',extra),[200,{result:{recipient:address,role:'parent',invite}}]);
 assert.deepEqual(await invoke('claim','event',{...event,recipient:address+','+address}),[503,null]);
 assert.deepEqual(await invoke('sent','event',extra),[503,null]);
 assert.deepEqual(await invoke('sent','event',false),[200,{result:false}]);
});
test('老師的申請提醒不包含申請人資料及邀請網址',()=>{
 const {event,mails}=fixture('ok','request');
 event();
 assert.match(mails[0][1],/連結申請/);
 assert.ok(!mails[0][2].includes(invite)&&!mails[0][2].includes('@'));
});
test('候補通知只提示回站確認，不會自動預約或附邀請編號',()=>{
 const {event,mails}=fixture('ok','turn');
 event();
 assert.match(mails[0][1],/候補名額已釋出/);
 assert.ok(!mails[0][2].includes(invite));
 assert.ok(!mails[0][2].includes('預約成功'));
});
function fixture(mode,kind='parent',verified={role:kind,invite}){
 const events=[],mails=[];
 const props=new Map([['RENEWAL_QA_KEY',secret],['RENEWAL_QA_ENABLED','true'],['RENEWAL_QA_RECIPIENT',address]]);
 const ctx={
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  v4InspectSender_:()=>({senderAvailable:true,remainingRecipients:1,sender:'tutor-notify@rapid4grad.com'}),
  GmailApp:{sendEmail(...args){mails.push(args);if(mode==='gmail')throw Error('uncertain')}},
  UrlFetchApp:{fetch(url,opts){
   const {action}=JSON.parse(opts.payload);
   events.push(action);
   const result=action==='claim'?{attempt:'fixture',kind,day:60,recipient:address,free_on:'2027-02-01'}:
     action==='check'?(mode==='paid'?null:{recipient:address,...verified}):true;
   return {getResponseCode:()=>mode==='lost'&&events.length===3?503:200,getContentText:()=>JSON.stringify({result})};
  }}
 };
 vm.runInNewContext(readFileSync('integrations/google-apps-script/v4-notifications/RenewalQA.gs','utf8'),ctx);
 props.set('EVENT_QA_ENABLED','true');
 return {events,mails,run:ctx.processRenewalQA,event:ctx.processEventQA,ctx,props};
}
test('付款後重新核對阻止寄信',()=>{
 const {run,mails,events}=fixture('paid');
 run();run();assert.equal(mails.length,0);assert.deepEqual(events,['claim','check','not_started']);
});
for(const mode of ['lost','gmail'])test('失聯後僅補回報 '+mode,()=>{
 const {run,mails,events}=fixture(mode);
 assert.throws(run);run();assert.equal(mails.length,1);
 assert.match(mails[0][1],/明天恢復免費版/);
 assert.deepEqual(events,mode==='lost'?['claim','check','sent','sent']:['claim','check','unknown']);
});

test('家長邀請回報失聯不重寄',()=>{
 const {event,mails,events}=fixture('lost');
 assert.throws(event);event();assert.equal(mails.length,1);
 assert.match(mails[0][1],/家長邀請/);
 assert.deepEqual(events,['claim','check','sent','sent']);
});
test('確認邀請角色和編號才附上網站連結，過期或錯誤資料不寄信',()=>{
 for(const role of ['parent','student']){
  const {event,mails}=fixture('ok',role);
  event();
  assert.equal(mails[0][2].split('\n').at(-1),'https://tutor.rapid4grad.com/v2/index.html#join-'+role+'-'+invite);
  assert.ok(!mails[0][2].includes(address));
 }
 for(const verified of [{},{role:'student',invite},{role:'parent',invite:invite+'?x=1'}]){
  const {event,mails}=fixture('ok','parent',verified);
  event();assert.equal(mails.length,0);
 }
});
function schedule(){
 const {ctx,props,mails}=fixture();
 const triggers=[],calls=[],second='second@local.invalid';
 props.set('TUTOR_OPERATOR','operator');
 props.set('TUTOR_QA_UNTIL',new Date(Date.now()+60000).toISOString());
 props.set('TUTOR_QA_SCHEDULE','true');
 props.set('TUTOR_QA_RECIPIENTS',JSON.stringify([address,second]));
 ctx.Session={getEffectiveUser:()=>({getEmail:()=>'operator'})};
 ctx.Utilities={formatDate:()=> '2026-12-20'};
 ctx.ScriptApp={AuthMode:{FULL:1},requireScopes(){},getProjectTriggers:()=>triggers,
  newTrigger:name=>({timeBased:()=>({everyMinutes:n=>({create:()=>{
   assert.equal(n,10);triggers.push({getHandlerFunction:()=>name});
  }})})})};
 ctx.v4InspectSender_=()=>({senderAvailable:true,remainingRecipients:100,sender:'tutor-notify@rapid4grad.com'});
 const queue=['unknown@local.invalid',second,address];
 let recipient;
 ctx.UrlFetchApp.fetch=(_,opts)=>{
  const {action,channel}=JSON.parse(opts.payload);
  calls.push(channel+'/'+action);
  if(channel==='renewal')throw Error('offline');
  if(action==='claim')recipient=queue.shift();
  const result=action==='claim'?(recipient?{recipient,attempt:'fake',kind:'change'}:null):
    action==='check'?{recipient}:true;
  return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({result})};
 };
 vm.runInNewContext(readFileSync('integrations/google-apps-script/v4-notifications/TutorScheduleQA.gs','utf8'),ctx);
 return {ctx,props,mails,triggers,calls,second};
}
test('排程重複安裝不重複建立，續訂失聯及非指定帳號不阻擋課程通知',()=>{
 const {ctx,triggers,mails,calls,second}=schedule();
 ctx.installTutorScheduleQA();ctx.installTutorScheduleQA();
 assert.equal(triggers.length,1);assert.equal(calls.length,0);
 assert.throws(ctx.runTutorScheduleQA,/部分通知/);
 assert.deepEqual(mails.map(m=>m[0]),[second,address]);
 assert.equal(calls.filter(c=>c==='event/not_started').length,1);
 assert.equal(calls.filter(c=>c==='renewal/claim').length,1);
});
test('排程限額、期限、操作者及名單檢查都先於派送',()=>{
 for(const [k,v] of [['TUTOR_OPERATOR','other'],['TUTOR_QA_UNTIL','2000-01-01'],['TUTOR_QA_SCHEDULE','false'],
  ['TUTOR_QA_BUDGET','{"day":"2026-12-20","used":40}']]){
  const {ctx,props,calls}=schedule();props.set(k,v);
  ctx.runTutorScheduleQA();assert.deepEqual(calls,[]);
 }
 const {ctx,props,calls}=schedule();
 props.set('TUTOR_QA_RECIPIENTS','["qa@local.invalid,b@local.invalid"]');
 assert.throws(ctx.installTutorScheduleQA,/收件人/);
 assert.throws(ctx.runTutorScheduleQA,/部分通知/);
 assert.deepEqual(calls,[]);
});
