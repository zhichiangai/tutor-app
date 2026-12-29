import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../v2/'+name,import.meta.url),'utf8');
const app=read('app.js'),admin=read('ops-ui.js');
const mock=()=>{
 const nodes=new Map(),events=[];
 const element=()=>({
  value:'',textContent:'',children:[],elements:{experience:{value:'操作卡住'}},
  append(...items){this.children.push(...items)},replaceChildren(){this.children=[];this.textContent=''},
  showModal(){this.open=true},close(){this.open=false},querySelector:get,focus(){this.focused=true},
  reset(){},classList:{toggle(){}}
 });
 function get(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)}
 const state={role:'student',team:false,access:''},activeUser={id:'example'};
 const context=vm.createContext({document:{createElement:element,getElementById:get},HTMLDialogElement:class{},
  $:s=>get(s.slice(1)),state,activeUser,authPhase:'ready',innerWidth:390,
  client:{rpc:async(n,p)=>{events.push([n,p]);return {error:{}}}},
  isTeamWorkspace:()=>state.team,
  v5TeamUI:{isManager:()=>state.access==='manager',isTeaching:()=>state.access==='member'},
  canOpenTeamSection:k=>k==='projects'||state.access==='manager'||k==='learning'&&state.access==='member',
  setView:v=>events.push(v),setTeamSection:k=>events.push(k)});
 vm.runInContext(app.slice(app.indexOf('let inboxSession='),app.indexOf('function renderAuthUI()')),context);
 context.syncInbox(activeUser);
 function search(s=''){
  const guide=get('support-guide');guide.open=true;guide.ontoggle();
  get('support-query').value=s;get('support-query').oninput();
  return get('support-results').children.map(a=>a.children);
 }
 return {get,state,events,search};
};
test('學生與家長查詢不同，前往對應分頁不寫入工單',()=>{
 const {get,state,events,search}=mock();
 let student=search('作業');
 assert.equal(get('support-role').textContent,'學生');
 assert.ok(student.length>0);
 assert.match(student[0][1].textContent,/已繳交/);
 student[0][2].onclick();
 assert.deepEqual(events,['student-work']);
 assert.equal(search('課費').length,0);
 state.role='parent';
 const family=search('交通費');
 assert.equal(get('support-role').textContent,'家長');
 assert.match(family[0][1].textContent,/老師確認/);
 family[0][2].onclick();
 assert.deepEqual(events,['student-work','billing']);
});
test('老師從課後說明進入課表，團隊權限變更後舊捷徑失效',()=>{
 const {get,state,events,search}=mock();
 state.role='teacher';
 search('課後速記')[0][2].onclick();
 assert.deepEqual(events,['calendar']);
 state.team=true; state.access='manager';
 const shortcut=search('帳務')[0][2];
 shortcut.onclick();
 assert.deepEqual(events,['calendar','billing']);
 state.access='member';
 shortcut.onclick();
 assert.equal(get('support-role').textContent,'團隊老師');
 assert.equal(search('帳務').length,0);
 search('課表')[0][2].onclick();
 state.access='';
 assert.equal(search('課表').length,0);
 assert.equal(get('support-role').textContent,'團隊邀請');
 assert.deepEqual(events,['calendar','billing','learning']);
});
test('沒有結果可轉人工，保留草稿，不送出搜尋詞或敏感內容',()=>{
 const {get,events,search}=mock();
 get('textarea').value='保留這則草稿';
 assert.equal(search('未收錄問題').length,0);
 assert.match(get('support-count').textContent,/找不到/);
 get('support-contact').onclick();
 assert.equal(get('textarea').value,'保留這則草稿');
 assert.ok(get('textarea').focused);
 get('textarea').value='回報信箱 a@example.test';
 get('ops-report').onsubmit({preventDefault(){}});
 assert.match(get('ops-hint').textContent,/移除/);
 assert.deepEqual(events,[]);
 get('textarea').value='無法查看預排課程';
 get('ops-report').onsubmit({preventDefault(){}});
 assert.equal(events.length,1);
 assert.equal(events[0][1].p_body,'無法查看預排課程');
 assert.match(events[0][1].p_context,/學生.*手機版/);
});
function overview(tickets,q=''){
 const ctx=vm.createContext({data:{scope:'test',checked_at:'2026-12-29T00:00:00Z',tickets},
  stages:{open:'待處理',done:'已結案'},pending:t=>t.stage!=='done',panel:(_,s)=>s,
  go:(k,s)=>s,table:(_,rows)=>'表格'+rows.map(r=>r[0]).join('|'),
  short:String,time:String,tag:String,person:String,account:String,esc:String,action:String});
 vm.runInContext(admin.slice(admin.indexOf('function tickets(q)'),admin.indexOf('function editTicket(')),ctx);
 return ctx.tickets(q);
}
test('回覆與結案分開計數，急件排序、資料範圍、週別、舊紀錄及身分分群',()=>{
 const items=[
  {id:'closed',stage:'done',created_at:'2026-12-22T00:00:00Z'},
  {id:'responded',stage:'waiting',created_at:'2026-12-25',context:'家長 ／ 電腦版',reply:'已回覆'},
  {id:'empty',stage:'open',memo:'內部備註',reply:'  ',created_at:'2026-12-26',context:'<未驗證>'},
  {id:'stuck',stage:'open',topic:'試用回饋｜操作卡住',created_at:'2026-12-27',context:'學生 ／ 手機版'}];
 const view=overview(items);
 assert.match(view,/內部測試 · 已載入 4 件工單 · 近 7 天新增 3 件，其中 1 件已有回覆/);
 assert.match(view,/表格stuck\|empty\|responded\|closed/);
 assert.doesNotMatch(view,/<未驗證>|內部備註<\/td>/);
 for(const [q,ids] of Object.entries({unanswered:'stuck|empty',following:'responded',urgent:'stuck',resolved:'closed',learner:'stuck',family:'responded',unknown:'empty|closed'}))
  assert.equal(overview(items,q).split('表格').at(-1),ids);
 assert.match(overview([{id:'a',stage:'open'}]),/日期不全/);
 assert.match(overview([]),/已載入 0 件工單/);
});
