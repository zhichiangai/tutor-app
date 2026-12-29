import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {nextTrial,calendarTrials,trialApi}=await import('data:text/javascript;base64,'+
 readFileSync('v2/private-trials.js').toString('base64'));
test('私人邀請及改期的下一步依雙方身分顯示',()=>{
 const x={phase:'offer',connected:true,offered:true};
 assert.equal(nextTrial({...x,connected:false}),'等對方加入');
 assert.equal(nextTrial(x),'等對方選時間');
 assert.equal(nextTrial({...x,offered:false,family:true}),'請選擇時段');
 assert.equal(nextTrial({...x,phase:'pick'}),'請確認時間');
 assert.equal(nextTrial({...x,blocked:true}),'已停止聯絡');
 assert.equal(nextTrial({...x,phase:'agreed',boss:true}),'確認學生名額');
});
test('台灣課表只採已確認時間，改期候選、聯絡資料及地點不輸出',()=>{
 const x={phase:'pick',id:'abc',booked:'2027-01-02T03:30:00Z',selection:'2027-01-03T03:30:00Z',
  topic:'英文',minutes:45,amount:700,exchange:{details:'private'},location:'private'};
 const y=calendarTrials({rooms:[x,{...x,phase:'cancel'},{...x,booked:null}]});
 assert.deepEqual(y,[{id:'trial-abc',trial:true,lesson_date:'2027-01-02',start_time:'11:30',end_time:'12:15',subject:'英文',type:'planned'}]);
 assert.equal(calendarTrials({following:[{status:'booked',when:x.booked,minutes:90}]})[0].end_time,'13:00');
});
test('RPC 攜帶角色與版本，拒絕後不重送',async()=>{
 let calls=0;
 const client={rpc:async(name,args)=>{
  calls++;
  assert.equal(name,'trial_desk');
  assert.deepEqual(args,{persona:'parent',action:'confirm',payload:{version:7}});
  return {error:Error('stale')};
 }};
 await assert.rejects(trialApi(client,'parent','confirm',{version:7}),/stale/);
 assert.equal(calls,1);
});
