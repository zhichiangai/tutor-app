// Synthetic family with multiple guardianship links, no network or production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {courseItems} from '../v2/materials.js';

const read=name=>readFileSync(new URL('../v2/'+name+'.js',import.meta.url),'utf8');
const moduleFns=(name,keys)=>new Function(read(name).replace(/^export /gm,'')+'\nreturn {'+keys+'}')();
const modules={
 ...moduleFns('payment-ledger','lessonAllocation,amount,eligiblePeriodLessons,allocateOldestFirst'),
 ...moduleFns('scheduling','expandSchedules,isVirtualOccurrence')
};
const source=read('app').replace(/^import .* from "\.\/[^"]+";/gm,'').replace(/\nmain\(\);\s*$/,'');
function family(){
 const nodes=new Map(),checks=[],confirmations=[];
 const get=selector=>{
  if(!nodes.has(selector))nodes.set(selector,{
   open:false,value:'',textContent:'',innerHTML:'',dataset:{},disabled:false,
   classList:{add(){},remove(){},toggle(){}},closest:()=>({firstChild:{}}),
   addEventListener(){},showModal(){this.open=true},close(){this.open=false}
  });
  return nodes.get(selector);
 };
 let report='';
 const fakeWindow={open:()=>({document:{write(s){report=s},close(){}},focus(){},print(){}})};
 const document={querySelector:get,querySelectorAll:key=>key==='#payment-batch-history [data-billing-export-id]:checked'?checks:[],
  addEventListener(){}};
 const storage={getItem:key=>key.startsWith('tutor_v3_period_')?
  JSON.stringify({studentId:'a',start:'2026-12-02',end:'2026-12-04'}):null,setItem(){},removeItem(){}};
 const app=new Function('document','localStorage','window','confirm','setTimeout',...Object.keys(modules),
  source+'\nactiveUser={id:"p"};return {state,visibleStudents,visibleFamilyRows,visibleCourseRequests,visibleVisits,visitEvents,calendarLessons,renderParentLearning,renderBilling,visiblePaymentBatches,openPeriodModal,periodFormRows,submitPeriod,exportSelectedBilling}')(
  document,storage,fakeWindow,text=>{confirmations.push(text);return false},()=>{},...Object.values(modules));
 const students=[{id:'a',teacher_id:'t',name:'小宇',subject:'數學'},
  {id:'b',teacher_id:'u',name:'小晴',subject:'英文'},
  {id:'c',teacher_id:'u',name:'測試孩子',subject:'測試',is_qa:true},
  {id:'x',teacher_id:'p',name:'老師自己的學生'}];
 const lessons=students.map((s,i)=>({id:'l'+s.id,student_id:s.id,owner_id:s.teacher_id,
  lesson_date:'2026-12-14',type:'lesson',hours:1,subject:s.subject,lesson_content:s.name+'的進度',
  total_amount:[500,700,1500,900][i],start_time:'15:00',end_time:'16:00'}));
 const guardians=students.slice(0,3).map(s=>({student_id:s.id,teacher_id:s.teacher_id,guardian_id:'p'}));
 const paymentBatches=guardians.map(g=>({id:'pay'+g.student_id,student_id:g.student_id,teacher_id:g.teacher_id,
  period_start:'2026-12-01',period_end:'2026-12-31',paid_on:'2026-12-19',parent_id:'p',paid_amount:50,status:'pending'}));
 Object.assign(app.state,{role:'parent',mode:'live',enabledRoles:['parent','teacher'],students,lessons,guardians,
  month:new Date(2026,11,1),workspaces:[{owner_id:'t',name:'陳老師'},{owner_id:'u',name:'林老師'}],
  paymentBatches,requests:[{kind:'leave',student_id:'b',teacher_id:'u',parent_id:'p',status:'pending',note:'請假原因'},
   {kind:'payment',student_id:'a',teacher_id:'t',parent_id:'p',status:'approved',note:'另一位付款紀錄'}]});
 return {...app,get,checks,report:()=>report,confirmations};
}
test('selected child scopes calendar, progress, fees, payment history and report confirmation',async()=>{
 const app=family(),{state,get}=app;
 state.childFocus='b';
 assert.deepEqual(app.visibleStudents().map(s=>s.id),['b']);
 assert.deepEqual(app.visibleStudents(true).map(s=>s.id),['a','b','c']);
 assert.deepEqual(app.calendarLessons().map(l=>l.id),['lb']);
 app.renderParentLearning();app.renderBilling();
 assert.match(get('#parent-learning').innerHTML,/小晴的進度/);
 assert.doesNotMatch(get('#parent-learning').innerHTML,/小宇的進度/);
 assert.match(get('#billing-summary').innerHTML,/NT\$ 700/);
 assert.doesNotMatch(get('#billing-summary').innerHTML,/1,200|1,500/);
 assert.doesNotMatch(get('#requests-list').innerHTML,/請假原因|另一位付款紀錄/);
 assert.match(get('#calendar-requests-list').innerHTML,/請假原因/);
 assert.deepEqual(app.visiblePaymentBatches().map(b=>b.id),['payb']);
 app.openPeriodModal();
 assert.equal(get('#period-student').value,'b');
 assert.equal(get('#period-start').value,'2026-12-01');
 assert.equal(get('#period-end').value,'2026-12-31');
 assert.equal(get('#period-paid-amount').value,'700.00');
 await app.submitPeriod({preventDefault(){}});
 assert.match(app.confirmations[0],/小晴 · 英文 · 林老師[\s\S]*NT\$ 700/);
});
test('all children show a household summary, exclude QA and require deliberate payment selection',()=>{
 const app=family(),{state,get}=app;
 app.renderBilling();
 assert.match(get('#billing-summary').innerHTML,/NT\$ 1,200/);
 assert.doesNotMatch(get('#billing-list').innerHTML,/測試孩子/);
 app.openPeriodModal();
 assert.equal(get('#period-student').value,'');
 assert.equal(get('#period-submit').disabled,true);
 assert.equal(get('#period-paid-amount').value,'');
 assert.equal(app.periodFormRows().valid,false);
 state.childFocus='c';get('#period-student').value='c';
 assert.equal(app.periodFormRows().valid,false);
 state.role='student';
 assert.deepEqual(app.visiblePaymentBatches(),[]);
});
test('revoked links and changed teacher scope never fall back to another payment target',()=>{
 const app=family(),{state,get}=app;
 state.childFocus='b';app.openPeriodModal();
 state.parentTeacherFilter='t';
 assert.deepEqual(app.calendarLessons(),[]);
 assert.equal(app.periodFormRows().valid,false);
 assert.deepEqual(app.visiblePaymentBatches(),[]);
 state.parentTeacherFilter='all';state.guardians=state.guardians.filter(g=>g.student_id!=='b');
 app.renderBilling();app.renderParentLearning();
 assert.equal(get('#period-modal').open,false);
 assert.equal(get('#period-paid-amount').value,'');
 assert.doesNotMatch(get('#parent-learning').innerHTML,/小宇|小晴/);
 assert.deepEqual(app.visiblePaymentBatches(),[]);
 state.childFocus='';
 assert.deepEqual(app.visiblePaymentBatches().map(b=>b.id),['paya']);
});
test('partial reports are separated and exports recheck current scope even with stale selections',()=>{
 const app=family(),{state,get}=app;
 state.childFocus='b';
 state.paymentBatchItems=[{batch_id:'payb',lesson_id:'lb',allocated_amount:50}];
 state.paymentBatches.push({...state.paymentBatches[1],id:'wrong',teacher_id:'t'});
 app.renderBilling();app.openPeriodModal();
 assert.match(get('#billing-summary').innerHTML,/待付款.*NT\$ 650.*已回報，等老師確認.*NT\$ 50/);
 assert.equal(get('#period-paid-amount').value,'650.00');
 app.checks.push(...state.paymentBatches.map(b=>({dataset:{billingExportId:b.id}})));
 app.exportSelectedBilling('pdf');
 assert.match(app.report(),/小晴 · 英文 · 林老師/);
 assert.match(app.report(),/1 筆/);
 assert.doesNotMatch(app.report(),/小宇|測試孩子/);
});
test('same names cannot mix guardian and student changes or redirect a notification to another lesson',()=>{
 const app=family(),{state}=app;
 state.workspaces.forEach(w=>w.name='我的家教空間');
 state.profiles=[{id:'t',display_name:'陳老師'},{id:'u',display_name:'林老師'}];
 app.openPeriodModal();
 assert.match(app.get('#period-student').innerHTML,/小宇 · 數學 · 陳老師.*小晴 · 英文 · 林老師/);
 const visits=['a','b','b',null].map((student_id,n)=>({student_id,id:'v'+n,name:'同名學生',rev:'rev'+n}));
 const requests=[...visits.map(v=>({...v,audience:'guardian'})),{student_id:'b',id:'self',audience:'student'}];
 const ids=rows=>rows.map(x=>x.id);
 state.childFocus='b';
 assert.deepEqual(ids(app.visibleCourseRequests(requests)),['v1','v2']);
 assert.deepEqual(ids(app.visitEvents(visits,'parent')),['v1','v2']);
 assert.deepEqual(ids(app.visibleVisits(visits,'v2')),['v2']);
 assert.deepEqual(app.visibleVisits(visits,'v0'),[]);
 state.childFocus='';state.parentTeacherFilter='t';
 assert.deepEqual(ids(app.visibleCourseRequests(requests)),['v0']);
 assert.deepEqual(ids(app.visibleVisits(visits)),['v0']);
 state.guardians=[];
 assert.deepEqual(app.visibleVisits(visits),[]);
 assert.deepEqual(app.visibleCourseRequests(requests),[]);
 state.role='student';
 assert.deepEqual(ids(app.visibleCourseRequests(requests)),['self']);
});
function materialFixture(){
 const nodes=[];
 const createElement=tag=>{
  const el={tag,open:false,append(){},replaceChildren(){},setAttribute(){},removeAttribute(){},
   dataset:{},files:[],insertBefore(){},options:[],
   add(option){if(!this.options.length)this.value=option.value;this.options.push(option)},
   contains(){return true},showModal(){this.open=true},close(){this.open=false}};
  nodes.push(el);return el;
 };
 const dialog=createElement('dialog');
 const materialModule=read('materials').replace(/^import .*$/m,'').replace(/^export /gm,'');
 function Option(label,value){this.label=label;this.value=value}
 const materials=new Function('document','location','Option',read('file-panel').replace(/^export /gm,'')+
  '\n'+materialModule+'\nreturn materials')({createElement,querySelector:()=>dialog},{hostname:'localhost'},Option);
 const db={rpc:async name=>{
  if(name==='lesson_upload_targets')return {data:['a','b'].map(id=>({id,label:'同名學生'}))};
  if(name==='lesson_upload_limits')return {data:{pdf:10,image:5,available:1e6}};
  if(name==='my_file_status')return {data:[{label:'跨課程處理中的附件',state:'queued',bytes:30}]};
  return {data:['a','b','c','x'].map(student_id=>({
   student_id,student_name:'同名學生',title:'連結'+student_id,label:'檔案'+student_id,url:'https://drive.google.com/file/d/abc/view'
  }))};
 }};
 return {db,nodes,materials};
}
test('shared links and downloadable files apply the same family scope, including teacher-only filters',async()=>{
 const app=family(),{state}=app;
 const {db,nodes,materials}=materialFixture();
 state.parentTeacherFilter='u';
 await materials(db,'parent',app.visibleStudents(),()=>true,app.visibleFamilyRows);
 await nodes.find(n=>n.className==='file-toggle').onclick();
 assert.deepEqual(nodes.filter(n=>n.tag==='strong').map(n=>n.textContent),['連結b','連結c','檔案b','檔案c']);
});
test('student course filters use link IDs and cannot override family or teacher visibility',()=>{
 const rows=['a','b'].map(student_id=>({student_id,student_name:'同名學生'}));
 const familyScope=items=>items.filter(x=>x.student_id==='a');
 assert.deepEqual(courseItems(rows,'student',null,'b'),[rows[1]]);
 assert.deepEqual(courseItems(rows,'student',null,'removed'),[]);
 assert.deepEqual(courseItems(rows,'student',null,null),rows);
 assert.deepEqual(courseItems(rows,'parent',familyScope,'b'),[rows[0]]);
 assert.deepEqual(courseItems(rows,'teacher',null,'a'),rows);
});
test('my courses selects the matching links and attachments and skips unscoped pending uploads',async()=>{
 const {db,nodes,materials}=materialFixture();
 await materials(db,'student',[],()=>true,null,'b');
 await nodes.find(n=>n.className==='file-toggle').onclick();
 assert.deepEqual(nodes.find(n=>n.tag==='select').options.map(o=>o.value),['b']);
 assert.deepEqual(nodes.filter(n=>n.tag==='strong').map(n=>n.textContent),['連結b','檔案b']);
});
