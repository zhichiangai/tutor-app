// Exercise the billing renderer with local, deliberately mismatched records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lessonAllocation,amount,eligiblePeriodLessons,allocateOldestFirst} from '../v2/payment-ledger.js';
import {expandSchedules,isVirtualOccurrence} from '../v2/scheduling.js';

const source=readFileSync(new URL('../v2/app.js',import.meta.url),'utf8')
 .replace(/^import .* from "\.\/[^"]+";/gm,'').replace(/\nmain\(\);\s*$/,'');
function fixture(){
 const nodes=new Map();
 function get(key){
  if(!nodes.has(key)){
   const classes=new Set();
   nodes.set(key,{open:false,innerHTML:'',value:'',dataset:{},classList:{
    toggle:(key,on)=>on?classes.add(key):classes.delete(key),
    contains:key=>classes.has(key),remove:key=>classes.delete(key),add:key=>classes.add(key)
   }});
  }
  return nodes.get(key);
 }
 const modules={lessonAllocation,amount,eligiblePeriodLessons,allocateOldestFirst,expandSchedules,isVirtualOccurrence};
 const {state,renderBilling}=new Function('document','window','localStorage',...Object.keys(modules),
  source+'\nactiveUser={id:"guardian"};return {state,renderBilling};')(
  {querySelector:get,querySelectorAll:()=>[],addEventListener(){}},{},{getItem(){return null}},...Object.values(modules));
 const record={id:'A',student_id:'child',owner_id:'t',lesson_date:'2026-12-19',type:'lesson',
  subject:'測試<課程>',hours:1.5,actual_start_time:'15:30:00',actual_end_time:'17:00:00',
  total_amount:'1300.00',visit_fee:100,lesson_content:'<script>bad()</script>'};
 Object.assign(state,{role:'parent',mode:'live',month:new Date(2026,11,1),students:[
  {id:'child',teacher_id:'t',name:'測試<孩子>'},{id:'other',teacher_id:'s',name:'其他孩子'}],
  workspaces:[{owner_id:'t',name:'測試<老師>'}],childFocus:'child',
  guardians:[{guardian_id:'guardian',teacher_id:'t',student_id:'child'}],lessons:[record]});
 const show=()=>{renderBilling();return {head:get('#billing-summary').innerHTML,
  body:get('#billing-list').innerHTML,hidden:get('#batch-action').classList.contains('hidden')}};
 return {state,show,record};
}
test('one completed class includes travel exactly once and matches the child and teacher',()=>{
 const {record,state,show}=fixture();
 for(const change of [{id:'cancelled',type:'leave'},{id:'moved',type:'moved'},{id:'planned',type:'planned'},
  {id:'older',lesson_date:'2026-11-29'},{id:'cross',owner_id:'s'},{id:'team',source:'team'},
  {id:'different',student_id:'other'},{id:'qa'}])state.lessons.push({...record,subject:'不應顯示',...change});
 state.qaTags.qaLessonIds=['qa'];
 state.lessons.push({...record});
 const {head,body,hidden}=show();
 assert.equal(hidden,false);
 assert.match(head,/已上課 1 堂.*本月課程費用.*NT\$ 1,300.*課費 NT\$ 1,200 ＋ 交通費 NT\$ 100/);
 assert.match(body,/15:30–17:00.*查看費用組成.*課費.*1,200.*交通費.*100.*本堂合計.*1,300/);
 assert.doesNotMatch(head+body,/不應顯示|其他孩子|<課程>|<老師>|<孩子>|<script>/);
});
test('corrected receipt and partial report count toward separate amounts and preserve cents',()=>{
 const {state,show}=fixture();
 const batch={student_id:'child',teacher_id:'t',parent_id:'guardian',paid_on:'2027-01-01'};
 state.paymentBatches=[{...batch,id:'X',status:'confirmed'},{...batch,id:'Y',status:'pending'}];
 state.paymentBatchItems=[{batch_id:'X',lesson_id:'A',allocated_amount:510.95},{batch_id:'Y',lesson_id:'A',allocated_amount:200.31}];
 state.paymentCorrections=[{batch_id:'X',id:'correction',amount:10.5}];
 state.paymentCorrectionItems=[{batch_id:'X',correction_id:'correction',lesson_id:'A',amount:10.5}];
 const {head,body}=show();
 for(const html of [head,body]){
  assert.match(html,/待付款餘額<\/dt><dd>NT\$ 599\.24/);
  assert.match(html,/老師已確認收到<\/dt><dd>NT\$ 500\.45/);
  assert.match(html,/已回報，等老師確認<\/dt><dd>NT\$ 200\.31/);
 }
 assert.match(body,/已回報的部分無須再付/);
});
test('only travel remains for a covered lesson and invalid breakdown never displays a negative tuition',()=>{
 const {record,show}=fixture();
 record.total_amount=100;
 assert.match(show().head,/課費 NT\$ 0 ＋ 交通費 NT\$ 100/);
 record.visit_fee=110;
 const {head,body}=show();
 assert.match(head,/費用組成請向老師確認/);
 assert.doesNotMatch(head+body,/NT\$ -10/);
});
test('revoked child or missing data is distinguished from a paid statement',()=>{
 const {state,show}=fixture();
 state.lessons=[];
 assert.match(show().head,/尚無可列入帳單的課程/);
 state.guardians=[];
 const {head,body,hidden}=show();
 assert.match(head,/連結已變更/);
 assert.doesNotMatch(head+body,/NT\$|已確認本月全部課費/);
 assert.equal(hidden,true);
});
