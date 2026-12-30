// Component tests against synthetic data. No browser, server or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {openTrials}=await import('data:text/javascript;base64,'+
 readFileSync(new URL('../v2/private-trials.js',import.meta.url)).toString('base64'));
const id='11111111-2222-4333-a444-555555555555';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
class Node {
 constructor(tag){
  Object.assign(this,{tag,dataset:{},children:[],events:{},value:'',textContent:'',scrollTop:0,clientHeight:180,scrollHeight:360});
 }
 get childElementCount(){return this.children.length}
 get firstElementChild(){return this.children[0]}
 showModal(){this.open=true}
 close(){this.open=false;this.events.close?.();this.onclose?.()}
 append(child){child.parent=this;this.children.push(child)}
 insertBefore(child,before){child.parent=this;this.children.splice(this.children.indexOf(before),0,child)}
 add(option){if(!this.children.length)this.value=option.value;this.append(option)}
 remove(){this.parent.children=this.parent.children.filter(n=>n!==this)}
 replaceChildren(){this.children=[]}
 flatten(){return [this,...this.children.flatMap(x=>x.flatten())]}
 addEventListener(k,fn){this.events[k]=fn}
 removeEventListener(k){delete this.events[k]}
 setAttribute(k,v){this[k]=v}
 removeAttribute(k){delete this[k]}
 focus(){document.activeElement=this}
 setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
}
const post=(text,mine=false)=>({mine,kind:'message',text,at:'2027-01-01T02:00:00Z'});
async function open(t,{role='parent',room={},rpc,team=false,recruitment,initial='room:'+id}={}){
 const orig={document:globalThis.document,Option:globalThis.Option,setInterval,clearInterval};
 let tick,delay,valid=true;
 const doc=new Node('document'),body=doc.body=new Node('body');
 globalThis.document=Object.assign(doc,{querySelector:()=>null,createElement:tag=>new Node(tag)});
 globalThis.Option=class extends Node{constructor(name,value){super('option');this.textContent=name;this.value=value}};
 globalThis.setInterval=(fn,ms)=>{tick=fn;delay=ms;return 42};
 globalThis.clearInterval=()=>{tick=null};
 t.after(()=>{body.children[0]?.close();Object.assign(globalThis,orig)});
 const calls=[];
 const active={id,connected:true,topic:'數學',minutes:60,area:'大安區',phase:'ask',
  name:role==='teacher'?'家長':'老師',family:role!=='teacher',role:role==='student'?'student':'parent',team,
  boss:role==='teacher'&&!team,version:1,posts:[post('想約試教')],cursor:'first',contact:{state:'open'},...room};
 const client={rpc:async(name,{action,payload})=>{
  calls.push({name,action,payload});
  const out=await rpc?.(action,payload,active);
  if(out)return out;
  if(action==='teams')return {data:[{id:'workspace',name:'教室'}]};
  if(action==='list')return {data:{rooms:[],manager:!team}};
  if(action==='read')return {data:structuredClone(active)};
  if(action==='poll')return {data:{unchanged:true}};
  return {data:{id}};
 }};
 await openTrials({client,role,team,valid:()=>valid,initial,recruitment});
 const find=pattern=>body.flatten().find(n=>Object.keys(pattern).every(k=>n[k]===pattern[k]));
 const byClass=k=>find({className:'pt-'+k});
 const byText=textContent=>find({textContent});
 const message=()=>find({'aria-label':'傳送文字訊息'});
 const draft=text=>{const input=message();input.value=text;input.oninput();input.focus();return input};
 return {body,calls,active,tick:()=>tick?.(),delay,find,byText,byClass,message,draft,
  click:async label=>{const b=byText(label);assert.ok(b,label);await b.onclick();await settle()},
  send:async()=>{byClass('compose').onsubmit({preventDefault(){}});await settle()},
  hide:async hidden=>{doc.hidden=hidden;doc.events.visibilitychange();await settle()},
  invalidate:()=>{valid=false}};
}
test('第一次詢問尚未提出時段，資料庫預設零元不等於免費試教',async t=>{
 const ui=await open(t,{role:'parent',room:{phase:'ask',amount:0,travel:0}});
 assert.ok(ui.byText('試教時間與費用待確認，以老師提出的時段與金額為準。'));
 assert.ok(!ui.byText('試教 NT$ 0 ＋ 交通 NT$ 0 ＝ NT$ 0　自行結算'));
});
test('僅輪詢眼前對話，未讀新訊息附加不重畫草稿、焦點與閱讀位置',async t=>{
 const ui=await open(t,{rpc:(action,payload,r)=>{
  if(action==='poll'&&payload.cursor==='first')return {data:{...r,posts:[post('週三晚上')],cursor:'next',version:2,delta:true}};
 }});
 assert.ok(ui.delay>=10000&&ui.delay<=15000);
 const input=ui.draft('打字中'),posts=ui.byClass('posts');posts.scrollTop=20;
 await ui.tick();await ui.tick();
 assert.equal(ui.message(),input);
 assert.equal(input.value,'打字中');
 assert.equal(document.activeElement,input);
 assert.equal(posts.scrollTop,20);
 assert.equal(posts.childElementCount,2);
 assert.equal(ui.byClass('latest').hidden,false);
 assert.deepEqual(ui.calls.map(x=>x.action),['list','read','poll','poll']);
 assert.deepEqual(ui.calls.at(-1).payload,{workspace:null,id,phase:'ask',cursor:'next',version:2});
 await ui.click('‹ 收件匣');await ui.tick();
 assert.equal(ui.calls.at(-1).action,'list');
});
test('快速連按只送一次，成功後不覆寫傳送中的下一段草稿',async t=>{
 let ack;
 const ui=await open(t,{rpc:action=>action==='message'?new Promise(done=>ack=done):null});
 ui.draft('第一段');await ui.send();await ui.send();
 ui.draft('第二段');ack({data:{id}});await settle();
 assert.equal(ui.calls.filter(x=>x.action==='message').length,1);
 assert.equal(ui.message().value,'第二段');
 assert.equal(ui.calls.at(-1).action,'poll');
});
test('歷史對話以目前房間游標分批向前載入，不因新訊息或重新整理遺失',async t=>{
 const ui=await open(t,{room:{historyBefore:'older',posts:[{...post('中間'),id:'p2'}]},rpc:(action,payload,r)=>{
  if(action==='history')return {data:{posts:[{...post('較早'),id:'p1'}],historyBefore:null}};
  if(action==='poll'){
   const last={...post('更新'),id:'p3'};r.posts.push(last);
   return {data:{...r,posts:[last],cursor:'p3',historyBefore:null,version:2,delta:true}};
  }
 }});
 ui.draft('補充說明');await ui.click('載入較早訊息');
 assert.deepEqual(ui.calls.at(-1).payload,{workspace:null,id,before:'older'});
 assert.equal(ui.byClass('history').hidden,true);
 await ui.tick();await ui.click('重新整理');
 assert.deepEqual(ui.byClass('posts').children.map(n=>n.textContent),['較早','中間','更新']);
 assert.equal(ui.message().value,'補充說明');
 assert.equal(ui.byClass('history').hidden,true);
});
test('送出遇到新版時重新讀取並保留未送草稿，不自動代送',async t=>{
 const ui=await open(t,{rpc:(action,payload,r)=>{
  if(action==='message'){r.version++;return {error:Error('stale')}}
 }});
 ui.draft('尚未送出');await ui.send();
 assert.equal(ui.message().value,'尚未送出');
 assert.equal(ui.calls.filter(x=>x.action==='message').length,1);
 assert.equal(ui.calls.at(-1).action,'read');
 assert.match(ui.byClass('notice').textContent,/核對/);
});
test('家長單向申請，不必輸入私人資料，等待中可以取消',async t=>{
 const ui=await open(t,{rpc:(action,payload,r)=>{
  if(action==='contact_request')r.contact.state='pending';
  if(action==='contact_cancel')r.contact.state='open';
 }});
 await ui.click('申請聯絡方式');
 assert.deepEqual(ui.calls.find(x=>x.action==='contact_request').payload,{id,version:1,workspace:null});
 assert.equal(ui.byText('申請聯絡方式'),undefined);
 assert.ok(ui.message());
 await ui.click('取消申請');
 assert.ok(ui.byText('申請聯絡方式'));
});
test('學生需先聲明成年，家長接手入口仍可用',async t=>{
 const ui=await open(t,{role:'student'});
 assert.ok(ui.byText('請家長確認'));
 await ui.click('申請聯絡方式');
 assert.equal(ui.calls.at(-1).action,'read');
 ui.find({type:'checkbox'}).checked=true;
 await ui.click('申請聯絡方式');
 assert.equal(ui.calls.find(x=>x.action==='contact_request').payload.adult,'yes');
});
test('老師自行選擇管道，核對後分享，停止顯示與背景切換均清除資料',async t=>{
 const ui=await open(t,{role:'teacher',room:{contact:{state:'pending'}},rpc:(action,payload,r)=>{
  if(action==='contact_share')r.contact={state:'shared',details:{method:payload.method,value:payload.text}};
  if(action==='contact_revoke')r.contact={state:'revoked'};
 }});
 const method=ui.find({tag:'select'});method.value='Email';method.onchange();
 const value=ui.find({type:'email'});value.value='teacher@example.invalid';
 await ui.click('確認分享');assert.equal(ui.calls.at(-1).action,'read');
 ui.find({type:'checkbox'}).checked=true;
 await ui.click('確認分享');
 assert.ok(ui.byText('teacher@example.invalid'));
 assert.equal(ui.calls.find(x=>x.action==='contact_share').payload.consent,'yes');
 await ui.hide(true);const count=ui.calls.length;await ui.tick();
 assert.equal(ui.calls.length,count);assert.equal(ui.byText('teacher@example.invalid'),undefined);
 await ui.hide(false);assert.ok(ui.byText('teacher@example.invalid'));
 await ui.click('停止顯示');assert.equal(ui.byText('teacher@example.invalid'),undefined);
 assert.ok(ui.byText('分享聯絡方式'));
});
test('團隊受派老師沒有分享、試教費或申請操作，失去權限立即移除對話',async t=>{
 const ui=await open(t,{role:'teacher',team:true,room:{amount:999},rpc:action=>action==='poll'?{error:Error('not allowed')}:null});
 assert.ok(ui.message());
 assert.equal(ui.byClass('contact'),undefined);
 assert.equal(ui.body.flatten().some(n=>n.textContent.includes('999')),false);
 await ui.tick();assert.equal(ui.message(),undefined);assert.equal(ui.byText('想約試教'),undefined);
});
test('舊版雙向交換仍可撤回且不混用單向分享',async t=>{
 const ui=await open(t,{room:{contact:null,exchange:{sent:true,incoming:true,details:{method:'LINE',value:'demo'}}}});
 assert.equal(ui.byText('申請聯絡方式'),undefined);
 await ui.click('撤回交換');assert.ok(ui.calls.some(x=>x.action==='revoke'));
});
test('已到期的老師僅能撤回分享，聯絡資料不再顯示',async t=>{
 const ui=await open(t,{role:'teacher',room:{phase:'expired',canRevoke:true,
  contact:{state:'shared',details:{method:'LINE',value:'hidden_demo'}}},rpc:(action,payload,r)=>{
   if(action==='contact_revoke')r.canRevoke=false;
  }});
 assert.equal(ui.byText('hidden_demo'),undefined);
 assert.equal(ui.message(),undefined);
 await ui.click('撤回聯絡方式');
 assert.ok(ui.calls.some(x=>x.action==='contact_revoke'));
 assert.equal(ui.byText('撤回聯絡方式'),undefined);
});
test('只有導入隔離招生模組後才有入口，回傳對話由資料庫重新授權',async t=>{
 const ui=await open(t,{initial:'',recruitment:async()=>({id})});
 await ui.click('找老師 · 封閉測試');
 assert.equal(ui.calls.at(-1).action,'read');
 assert.ok(ui.message());
});
test('已切回收件匣時忽略仍在傳輸中的跨頁更新',async t=>{
 let pending;
 const ui=await open(t,{rpc:action=>action==='poll'?new Promise(done=>pending=done):null});
 const lookup=ui.tick();await ui.click('‹ 收件匣');
 pending({data:{...ui.active,version:2,posts:[post('不應顯示')]}});await lookup;
 assert.ok(ui.byText('我的訊息'));assert.equal(ui.byText('不應顯示'),undefined);
 assert.equal(ui.byText('找老師 · 封閉測試'),undefined);
});
