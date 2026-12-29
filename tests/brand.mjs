import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const moduleSource=readFileSync(new URL('../v2/teacher-pages.js',import.meta.url),'utf8');
const {teacherPages,teamBrandPublic}=await import('data:text/javascript;base64,'+Buffer.from(moduleSource).toString('base64'));
class Element {
 constructor(name){this.name=name;this.children=[];this.dataset={};this.classList={add(){},toggle(){}}}
 append(child){this.children.push(child)}
 replaceChildren(){this.children=[]}
 setAttribute(key,value){this[key]=value}
 focus(){this.focused=true}
 showModal(){this.open=true}
 contains(el){return this.flatten().includes(el)}
 flatten(){return [this,...this.children.flatMap(x=>x.flatten())]}
}
function dialog(t){
 const root=new Element('dialog');
 const previous=globalThis.document;
 globalThis.document={querySelector(){return root},createElement:name=>new Element(name)};
 t.after(()=>{globalThis.document=previous});
 return root;
}
test('匿名名片只接受明確網址代稱，沒有目錄與新申請',async t=>{
 const ui=dialog(t);
 const client={rpc:()=>assert.fail('unexpected query')};
 for(const handle of [null,'','%','*','a b','UPPER','foo?bar','-test','s'.repeat(41)]){
  ui.open=false;
  await teacherPages(client,false,handle);
  assert.equal(ui.flatten().filter(e=>e.name==='input').length,0);
  assert.ok(ui.flatten().some(e=>e.textContent==='請使用老師或教室分享的完整連結。'));
 }
});
test('個人與教室使用獨立連結，團隊僅展示統一窗口及已核准的介紹欄位',async t=>{
 const ui=dialog(t);
 const calls=[];
 const client={rpc:async(name,args)=>{
  calls.push([name,args]);
  return {data:{title:'教室',bio:'<b>範例</b>',contact:'統一窗口',photo:'https://i.imgur.com@evil.invalid/test.jpg',
   members:[{title:'團隊講師',contact:'私人聯絡方式',fees:'個人鐘點費',photo:'https://i.imgur.com/sample.jpg'}]}};
 }};
 await teamBrandPublic(client,'qa-brand');
 const rows=ui.flatten();
 assert.equal(rows.filter(e=>e.name==='details').length,1);
 assert.equal(rows.filter(e=>e.name==='img').length,1);
 assert.equal(rows.find(e=>e.name==='img').referrerPolicy,'no-referrer');
 assert.ok(rows.some(e=>e.textContent==='<b>範例</b>'));
 assert.ok(rows.some(e=>e.textContent==='統一窗口'));
 assert.equal(rows.some(e=>/私人聯絡方式|個人鐘點費/.test(e.textContent)),false);
 ui.open=false;
 await teacherPages(client,false,'qa-brand');
 assert.equal(ui.flatten().filter(e=>e.name==='details').length,0);
 assert.deepEqual(calls,[['open_brand',{handle:'qa-brand',studio_page:true}],['trial_contact_enabled',{brand:'s:qa-brand'}],
  ['open_brand',{handle:'qa-brand',studio_page:false}],['trial_contact_enabled',{brand:'t:qa-brand'}]]);
 assert.equal(ui.flatten().some(e=>e.textContent==='詢問與試教'),false);
});
test('只有主動開啟私人聯絡的名片顯示詢問按鈕',async t=>{
 const ui=dialog(t);
 await teacherPages({rpc:async name=>({data:name==='open_brand'?{title:'老師'}:true})},false,'qa-brand');
 assert.ok(ui.flatten().some(e=>e.textContent==='詢問與試教'));
});
test('草稿或已下架頁面不顯示已關閉名片資料',async t=>{
 const ui=dialog(t);
 await teacherPages({rpc:async()=>({data:{title:'先前的名片'}})},false,'first');
 ui.open=false;
 await teamBrandPublic({rpc:async()=>({data:null})},'next');
 assert.ok(ui.flatten().some(e=>e.textContent==='這個頁面尚未公開或已下架。'));
 assert.equal(ui.flatten().some(e=>e.textContent==='先前的名片'),false);
});
