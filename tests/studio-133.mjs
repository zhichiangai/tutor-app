import test from 'node:test';
import assert from 'node:assert/strict';
import {studioPeriod,studioIssues,studioConflicts,studioAgenda,createTeamStudio} from '../v2/team-studio.js';

const period=studioPeriod(new Date('2026-11-30T16:00:00Z'));
const project={
 project_id:'math',name:'數學',status:'active',assigned_teacher_count:1,enrolled_student_count:1,
 scheduled_lessons:0,completed_lessons:0,unconfirmed_completed_lessons:0,
 confirmed_receivable_cents:0,direct_net_cents:0,advance_net_cents:0,outstanding_cents:0
};
const report={team_id:'team',month:period.month,currency:'TWD',projects:[project],
 financial_authority:'manager_only',cash_verified_by_bank:false,ledger_basis:'net_after_immutable_reversals'};
const issues=changed=>studioIssues({...report,...changed},'team',period.month);
test('台灣月份與跨年邊界，不受瀏覽器時區影響',()=>{
 assert.deepEqual(period,{month:'2026-12-01',end:'2027-01-01',label:'12 月'});
 assert.equal(studioPeriod(new Date('2026-11-30T15:59:59Z')).month,'2026-11-01');
});
test('待指派與未排課分開，已封存專案仍計入應收，扣除實收及預付折抵',()=>{
 const list=[project,{...project,project_id:'art',assigned_teacher_count:0},
  {...project,project_id:'old',status:'archived',assigned_teacher_count:0,completed_lessons:2,
   unconfirmed_completed_lessons:1,confirmed_receivable_cents:48000,direct_net_cents:35000,advance_net_cents:7000,outstanding_cents:6000},
  {...project,project_id:'new',enrolled_student_count:0}];
 const model=issues({projects:list});
 assert.deepEqual(model.assign,[list[1]]);
 assert.deepEqual(model.plan,[project]);
 assert.equal(model.balance,6000);
 assert.equal(model.pending,1);
 assert.equal(model.check,false);
});
test('未知資料、錯置月份／團隊或帳目不合不顯示誤導性金額',()=>{
 for(const item of [{financial_authority:null},{team_id:'other'},{month:period.end},{currency:'USD'},
  {cash_verified_by_bank:true},{ledger_basis:'old'},{projects:[project,project]},{projects:null},
  {projects:[{...project,outstanding_cents:null}]}])assert.equal(issues(item),null);
 const model=issues({projects:[{...project,direct_net_cents:1}]});
 assert.equal(model.check,true);
 assert.equal(model.balance,null);
});
const slot=(id,from,to,teacher='t',student='s')=>({
 id,team_id:'team',teacher_user_id:teacher,student_id:student,project_id:'math',status:'scheduled',
 lesson_start:'2070-01-01T'+from+':00Z',lesson_end:'2070-01-01T'+to+':00Z'
});
test('不重複計算師生同時撞課，含包覆區間、相鄰界線與已取消時段',()=>{
 const slots=[slot(1,'09:00','12:00'),slot(2,'09:30','10:00'),slot(3,'10:00','10:30','other'),
  slot(4,'11:00','11:30','t','other'),slot(5,'12:00','13:00'),{...slot(6,'12:00','13:00'),status:'cancelled'}];
 const result=studioConflicts(slots.reverse(),'team');
 assert.equal(result.total,4);
 assert.equal(result.first.id,1);
 assert.equal(studioConflicts(slots,'other'),null);
 assert.equal(studioConflicts([slot(7,'09:00','08:00')],'team'),null);
});
const data={managed:[{workspace_id:'space',manager_user_id:'lead'}],
 projects:[{id:'math',status:'active',workspace_id:'space'}],
 assignments:[{workspace_id:'space',project_id:'math',user_id:'teacher'}],
 members:[{workspace_id:'space',user_id:'lead'},{workspace_id:'space',user_id:'teacher'}],
 studios:[{id:'team',workspace:'space',manager:true,today:1,overdue:0,unread:0,lessons:[]}]};
test('一般老師僅取本人已指派且同團隊的最近課程',()=>{
 const late=slot(1,'16:00','17:00','teacher'),early=slot(2,'12:00','13:00','teacher');
 const studio={...data.studios[0],lessons:[late,slot(3,'09:00','10:00','lead'),
  {...early,project_id:'other'},early]};
 assert.deepEqual(studioAgenda(studio,data,'teacher'),{manager:false,lessons:[late,early],next:early});
 assert.equal(studioAgenda(studio,data,'stranger').lessons.length,0);
 assert.equal(studioAgenda(studio,{...data,assignments:[]},'teacher').next,undefined);
});
function mount(t){
 const saved=globalThis.document;
 class Element{
  constructor(){this.children=[];this.dataset={}}
  setAttribute(){}
  append(...list){this.children.push(...list)}
  replaceChildren(...list){this.children=list}
  get text(){return [this.textContent,...this.children.map(c=>c.text)].join(' ')}
 }
 const root=new Element(),calls=[];
 globalThis.document={createElement:()=>new Element(),getElementById:()=>root,body:{classList:{contains:()=>true}}};
 t.after(()=>{globalThis.document=saved});
 let id='teacher',resolve;
 const delayed=new Promise(done=>{resolve=done});
 const client={rpc(name,args){
  calls.push(name);
  if(name==='studio_brand')return {data:{manager:true,available:true,roster:[{state:'pending'}]}};
  return delayed.then(()=>({data:{...report,month:args.p_month}}));
 },from(name){calls.push(name);throw Error('offline')}};
 const studio=createTeamStudio({getClient:()=>client,getUser:()=>({id}),openBrand(){}});
 const render=user=>{id=user;studio.clear();studio.render(data,'space')};
 return {render,root,calls,resolve};
}
test('一般老師不發出營運與審閱查詢，主管舊請求不能回填到新身分',async t=>{
 const {render,root,calls,resolve}=mount(t);
 render('teacher');
 assert.deepEqual(calls,[]);
 assert.match(root.text,/我的下一堂/);
 render('lead');
 assert.equal(calls.length,3);
 render('teacher');
 resolve();
 await new Promise(setImmediate);
 assert.doesNotMatch(root.text,/待收|營運焦點|師資簡介待審/);
 assert.equal(calls.length,3);
});
test('單一區塊失敗時不顯示為零，其餘資料獨立可用',async t=>{
 const {render,root,resolve}=mount(t);
 render('lead');
 resolve();
 await new Promise(setImmediate);
 assert.match(root.text,/時段重疊待確認/);
 assert.match(root.text,/師資簡介待審 1 份/);
 assert.match(root.text,/1 個專案本月未排課/);
 assert.match(root.text,/本月待收 NT\$0/);
});
