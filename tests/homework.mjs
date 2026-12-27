import test from 'node:test';
import assert from 'node:assert/strict';
import {homeworkStage,homeworkSummary} from '../v2/homework.js';

test('作業期限以完整時區比對，補交與查閱不會再被標記逾期',()=>{
 const base={due_at:'2027-01-01T00:01:00+08:00'};
 const midnight=Date.parse('2026-12-31T16:00:00Z');
 assert.equal(homeworkStage(base,midnight),'pending');
 assert.equal(homeworkStage(base,midnight+60000),'pending');
 assert.equal(homeworkStage(base,midnight+60001),'late');
 assert.equal(homeworkStage({...base,submitted_at:'2027-01-01T00:03+08:00'},midnight+600000),'submitted');
 assert.equal(homeworkStage({...base,submitted_at:'2027-01-01T00:03+08:00',reviewed_at:'2027-01-01T00:05+08:00'},midnight+600000),'reviewed');
});
test('作業摘要保留家長的孩子與老師篩選，只計算待繳及待查看',async()=>{
 const first={title:'英文',due_at:'2020-01-01T12:00:00Z'};
 const db={rpc:async(name,args)=>{
  assert.equal(name,'homework_list');
  assert.deepEqual(args,{persona:'parent',child:'child-2',instructor:'teacher-1',compact:true});
  return {data:[first,{title:'數學',due_at:'2999-01-01T12:00:00Z'},{submitted_at:'2026-12-23T12:00:00Z'},{submitted_at:'2026-12-23T12:00:00Z',reviewed_at:'2026-12-24T12:00:00Z'}]};
 }};
 assert.deepEqual(await homeworkSummary(db,'parent','child-2','teacher-1'),{pending:2,overdue:1,submitted:1,next:first});
});
test('尚未有作業與讀取失敗分開處理，不替未知角色查詢',async()=>{
 let n=0;
 const db={rpc:async(name,args)=>{
  n++;assert.deepEqual(args,{persona:'student',child:null,instructor:null,compact:true});
  return {data:[]};
 }};
 await assert.rejects(homeworkSummary(db,'admin'));
 assert.equal(n,0);
 assert.deepEqual(await homeworkSummary(db,'student','','all'),{pending:0,overdue:0,submitted:0,next:null});
 await assert.rejects(homeworkSummary({rpc:async()=>({error:new Error('no session')})},'teacher'));
 await assert.rejects(homeworkSummary({rpc:async()=>({data:null})},'teacher'));
});
