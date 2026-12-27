import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=file=>import('data:text/javascript;base64,'+readFileSync(new URL('../v2/'+file+'.js',import.meta.url)).toString('base64'));
const {deskPlan,transferNotice,monthFigures,renderLessonDesk}=await load('lesson-desk');
const {classroom}=await load('classroom');
const t=(time,date='2026-12-29')=>Date.parse(date+'T'+time+':00+08:00');
const lesson=(id,start_time,end_time,extra={})=>({
 id,start_time,end_time,lesson_date:'2026-12-29',type:'planned',student_id:'one',owner_id:'teacher',
 workspace_id:'here',subject:'英文',...extra
});
const first=lesson('a','15:00','16:00');
const second=lesson('b','16:15','17:15');
const route={mode:'到府',travel:25,early:10,cost:100};
test('台北時間剛下課先補登，保留下一堂提醒；下一堂開始即切換到簽到',()=>{
 const rows=[second,first,lesson('cancelled','16:00','17:00',{type:'leave'})];
 const recent=deskPlan(rows,t('16:00'));
 assert.equal(recent.focus.id,'a');
 assert.equal(recent.next.id,'b');
 assert.equal(recent.stage,'recent');
 assert.equal(recent.count,2);
 assert.equal(recent.closing,true);
 const live=deskPlan(rows,t('16:15'));
 assert.equal(live.focus.id,'b');
 assert.equal(live.stage,'live');
 assert.deepEqual(live.late,[first]);
 const tomorrow={...second,lesson_date:'2026-12-30'};
 assert.equal(deskPlan([first,tomorrow],t('17:01')).stage,'upcoming');
 assert.equal(deskPlan([first],t('17:01')).stage,'late');
 assert.equal(deskPlan([],t('17:01')).stage,'empty');
 assert.equal(deskPlan([],t('23:59','2028-02-26')).closing,false);
 assert.equal(deskPlan([],t('00:00','2028-02-27')).closing,true);
});
test('依上一堂的實際下課時間計算接續空檔，不推薦不存在的交通時間',()=>{
 assert.match(transferNotice([first,second],second,route),/兩堂相隔 15 分鐘.*還差 20 分鐘/);
 const done={...first,type:'lesson',actual_end_time:'16:10'};
 assert.match(transferNotice([done],second,route),/還差 30 分鐘/);
 assert.match(transferNotice([done],second,null),/請確認移動時間/);
 assert.match(transferNotice([{...done,actual_end_time:'16:20'}],second,null),/重疊/);
 assert.equal(transferNotice([first],second,{...route,travel:5}),'');
 assert.equal(transferNotice([{...first,type:'leave'},{...first,type:'moved'}],second,route),'');
 assert.equal(transferNotice([first],{...second,type:'lesson'},route),'');
 const before=lesson('c','23:20','23:50');
 const after=lesson('d','00:05','01:05',{lesson_date:'2026-12-30'});
 assert.match(transferNotice([before,after],after,route),/還差 20 分鐘/);
});
test('有效時薪採實際授課時間，計費時數另計、交通費不重複加入',()=>{
 const done={...first,type:'lesson',actual_start_time:'15:00:00',actual_end_time:'17:00:00',
  actual_hours:1,total_amount:1600,visit_fee:100};
 const totals=monthFigures([done],'2026-12',()=>route);
 assert.equal(totals.hours,2);
 assert.equal(totals.commute,60);
 assert.equal(totals.net,1500);
 assert.equal(totals.rate,500);
 const incomplete=monthFigures([{...done,actual_end_time:null}],'2026-12',()=>route);
 assert.equal(incomplete.invalid,1);
 assert.equal(incomplete.rate,null);
});
function makeDocument(){
 const element=()=>({
  children:[],append(x){this.children.push(x)},replaceChildren(){this.children=[]},
  setAttribute(){},showModal(){this.open=true},close(){this.open=false},
  contains(x){return this.all.includes(x)},
  get all(){return [this,...this.children.flatMap(x=>x.all)]},
  find(label){return this.all.find(n=>n.textContent===label)}
 });
 const root=element();
 return {root,body:element(),getElementById:()=>root,createElement:element};
}
test('首頁可以直接補登、開啟當堂簽到或月底收款，無須經過其他學生',async()=>{
 const now=Date.now;
 const {root}=globalThis.document=makeDocument();
 const events=[];
 const ctx={uid:'teacher',workspace:'here',valid:()=>true,lessons:[first,second],
  students:[{teacher_id:'teacher',id:'one',name:'甲'}],
  openBilling:month=>events.push(month),
  openLessonPopup:id=>events.push('edit '+id),
  openClassroom:(_,id)=>events.push('check '+id)};
 try{
  Date.now=()=>t('16:03');
  renderLessonDesk(ctx);
  await root.find('完成上課與回饋').onclick();
  assert.ok(root.find('查看下一堂'));
  await root.find('月底對帳').onclick();
  Date.now=()=>t('16:18');
  renderLessonDesk(ctx);
  const checkIn=root.find('開啟簽到');
  await Promise.all([checkIn.onclick(),checkIn.onclick()]);
  assert.deepEqual(events,['edit a','2026-12','check b']);
 }finally{renderLessonDesk(null);Date.now=now;delete globalThis.document}
});
test('同一週的固定課程以規則及原上課日選定，避免誤選其他學生',async()=>{
 const doc=globalThis.document=makeDocument();
 doc.querySelector=()=>doc.root;
 const items=[
  {day:'2026-12-29',origin:'2026-12-29',rule:'a',subject:'第一堂'},
  {day:'2026-12-30',origin:'2026-12-31',rule:'a',subject:'改期課'},
 ];
 const db={rpc:async name=>({data:name==='series_times'?items:[]})};
 try{
  await classroom(db,true,null,'rule:a:2026-12-31');
  assert.match(doc.root.all.find(x=>x.textContent?.startsWith('改期課')||x.textContent?.startsWith('第一堂')).textContent,/^改期課/);
 }finally{delete globalThis.document}
});
