import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../v2/'+name,import.meta.url),'utf8');
const code=read('app.js');
const admin=read('ops-ui.js');
const tick=()=>new Promise(r=>setImmediate(r));
function inbox(){
 const nodes=new Map(),calls=[];
 const create=()=>({
  value:'',textContent:'',children:[],elements:{experience:{value:'操作卡住'}},
  classList:{toggle(){}},focus(){},showModal(){this.open=true},close(){this.open=false},
  append(...n){this.children.push(...n)},replaceChildren(){this.children=[];this.textContent=''},
  querySelector(q){return get(q)},reset(){get('feedback-body').value=''}
 });
 const get=id=>{if(!nodes.has(id))nodes.set(id,create());return nodes.get(id)};
 const client={rpc:async(name,p)=>{
  calls.push({name,p});return {data:{messages:p.p_body?[{topic:p.p_topic,body:p.p_body,created_at:0,stage:'open',reply:'收到'}]:[]}};
 }};
 const ctx=vm.createContext({client,innerWidth:390,authPhase:'ready',state:{role:'student'},
  HTMLDialogElement:class {},document:{getElementById:get,createElement:create},$:s=>get(s.slice(1))});
 vm.runInContext(code.slice(code.indexOf('let inboxSession='),code.indexOf('function renderAuthUI()')),ctx);
 function login(id){ctx.activeUser=id?{id}:null;ctx.syncInbox(ctx.activeUser)}
 function submit(v){get('feedback-body').value=v;get('feedback-form').onsubmit({preventDefault(){}})}
 login('one');
 return {get,submit,login,calls,client};
}
test('設定回饋只送一次、使用既有工單、保留文字且以純文字顯示回覆',async()=>{
 const {get,submit,calls}=inbox();
 get('feedback-start').onclick();await tick();
 assert.equal(get('ops-standard').hidden,true);
 assert.equal(calls[0].p.p_body,null);
 get('feedback-form').elements.experience.value='用得順手';
 submit('<b>選單清楚</b>');submit('重複送出');await tick();
 assert.equal(calls.length,2);
 assert.equal(calls[1].name,'center_inbox');
 assert.equal(calls[1].p.p_topic,'試用回饋｜用得順手');
 assert.equal(calls[1].p.p_context,'學生 ／ 手機版');
 const record=get('feedback-history').children[0];
 assert.equal(record.children[2].textContent,'<b>選單清楚</b>');
 assert.match(record.children[3].textContent,/收到/);
 assert.match(get('feedback-status').textContent,/已送出/);
});
test('拒絕敏感內容及無效長度，限流保留草稿，網路失敗提示先檢查紀錄',async()=>{
 const {get,submit,calls,client}=inbox();
 for(const input of ['  一  ','姓名 a@example.test','密碼：xxyy','０９００１２３４５６','x'.repeat(501)])submit(input);
 assert.equal(calls.length,0);
 client.rpc=async()=>({error:{message:'每小時最多五則'}});
 submit('保留草稿');await tick();
 assert.equal(get('feedback-body').value,'保留草稿');
 assert.match(get('feedback-status').textContent,/最多五則/);
 client.rpc=async()=>{throw Error('offline')};
 submit('讀取超時');await tick();
 assert.match(get('feedback-status').textContent,/先更新紀錄/);
});
test('切換帳號會清除舊草稿及回覆，舊請求不可污染新帳號',async()=>{
 const {get,submit,client,login}=inbox();
 let finish;
 client.rpc=()=>new Promise(resolve=>{finish=resolve});
 submit('前一位測試');
 login(null);assert.equal(get('feedback-start').hidden,true);
 login('two');
 finish({data:{messages:[{topic:'試用回饋',body:'前一位測試'}]}});await tick();
 assert.equal(get('feedback-history').children.length,0);
 assert.equal(get('feedback-body').value,'');
 assert.equal(get('feedback-status').textContent,'');
});
test('客服支援新舊試用回饋，分類與既有案件進度互不混淆',()=>{
 const ctx=vm.createContext({data:{tickets:[
  {topic:'試用回饋',stage:'done'},{topic:'試用回饋｜操作卡住',stage:'open'},
  {topic:'試用回饋｜用得順手',stage:'done'},{topic:'其他',stage:'open'}]},
  stages:{},pending:t=>t.stage!=='done',panel:(_,s)=>s,go:()=>'',table:(_,rows)=>rows.map(r=>r[1]).join('|'),
  short:String,time:String,tag:String,person:String,account:String,esc:String,action:String});
 vm.runInContext(admin.slice(admin.indexOf('function tickets(q)'),admin.indexOf('function editTicket(')),ctx);
 assert.match(ctx.tickets('feedback'),/未結案 1.*試用回饋\|/);
 assert.doesNotMatch(ctx.tickets('feedback'),/其他/);
 assert.doesNotMatch(ctx.tickets('blocked'),/用得順手/);
 assert.match(ctx.tickets('pending'),/操作卡住.*其他/);
});
