import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../v2/teacher-pages.js',import.meta.url),'utf8');
const {teamBrand,consentState}=await import('data:text/javascript;base64,'+
 Buffer.from(source+'\nexport {consentState};').toString('base64'));
const draft={available:true,studio_version:'v1',public_slug:null,roster:[]};
const studio={...draft,public_slug:'tea'};
const card={title:'測試老師',subjects:'理化',headline:'',bio:'先做實驗',photo:''};
const approved={state:'approved',version:'v2',card};

test('未送審不捏造撤回紀錄，申請中、退回與暫停展示有各自的下一步',()=>{
 assert.equal(consentState(draft,null).label,'未授權');
 assert.equal(consentState(draft,null,{withdrawn:true}).label,'已撤回');
 assert.equal(consentState({...draft,studio_version:null},null).label,'尚未開放送審');
 assert.equal(consentState({...studio,available:false},approved).label,'暫停展示');
 assert.match(consentState(draft,{state:'pending'}).hint,/等待管理者/);
 assert.match(consentState(draft,{state:'pending'},{manager:true}).hint,/核對/);
 assert.match(consentState(studio,{state:'returned'}).hint,/修改後重新送審/);
 assert.equal(consentState(studio,{state:'unknown'}).label,'狀態待確認');
});
test('已核准仍需分辨私人教室、讀取失敗、訪客不可見與確實展示',()=>{
 assert.equal(consentState(draft,approved).label,'已核准・未公開');
 assert.equal(consentState(studio,approved).label,'已核准・展示待確認');
 for(const key of Object.keys(card)){
  const other={...card,[key]:'另一份簡介'};
  assert.equal(consentState(studio,approved,{publicCards:[other]}).label,'已核准・尚未展示');
 }
 const publicCards=[{...card}];
 assert.equal(consentState(studio,approved,{publicCards}).label,'已公開');
 assert.equal(consentState(studio,{...approved,state:'pending'},{publicCards}).label,'待審閱');
});

class Element {
 constructor(){this.children=[];this.classList={add(){},toggle(){}};this.dataset={}}
 append(n){this.children.push(n)}
 replaceChildren(){this.children=[]}
 setAttribute(k,v){this[k]=v}
 setCustomValidity(){}
 add(){}
 get elements(){return {namedItem:key=>this.rows().find(x=>x.name===key&&x.checked)}}
 showModal(){this.open=true}
 focus(){}
 rows(){return [this,...this.children.flatMap(e=>e.rows())]}
 contains(n){return this.rows().includes(n)}
 find(text){return this.rows().find(e=>e.textContent===text)}
}
test('老師檢視時無寫入，取消撤回或更新不改授權，成功撤回才顯示確認',async t=>{
 const root=new Element(),calls=[];
 const {document,confirm}=globalThis;
 t.after(()=>Object.assign(globalThis,{document,confirm}));
 globalThis.document={querySelector:()=>root,createElement:()=>new Element()};
 let mine=approved;
 const client={rpc:async(name,args)=>{
  assert.equal(name,'studio_brand');
  calls.push(args.op);
  if(args.op==='withdraw'){
   assert.deepEqual(args.draft,{version:approved.version});
   mine=null;
  }
  return {data:{...draft,mine}};
 }};
 await teamBrand(client,'demo',false);
 assert.ok(root.find('已核准・未公開'));
 assert.ok(!root.find('通過審閱'));
 await root.find('更新狀態').onclick();
 globalThis.confirm=()=>false;
 await root.find('撤回團隊簡介').onclick();
 assert.deepEqual(calls,['read','read']);
 globalThis.confirm=()=>true;
 await root.find('撤回團隊簡介').onclick();
 assert.deepEqual(calls,['read','read','withdraw']);
 assert.ok(root.find('已撤回'));
 assert.ok(!root.find('撤回團隊簡介'));
 await root.find('更新狀態').onclick();
 assert.ok(root.find('未授權'));
});
test('管理者先看到待審者，取消審閱不送出操作，審閱僅能通過該次版本',async t=>{
 const root=new Element(),calls=[];
 const {document,confirm,Option}=globalThis;
 t.after(()=>Object.assign(globalThis,{document,confirm,Option}));
 globalThis.Option=class {};
 globalThis.document={querySelector:()=>root,createElement:()=>new Element()};
 const pending={member:'teacher-2',version:'p1',card:{...card,title:'第二位老師'},state:'pending'};
 const client={rpc:async(name,args)=>{
  assert.equal(name,'studio_brand');
  calls.push(args.op);
  if(args.op==='approve'){
   assert.deepEqual(args.draft,{member:pending.member,version:pending.version});
   pending.state='approved';
  }
  return {data:{...draft,manager:true,page:{title:'教室'},roster:[approved,pending]}};
 }};
 await teamBrand(client,'demo',true);
 assert.ok(root.find('教室名片・私人草稿'));
 await root.find('審閱成員 · 1').onclick();
 assert.ok(root.rows().indexOf(root.find('待審閱'))<root.rows().indexOf(root.find('已核准・未公開')));
 globalThis.confirm=()=>false;
 await root.find('通過審閱').onclick();
 assert.deepEqual(calls,['read','read']);
 globalThis.confirm=()=>true;
 await root.find('通過審閱').onclick();
 assert.deepEqual(calls,['read','read','approve']);
 assert.equal(root.rows().filter(e=>e.textContent==='已核准・未公開').length,2);
 assert.ok(!root.find('已公開'));
});
