import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../v2/app.js',import.meta.url),'utf8');
const compose=source.slice(source.indexOf('const trialSubjects='),source.indexOf('function visitDesk('));
function build(navigator){
 class Option{constructor(text,value){this.text=text;this.value=value}}
 return new Function('navigator','Option',compose+'\nreturn {trialInviteText,trialInviteEditor,trialAreas};')(navigator,Option);
}
const {trialInviteText,trialAreas}=build({});
const draft={subject:'數學',minutes:60,city:'臺北市',area:'大安區',slots:['2030-01-01T18:30']};
const now=Date.parse('2030-01-01T10:29:59Z');
const read=change=>trialInviteText({...draft,...change},now);

test('邀約只包含選取的日期、科目、區域和長度，私人稱呼和聯絡資訊不會帶出',()=>{
 const text=read({name:'家長甲',label:'小安',email:'qa@example.invalid',address:'測試路99號',fee:900});
 assert.match(text,/數學試教/);
 assert.match(text,/臺北市大安區 · 60 分鐘/);
 assert.match(text,/2030\/01\/01（週二）18:30–19:30/);
 assert.match(text,/台灣時間/);
 assert.match(text,/回覆確認後才算約好/);
 assert.doesNotMatch(text,/家長甲|小安|@|測試路|99號|900|已預約|已送出/);
});
test('台灣時區的未來時段，無效日期、重疊、跨日或超過三個時段不可分享',()=>{
 assert.throws(()=>trialInviteText(draft,now+1000),/未來/);
 for(const slot of ['','2029-12-31T17:23','2030-02-29T12:00','2030-01-01T24:00','2030-01-01T12:00Z'])
  assert.throws(()=>read({slots:[slot]}),/未來/);
 assert.throws(()=>read({slots:[]}),/1 到 3/);
 assert.throws(()=>read({slots:Array(4).fill('2030-01-01T20:00')}),/1 到 3/);
 assert.throws(()=>read({slots:['2030-01-02T23:30']}),/同一天/);
 const slots=['2030-01-01T19:30','2030-01-01T18:30'];
 assert.match(read({slots}),/2\. .*18:30–19:30/);
 assert.match(read({slots:[...slots,'2030-01-02T10:00']}),/3\. .*10:00–11:00/);
 assert.throws(()=>read({slots:[...slots,'2030-01-01T18:59']}),/重疊/);
 assert.throws(()=>read({slots,minutes:90}),/重疊/);
});
test('地點按縣市選取，不允許自填個資、門牌或借用別縣市的行政區',()=>{
 assert.equal(Object.keys(trialAreas).length,22);
 assert.equal(Object.values(trialAreas).reduce((n,x)=>n+new Set(x.split(' ')).size,0),368);
 for(const bad of [{area:'大安區1號'},{area:'永和區'},{city:'小安'},{city:'constructor'},
   {area:''},{subject:'王老師'},{subject:'英文\n地址'},{minutes:'60'},{minutes:-30}])
  assert.throws(()=>read(bad),/科目|縣市/);
 assert.match(read({city:'新北市',area:'永和區',minutes:90}),/新北市永和區 · 90 分鐘/);
});

// Only a clipboard stub is provided. Construct and use the real editor without
// a database, page account, network or private-note fixtures.
function editor({reject=false}={}){
 const copies=[];
 let valid=true;
 const {trialInviteEditor}=build({clipboard:{async writeText(text){
  if(reject)throw Error('unavailable');
  copies.push(text);
 }}});
 function node(parent,tag,text=''){
  const el={
   tag,parentNode:parent,textContent:text,firstChild:{textContent:text},value:'',children:[],
   setAttribute(k,v){this[k]=v},
   add(option){this.children.push(option)},
   replaceChildren(...nodes){this.children=nodes;this.value=nodes[0]?.value||''},
   focus(){this.focused=true},select(){this.selected=true},
   get nextElementSibling(){return parent.children[parent.children.indexOf(this)+1]},
   remove(){parent.children.splice(parent.children.indexOf(this),1)}
  };
  parent?.children.push(el);
  return el;
 }
 const root=node(null,'div');
 trialInviteEditor(root,node,()=>valid);
 const [box]=root.children;
 const walk=e=>[e,...(e.children||[]).flatMap(walk)];
 const all=tag=>walk(box).filter(e=>e.tag===tag);
 const find=css=>walk(box).find(e=>e.className===css);
 const [subject,,city,area]=all('select');
 function prepare(){
  subject.value='英文';city.value='臺北市';city.oninput();area.value='中正區';
  all('input')[0].value='2099-12-31T17:00';box.oninput();
 }
 return {copies,box,all,find,prepare,city,area,close:()=>valid=false};
}
test('預覽不自動複製，切換縣市會清掉舊區域，移除中間時段後無殘留',async()=>{
 const {copies,box,all,find,prepare,city,area,close}=editor();
 const copy=find('trial-copy'),plus=find('trial-add'),preview=all('textarea')[0];
 assert.equal(copy.disabled,true);
 assert.equal(preview.readOnly,true);
 prepare();
 assert.equal(copy.disabled,false);
 assert.match(preview.value,/英文試教/);
 plus.onclick();plus.onclick();
 assert.equal(copy.disabled,true);
 assert.equal(plus.hidden,true);
 const inputs=all('input');
 inputs[1].value='2099-12-31T18:00';inputs[2].value='2099-12-31T19:00';box.oninput();
 assert.match(preview.value,/3\. .*19:00–20:00/);
 find('trial-remove').onclick();
 assert.equal(all('input').length,2);
 assert.equal(find('trial-remove')['aria-label'],'移除時段 2');
 assert.equal(plus.hidden,false);
 assert.match(preview.value,/2\. .*19:00–20:00/);
 assert.doesNotMatch(preview.value,/18:00–19:00/);
 assert.deepEqual(copies,[]);
 await copy.onclick();
 assert.deepEqual(copies,[preview.value]);
 assert.match(all('p').find(e=>e.role==='status').textContent,/尚未送出/);
 city.value='桃園市';city.oninput();box.oninput();
 assert.equal(area.value,'');
 assert.equal(copy.disabled,true);
 assert.equal(preview.value,'');
 await copy.onclick();
 prepare();close();await copy.onclick();
 assert.equal(copies.length,1);
});
test('瀏覽器拒絕複製時保留預覽、選取文字並提示手動複製',async()=>{
 const {find,all,prepare,copies}=editor({reject:true});
 prepare();await find('trial-copy').onclick();
 assert.equal(all('textarea')[0].selected,true);
 assert.match(all('p').find(e=>e.role==='status').textContent,/無法自動複製/);
 assert.deepEqual(copies,[]);
});
