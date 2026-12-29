import assert from 'node:assert/strict';
import test from 'node:test';
import {afterClassPlan,applyAfterClass,nextClass} from '../v2/after-class.js';

// All times are deterministic. No network, local timezone or persisted state.
const now=Date.parse('2026-12-31T12:30:00Z');
const person={id:'student',name:'範例同學',teacher_id:'teacher'};
const row={
 id:'current',student_id:person.id,owner_id:person.teacher_id,subject:'數學',type:'planned',
 lesson_date:'2026-12-31',start_time:'19:00:00',end_time:'20:30:00',updated_at:'v1',
 hourly_rate:'800.00',visit_fee:'100',total_amount:1200
};
const input={
 start:'19:00',end:'20:30',hours:'1.50',note:' 分數練習 ',
 title:' 訂正錯題 ',details:' 練習第一題 ',deadline:'2027-01-02T00:15',
 schedule:true,day:'2027-01-07',from:'19:00',to:'20:30'
};
const plan=(changes={},calendar=[],lesson=row)=>afterClassPlan(lesson,person,{...input,...changes},calendar,now);
const future={...row,id:'next',lesson_date:'2027-01-07'};
test('台灣跨年時段及作業截止日不受瀏覽器所在時區影響',()=>{
 const result=plan();
 assert.deepEqual(result.task,{sid:person.id,label:'訂正錯題',details:'練習第一題',deadline:'2027-01-01T16:15:00.000Z'});
 assert.equal(result.early,false);
 assert.equal(afterClassPlan(row,person,input,[],now-1).early,true);
 assert.equal(plan({end:'20:31'}).early,true);
 for(const deadline of ['','2026-12-31T20:30','2029-01-01T00:00'])assert.throws(()=>plan({deadline}),/期限/);
 assert.throws(()=>plan({title:' '}),/名稱/);
 assert.equal(plan({title:'',details:'',deadline:''}).task,undefined);
});
test('本堂時薪與交通費僅計一次，續排不沿用交通費、付款或舊作業',()=>{
 const {patch,next,tuition,fare}=plan();
 assert.equal(tuition,1200);
 assert.equal(fare,100);
 assert.equal(patch.total_amount,1300);
 assert.equal(patch.actual_hours,1.5);
 assert.equal(patch.lesson_content,'分數練習');
 assert.equal(patch.type,'lesson');
 assert.equal(patch.status,undefined);
 assert.equal(next.type,'planned');
 assert.equal(next.status,'未付款');
 assert.equal(next.student_id,person.id);
 assert.equal(next.owner_id,person.teacher_id);
 assert.equal(next.total_amount,1200);
 assert.equal(next.visit_fee??0,0);
 assert.equal(next.lesson_content,undefined);
 assert.equal(plan({hours:'1.25'}).patch.total_amount,1100);
 assert.equal(plan({schedule:false},[],{...row,hourly_rate:0}).patch.total_amount,100);
 assert.equal(plan({schedule:false},[],{...row,hourly_rate:0,visit_fee:null}).patch.total_amount,0);
});
test('原課費率為零必須另填下堂費率，續排可明確免費或更新金額',()=>{
 const trial={...row,hourly_rate:0};
 for(const rate of [undefined,null,'','  ',-1,'錯誤',1.234,1e6])
  assert.throws(()=>plan({rate},[],trial),/下堂鐘點費/);
 for(const rate of [0,'0'])assert.equal(plan({rate},[],trial).next.total_amount,0);
 const formal=plan({rate:'850'},[],trial);
 assert.equal(formal.patch.total_amount,100);
 assert.equal(formal.next.hourly_rate,850);
 assert.equal(formal.next.total_amount,1275);
 assert.equal(plan({rate:'0'}).next.total_amount,0);
});
test('半分金額應和資料庫十進位四捨五入一致',()=>{
 const result=plan({},[],{...row,hourly_rate:'100.05'});
 assert.equal(result.tuition,150.08);
 assert.equal(result.patch.total_amount,250.08);
 assert.equal(result.next.total_amount,150.08);
});
test('無效費率、封存、師生身分不符及非個人預排不能完課',()=>{
 for(const change of [{hourly_rate:null},{hourly_rate:-2},{hourly_rate:'oops'},{visit_fee:-1}])
  assert.throws(()=>plan({},[],{...row,...change}),/費率/);
 for(const change of [{is_archived:true},{teacher_id:'foreign'},{id:'other'}])
  assert.throws(()=>afterClassPlan(row,{...person,...change},input,[],now),/學生|課程/);
 for(const change of [{type:'lesson'},{type:'leave'},{source:'team'},{owner_id:''}])
  assert.throws(()=>plan({},[],{...row,...change}),/學生|課程/);
 for(const change of [{hours:'0'},{hours:'1.666'},{hours:'17'},{start:'21:00'}])
  assert.throws(()=>plan(change),/時數|結束時間/);
});
test('找最早同科個人課，排除舊課、改期、其他學生、其他老師與團隊',()=>{
 const rows=[row,{...future,id:'later',lesson_date:'2027-01-08'},future];
 const ignored=[{student_id:'other'},{owner_id:'other'},{subject:'自然'},{source:'team'},{type:'moved'},{type:'leave'},{type:'lesson'},{lesson_date:'2026-12-30'}]
  .map((r,index)=>({...future,id:'ignored'+index,lesson_date:'2027-01-01',...r}));
 assert.equal(nextClass(ignored,row,now),undefined);
 assert.equal(nextClass([...ignored,...rows],row,now).id,'next');
 assert.throws(()=>plan({},rows),/已有下一堂/);
 assert.equal(plan({schedule:false},rows).next,undefined);
});
test('續排阻擋重疊與過去時段，允許首尾相接和已移走的課',()=>{
 const busy={...future,id:'busy',student_id:'other',source:'team'};
 assert.throws(()=>plan({},[busy]),/已有課|已經有課|衝突/);
 assert.throws(()=>plan({day:row.lesson_date}),/未來時段/);
 assert.throws(()=>plan({from:'21:00'}),/時段/);
 assert.equal(plan({from:'20:30',to:'21:30'},[busy]).next.hours,1);
 assert.equal(plan({},[{...busy,type:'leave'},{...busy,type:'moved'}]).next.lesson_date,input.day);
});
// Minimal Supabase-shaped stub. Every attempted database write remains visible.
function fake({failed='',throwOn='',amount=1300,after=()=>{}}={}){
 const calls=[];
 async function answer(operation,data){
  after(operation);
  if(operation===throwOn)throw Error('connection lost');
  if(operation===failed)return {error:{code:'failure'}};
  return {data};
 }
 function change(table,kind,values){
  const call={table,kind,values,where:{}};
  calls.push(call);
  return {
   eq(key,value){call.where[key]=value;return this},
   select(fields){call.fields=fields;return this},
   single(){return values.type==='lesson'?answer('complete',{id:'recorded',total_amount:amount}):answer('schedule',{id:'scheduled'})}
  };
 }
 const db={
  from:table=>({insert:v=>change(table,'insert',v),update:v=>change(table,'update',v)}),
  rpc:(kind,values)=>{calls.push({kind,values});return answer('homework','task-id')}
 };
 return {calls,db};
}
test('正常完課先比對課程版本，再指派與續排，收據依伺服器回傳金額',async()=>{
 const {calls,db}=fake({amount:1111});
 const p=plan();
 const receipt=await applyAfterClass(db,row,person,p,()=>true);
 assert.deepEqual(calls.map(c=>c.kind),['update','assign_homework','insert']);
 assert.equal(calls[0].table,'lesson_records');
 assert.deepEqual(calls[0].where,{id:row.id,owner_id:row.owner_id,student_id:person.id,type:'planned',updated_at:'v1'});
 assert.deepEqual(calls[0].values,p.patch);
 assert.deepEqual(calls[1].values,p.task);
 assert.deepEqual(calls[2].values,p.next);
 assert.deepEqual(receipt,{id:'recorded',amount:1111,task:true,next:true});
});
test('固定課只新增該次完課，不動整組規則，也不寫入未勾選的項目',async()=>{
 const {calls,db}=fake({amount:1200});
 const occurrence={...row,virtual_occurrence:true,visit_fee:0,schedule_id:'series',scheduled_date:'2026-12-31',updated_at:null};
 const p=plan({schedule:false,title:'',details:''},[],occurrence);
 await applyAfterClass(db,occurrence,person,p,()=>true);
 assert.equal(calls.length,1);
 assert.equal(calls[0].kind,'insert');
 assert.equal(calls[0].table,'lesson_records');
 assert.equal(calls[0].values.schedule_id,occurrence.schedule_id);
 assert.equal(calls[0].values.scheduled_date,occurrence.scheduled_date);
 assert.equal(calls[0].values.type,'lesson');
 assert.equal(calls[0].values.status,'未付款');
});
test('缺少版本、登入失效、更新失敗均阻擋後續寫入',async()=>{
 const {calls,db}=fake({failed:'complete'});
 await assert.rejects(applyAfterClass(db,row,person,plan(),()=>false),/身分/);
 await assert.rejects(applyAfterClass(db,{...row,updated_at:null},person,plan(),()=>true),/版本/);
 assert.equal(calls.length,0);
 await assert.rejects(applyAfterClass(db,row,person,plan(),()=>true),/確認完課|課程已變更/);
 assert.deepEqual(calls.map(c=>c.kind),['update']);
});
test('指派或續排部分失敗不重複完課，保留另一項結果',async()=>{
 for(const failure of ['schedule','homework'])for(const key of ['failed','throwOn']){
  const {calls,db}=fake({[key]:failure});
  const receipt=await applyAfterClass(db,row,person,plan(),()=>true);
  assert.equal(receipt.task,failure!=='homework');
  assert.equal(receipt.next,failure!=='schedule');
  assert.equal(receipt.amount,1300);
  assert.deepEqual(calls.map(c=>c.kind),['update','assign_homework','insert']);
 }
});
test('送出途中切換身分，不再以新身分代辦上一個帳號的作業與續排',async()=>{
 for(const stop of ['complete','homework']){
  let active=true;
  const {calls,db}=fake({after:operation=>{if(operation===stop)active=false}});
  await applyAfterClass(db,row,person,plan(),()=>active);
  assert.deepEqual(calls.map(c=>c.kind),stop==='complete'?['update']:['update','assign_homework']);
 }
});
