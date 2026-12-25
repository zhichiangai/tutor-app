import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../v2/lesson-desk.js',import.meta.url)).toString('base64');
const {routeOf,departure,dailyDesk,monthFigures,numericCSV,renderLessonDesk}=await import('data:text/javascript;base64,'+source);
const route={mode:'到府',zone:'大安區',travel:25,early:10,cost:120};
const row={id:'one',student_id:'child',teacher_id:'teacher',owner_id:'teacher',workspace_id:'mine',
 lesson_date:'2026-12-26',type:'lesson',actual_hours:1.5,hours:2,total_amount:'875.00',visit_fee:125,
 start_time:'17:00:00',end_time:'18:30:00',subject:'=1+1'};
const planned={...row,type:'planned'};
const at=Date.parse('2026-12-26T16:10+08:00');
test('出發時間採台灣時間、提早抵達並支援跨日，遠距不計交通',()=>{
 assert.equal(departure(planned,route,at),'建議 16:25 出發 · 還有 15 分鐘');
 assert.equal(departure(planned,route,at+16*60000),'建議 16:25 出發 · 請準備出發');
 assert.equal(departure({...planned,start_time:'00:10',lesson_date:'2026-12-27'},route,at),'建議 23:35 出發');
 const remote=routeOf({...route,mode:'遠距自理'});
 assert.equal(departure(planned,remote,at),'');
 assert.deepEqual(remote,{mode:'遠距自理',zone:'',travel:0,cost:0,early:0});
 assert.equal(routeOf({...route,travel:-4}),null);
 assert.equal(routeOf({...route,early:0.6}),null);
 assert.equal(routeOf({...route,zone:'門牌123號'}),null);
});
test('已過時間的預排另列，請假和移動紀錄不會出現在下一堂',()=>{
 const past={...planned,id:'past',start_time:'11:00',end_time:'12:00'};
 const current={...planned,id:'live',start_time:'16:00',end_time:'16:30'};
 assert.deepEqual(dailyDesk([row,planned,current,past,{...planned,type:'leave'},{...planned,type:'moved'}],at),
  {future:[current,planned],late:[past],done:[row]});
});
test('交通費只加一次，按實際時數與往返時間計算，排除其他月份、未完成、團隊及測試課',()=>{
 const items=[row,planned,{...row,source:'team'},{...row,is_qa:true},{...row,lesson_date:'2027-01-01'}];
 const totals=monthFigures(items,'2026-12',()=>route);
 assert.deepEqual(totals,{month:'2026-12',count:1,missing:0,invalid:0,tuition:750,fees:125,cost:120,hours:1.5,commute:60,net:755,rate:302});
 const csv=numericCSV(totals);
 assert.match(csv,/2026-12,1,750,125,1.5,60,120,755,302/);
 assert.doesNotMatch(csv,/child|大安|=1|teacher/);
 for(const mod of [{month:'=1'},{rate:NaN},{cost:'=3'}])assert.throws(()=>numericCSV({...totals,...mod}));
});
test('缺少交通設定或金額資料時避免誤報，禁止不完整匯出',()=>{
 const items=[row,{...row,total_amount:null},{...row,actual_hours:0}];
 const r=monthFigures(items,'2026-12',()=>null);
 assert.equal(r.invalid,2);
 assert.equal(r.missing,1);
 assert.equal(r.rate,null);
 assert.throws(()=>numericCSV(r));
});
test('最小 DOM 模擬只顯示已授權老師的個人課程，失效後舊按鈕不可操作',()=>{
 class Element{
  children=[];
  append(x){this.children.push(x)}
  replaceChildren(){this.children=[]}
  setAttribute(){}
  showModal(){}
  close(){}
  remove(){body.children=body.children.filter(item=>item!==this)}
  get items(){return [this,...this.children.flatMap(x=>x.items)]}
  find(label){return this.items.find(x=>x.textContent===label)}
 }
 const root=new Element(),body=new Element();
 globalThis.document={body,getElementById:()=>root,createElement:()=>new Element()};
 let logged=true,opened=0;
 const ctx={uid:'teacher',workspace:'mine',valid:()=>logged,students:[{id:'child',teacher_id:'teacher',name:'測試'}],
  official:()=>true,openLessonPopup:()=>opened++,lessons:[row,...[
   {owner_id:'other'},{workspace_id:'other'},{source:'team'},{student_id:'unknown'}
  ].map(extra=>({...planned,lesson_date:'2030-05-01',subject:'不應出現',...extra}))]};
 try{
  renderLessonDesk(ctx);
  assert.ok(root.find('測試 · =1+1'));
  assert.ok(root.items.every(x=>!x.textContent?.includes('不應出現')));
  root.find('進入課程中心').onclick();
  const before=body.find('查看或補寫紀錄');
  assert.ok(before);logged=false;before.onclick();assert.equal(opened,0);
  renderLessonDesk(null);
  assert.equal(root.hidden,true);assert.equal(body.children.length,0);
 }finally{renderLessonDesk(null);delete globalThis.document}
});
