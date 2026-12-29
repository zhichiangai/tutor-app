import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const source=readFileSync(new URL('../v2/teacher-pages.js',import.meta.url),'utf8');
const {teacherPages,teamBrandPublic,isPortrait,sourceSize,makePortrait,canvasPortrait}=await import(
 'data:text/javascript;base64,'+Buffer.from(source+'\nexport {isPortrait,sourceSize,makePortrait,canvasPortrait};').toString('base64'));

// Synthetic container headers exercise the size and structure checks only.
// The browser's image decoder and canvas are stubbed below.
const data=bytes=>'data:image/webp;base64,'+Buffer.from(bytes).toString('base64');
function webp(size=52,w=256,h=256){
 const a=Buffer.alloc(size);
 a.write('RIFF');a.writeUInt32LE(size-8,4);a.write('WEBPVP8 ',8);
 a.writeUInt32LE(size-20,16);a[20]=0x30;
 a.set([157,1,42],23);a.writeUInt16LE(w,26);a.writeUInt16LE(h,28);
 return a;
}
const file=(bytes=webp(),type='image/webp')=>new Blob([bytes],{type});
const reference=(bytes=webp())=>'portrait:01234567-89ab-4def-8abc-0123456789ab:'+createHash('sha256').update(bytes).digest('hex');
const response=(value,status=200)=>({ok:status===200,status,json:async()=>value});
const event={preventDefault(){}};
test('原圖先核對 JPEG、PNG 與 WebP 格式和像素，拒絕偽裝成照片的文字',()=>{
 const jpeg=Uint8Array.from([255,216,255,225,0,4,1,2,255,194,0,8,8,2,0,4,0,1]);
 const png=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,4,0,0,0,2,0]);
 for(const [bytes,mime] of [[jpeg,'image/jpeg'],[png,'image/png'],[webp(52,1024,512),'image/webp']]){
  assert.deepEqual(sourceSize(bytes.buffer,mime),[1024,512]);
  assert.throws(()=>sourceSize(bytes.buffer,'image/svg+xml'));
 }
 assert.throws(()=>sourceSize(png.buffer,'image/jpeg'));
 assert.throws(()=>sourceSize(Buffer.alloc(0).buffer,'image/png'));
 const extended=webp();
 extended.write('VP8X',12);extended.fill(0,20,30);extended[24]=255;extended[27]=127;
 assert.deepEqual(sourceSize(extended.buffer,'image/webp'),[256,128]);
 extended[20]=2;
 assert.throws(()=>sourceSize(extended.buffer,'image/webp'));
});
test('成品只允許 256 方形單一 VP8 的標準資料網址，包含 24 KiB 邊界',()=>{
 assert.ok(isPortrait(data(webp(24576))));
 for(const bad of [data(webp(24578)),data(webp(52,255)),data(webp(52,256,258)),data(webp())+'\n',
  'data:image/webp;base64,AAAA','data:image/svg+xml;base64,AAAA','https://img.invalid/','']){
  assert.equal(isPortrait(bad),false);
 }
 for(const offset of [0,4,8,12,15,16,20,23,24,26,28]){
  const bytes=webp();bytes[offset]^=1;
  assert.equal(isPortrait(data(bytes)),false,'invalid byte '+offset);
 }
});

test('Chromium 畫布可能產生 VP8X 與 ICC 色彩描述，只抽出有損畫面，仍拒絕動畫或截斷',()=>{
 const raw=webp(),header=Buffer.from('565038580a00000020000000ff0000ff00004943435004000000aabbccdd','hex');
 const tagged=Buffer.concat([raw.subarray(0,12),header,raw.subarray(12)]);
 tagged.writeUInt32LE(tagged.length-8,4);
 assert.equal(isPortrait(data(tagged)),false);
 assert.equal(canvasPortrait(data(tagged)),data(raw));
 assert.equal(canvasPortrait(data(tagged.subarray(0,-1))),'');
 tagged[20]|=2;
 assert.equal(canvasPortrait(data(tagged)),'');
});
function environment(t){
 const saved={};
 for(const key of ['document','createImageBitmap','confirm','Option','fetch'])saved[key]=Object.getOwnPropertyDescriptor(globalThis,key);
 t.after(()=>{for(const [k,d] of Object.entries(saved))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]});
 const calls=[];
 const ctx={fillRect(...args){calls.push(['fill',this.fillStyle,...args])},drawImage(image,...args){calls.push(['crop',...args])}};
 const canvas={getContext:(type,options)=>{calls.push([type,options]);return ctx},toDataURL(type,q){
  calls.push([type,q]);return data(webp(q>.73?24578:52));
 }};
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.classList={add(){},toggle(){}};this.value=''}
  append(item){this.children.push(item)}
  replaceChildren(){this.children=[]}
  rows(){return [this,...this.children.flatMap(n=>n.rows())]}
  contains(node){return this.rows().includes(node)}
  get isConnected(){return root.contains(this)}
  get elements(){return {namedItem:key=>this.rows().find(n=>n.name===key&&n.checked)}}
  setAttribute(k,v){this[k]=v}
  add(){}
  focus(){}
  setCustomValidity(){}
  showModal(){this.open=true}
  close(){this.open=false;this.onclose?.()}
  reportValidity(){return true}
 }
 const root=new Element('dialog');
 globalThis.document={querySelector:()=>root,createElement:tag=>tag==='canvas'?canvas:new Element(tag)};
 globalThis.Option=class {};
 globalThis.confirm=()=>true;
 const bitmap={width:640,height:800,close:()=>calls.push(['released'])};
 globalThis.createImageBitmap=async()=>bitmap;
 globalThis.fetch=async()=>{throw Error('unexpected fetch')};
 return {root,bitmap,canvas,calls};
}
test('裁切中央、實色底、逐級壓縮、釋放解碼內容，不採用瀏覽器轉出的 PNG',async t=>{
 const {calls,canvas,bitmap}=environment(t);
 assert.equal(await makePortrait(file(),()=>true),data(webp()));
 assert.deepEqual([canvas.width,canvas.height],[256,256]);
 assert.deepEqual(calls,[['2d',{alpha:false}],['fill','#fff',0,0,256,256],
  ['crop',0,80,640,640,0,0,256,256],['image/webp',.86],['image/webp',.72],['released']]);
 bitmap.width=1000;canvas.toDataURL=()=> 'data:image/png;base64,AAAA';
 await assert.rejects(makePortrait(file(),()=>true),/無法產生/);
 assert.deepEqual(calls.at(-2),['crop',100,0,800,800,0,0,256,256]);
 assert.deepEqual(calls.at(-1),['released']);
});
test('過大或偽裝來源在解碼前擋下，實際解碼像素仍需再次驗證',async t=>{
 const {bitmap,calls}=environment(t);
 let decodes=0;
 globalThis.createImageBitmap=async()=>{decodes++;return bitmap};
 for(const bad of [file('<svg/>','image/svg+xml'),file('<svg/>','image/jpeg'),file(webp(52,8300,200)),
  file(webp(52,6000,5000)),{size:8388609,type:'image/png'}])await assert.rejects(makePortrait(bad,()=>true));
 assert.equal(decodes,0);
 bitmap.width=9000;
 await assert.rejects(makePortrait(file(),()=>true),/最長邊/);
 assert.equal(decodes,1);assert.deepEqual(calls,[['released']]);
});

const legacy='https://i.imgur.com/example.jpg';
async function editor(t,photo=legacy,read,manual=false){
 const {root,bitmap}=environment(t);
 const profile={slug:'test-teacher',published:false,title:'測試老師',subjects:'數學',bio:'練習',updated_at:'v1',appearance:{photo}};
 const writes=[],requests=[];
 const api={auth:{getSession:async()=>({data:{session:{access_token:'mock',user:{email:'teacher@example.invalid'}}}})},rpc:async(name,payload)=>{
  if(name==='my_teacher_page')return {data:profile};
  assert.equal(name,'save_teacher_page');
  writes.push(payload.draft);
  return {data:{...profile,updated_at:'v2',appearance:{photo:payload.draft.photo}}};
 }};
 const account={valid:()=>true,email:'teacher@example.invalid'};
 globalThis.fetch=async (url,options)=>{
  const payload=JSON.parse(options.body);
  requests.push({url,options,payload});
  if(payload.op==='mine')return read?read():response({image:data(webp())});
  if(payload.op!=='save')throw Error('unexpected action');
  const {draft}=payload;
  return response({page:{...profile,updated_at:'v'+(Number(draft.updated_at.slice(1))+1),appearance:{photo:draft.photo?reference():''}}});
 };
 const ready=teacherPages(api,true,null,account);
 if(manual)await Promise.resolve();else await ready;
 const find=label=>root.rows().find(n=>n.textContent===label);
 const picker=root.rows().find(n=>n.type==='file');
 const form=root.rows().find(n=>n.tag==='form');
 const choose=image=>{picker.files=[image];return picker.onchange()};
 return {root,find,bitmap,api,profile,account,writes,requests,choose,ready,submit:()=>form.onsubmit(event)};
}
test('選檔只在本機預覽，儲存後只傳引用，移除私有照片走同源 API，沿用回傳版本',async t=>{
 const {root,find,choose,submit,writes,requests}=await editor(t);
 assert.ok(root.rows().some(n=>n.src===legacy));
 assert.ok(!root.rows().some(n=>n.type==='url'));
 assert.ok(find('更換照片'));
 await choose(file());
 assert.equal(writes.length,0);assert.equal(requests.length,0);
 assert.ok(root.rows().some(n=>n.src===data(webp())));
 await submit();
 assert.ok(find('已儲存為私人草稿。'));
 assert.equal(writes.length,0);
 assert.equal(requests.length,1);
 const {url,options,payload}=requests[0];
 assert.equal(url,'/api/teacher-portrait');assert.equal(options.method,'POST');
 assert.equal(options.mode,'same-origin');assert.equal(options.credentials,'omit');
 assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
 assert.deepEqual(options.headers,{'Content-Type':'application/json',Authorization:'Bearer mock'});
 assert.equal(payload.op,'save');assert.equal(payload.draft.photo,data(webp()));assert.equal(payload.draft.updated_at,'v1');
 await submit();
 assert.equal(requests.length,1);
 assert.equal(writes[0].photo,reference());assert.equal(writes[0].updated_at,'v2');
 assert.ok(root.rows().some(n=>n.src===data(webp())));
 find('移除照片').onclick();
 assert.equal(root.rows().filter(n=>n.tag==='img').length,0);
 assert.equal(writes.length,1);
 await submit();
 assert.equal(writes.length,1);assert.equal(requests.length,2);
 assert.equal(requests[1].payload.draft.photo,'');assert.equal(requests[1].payload.draft.updated_at,'v2');
 await submit();
 assert.equal(writes[1].photo,'');assert.equal(writes[1].updated_at,'v3');
});
test('舊照片保留及移除都沿用原有 RPC，不要求照片服務',async t=>{
 const {find,submit,writes,requests}=await editor(t);
 await submit();find('移除照片').onclick();await submit();
 assert.deepEqual(writes.map(d=>d.photo),[legacy,'']);
 assert.equal(requests.length,0);
});
test('本人帶登入狀態讀取私有照片，讀取失敗時仍保留引用並可重試',async t=>{
 let attempts=0;
 const {root,find,submit,writes,requests}=await editor(t,reference(),()=>{
  if(++attempts===1)throw Error('network');
  return response({image:data(webp())});
 });
 assert.deepEqual(requests[0].payload,{op:'mine',photo:reference()});
 assert.equal(requests[0].options.headers.Authorization,'Bearer mock');
 assert.ok(root.rows().some(n=>n.textContent?.includes('仍會保留')));
 assert.ok(!root.rows().some(n=>n.textContent?.includes('portrait:')||n.src));
 const retry=find('重新載入照片');
 assert.equal(retry.hidden,false);
 await submit();
 assert.equal(writes[0].photo,reference());assert.equal(requests.length,1);
 await retry.onclick();
 assert.ok(root.rows().some(n=>n.src===data(webp())));
 assert.ok(retry.hidden);
});
test('私有照片完整性不符時不渲染，仍可明確移除',async t=>{
 const {root,find,submit,writes,requests}=await editor(t,reference(),()=>response({image:data(webp(54))}));
 assert.ok(!root.rows().some(n=>n.src));
 find('移除照片').onclick();
 await submit();
 assert.equal(requests[1].payload.op,'save');assert.equal(requests[1].payload.draft.photo,'');
 assert.equal(writes.length,0);
});
test('換檔、關閉及切換身分後，舊解碼結果不能回填或送出',async t=>{
 const {root,find,bitmap,choose,submit,writes,account}=await editor(t);
 async function begin(){
  let signal;
  const decoding=new Promise(resolve=>{signal=resolve});
  globalThis.createImageBitmap=()=>new Promise(resolve=>signal(resolve));
  const pending=choose(file());
  const finish=await decoding;
  return async()=>{finish(bitmap);await pending};
 }
 const finish=await begin();
 await submit();assert.equal(writes.length,0);
 await choose(file('bad','image/jpeg'));
 await finish();
 assert.ok(root.rows().some(n=>n.src===legacy));
 assert.ok(root.rows().some(n=>n.textContent?.includes('照片未變更')));
 const late=await begin();
 account.valid=()=>false;
 await late();
 assert.equal(root.open,false);assert.equal(find('選擇照片'),undefined);
 assert.equal(writes.length,0);
});
test('Esc、取消及關閉不會提交半成品，使用者可選擇留在編輯頁',async t=>{
 const {root,find,choose,writes}=await editor(t,'');
 await choose(file());
 globalThis.confirm=()=>false;
 root.oncancel(event);assert.ok(root.open);
 find('取消').onclick();assert.ok(root.open);
 globalThis.confirm=()=>true;
 find('關閉').onclick();
 assert.equal(root.open,false);assert.equal(writes.length,0);assert.equal(root.children.length,0);
});
test('儲存失敗或後端沒有回傳新圖，不會顯示儲存成功',async t=>{
 const {profile,find,choose,submit}=await editor(t);
 await choose(file());
 for(const page of [profile,null,{...profile,appearance:{photo:reference(webp(54))}}]){
  globalThis.fetch=async()=>response({page});
  await submit();
  assert.ok(!find('已儲存為私人草稿。'));
  assert.ok(find('未能儲存，請重新開啟核對最新內容與權限。'));
 }
});
test('照片請求過量、空間已滿與其他錯誤分別提示，保留本機預覽',async t=>{
 const {root,choose,submit,writes}=await editor(t,'');
 await choose(file());
 for(const [code,hint] of [[429,'操作太多次'],[507,'空間已滿'],[401,'登入狀態'],[409,'資料已更新'],[500,'未能儲存']]){
  globalThis.fetch=async()=>response({message:reference()},code);
  await submit();
  assert.ok(root.rows().some(n=>n.textContent?.includes(hint)));
  assert.ok(root.rows().some(n=>n.src===data(webp())));
  assert.ok(!root.rows().some(n=>n.textContent?.includes('portrait:')));
 }
 assert.equal(writes.length,0);
});
test('讀取等候 15 秒、儲存等候 60 秒，連線逾時不自動重送並提示核對結果',async t=>{
 const durations=[];
 const schedule=globalThis.setTimeout;
 try{
  globalThis.setTimeout=(callback,delay)=>{durations.push(delay);return schedule(callback,0)};
  const {root,find,choose,submit,writes}=await editor(t,reference());
  await choose(file());
  let attempts=0;
  globalThis.fetch=async(url,{signal})=>{
   attempts++;
   return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))));
  };
  await submit();
  assert.equal(attempts,1);assert.equal(writes.length,0);
  assert.deepEqual(durations,[15000,60000]);
  assert.ok(root.rows().some(n=>n.textContent?.includes('確認儲存結果後再試')));
  assert.ok(!find('已儲存為私人草稿。'));
 }finally{globalThis.setTimeout=schedule}
});
test('儲存前登入失效、切換帳號與關閉都不會送出舊畫面照片',async t=>{
 const {root,api,choose,submit,writes,requests}=await editor(t,'');
 await choose(file());
 for(const session of [null,{access_token:'mock',user:{email:'different@example.invalid'}}]){
  api.auth.getSession=async()=>({data:{session}});
  await submit();
 }
 api.auth.getSession=async()=>{
  root.close();
  return {data:{session:{access_token:'mock',user:{email:'teacher@example.invalid'}}}};
 };
 await submit();
 assert.equal(writes.length,0);assert.equal(requests.length,0);
});
test('原有照片載入途中已更換檔案，較晚收到的原圖不會覆蓋新預覽',async t=>{
 let start,finish;
 const started=new Promise(resolve=>{start=resolve});
 const {root,ready,choose,submit,requests}=await editor(t,reference(webp(54)),()=>new Promise(resolve=>{
  finish=resolve;start();
 }),true);
 await started;
 await submit();assert.equal(requests.length,1);
 await choose(file());
 finish(response({image:data(webp(54))}));await ready;
 assert.ok(root.rows().some(n=>n.src===data(webp())));
 assert.ok(!root.rows().some(n=>n.src===data(webp(54))));
 await submit();
 assert.equal(requests[1].payload.draft.photo,data(webp()));
});
test('訪客依公開代稱讀取照片，不帶登入憑證，已下架、格式或雜湊錯誤保留首字，團隊不讀私有照片',async t=>{
 const {root}=environment(t);
 const card={title:'測試老師',photo:reference()};
 const client={rpc:async()=>({data:{...card,members:[card]}})};
 const requests=[];
 globalThis.fetch=async (url,options)=>{
  requests.push({url,options});
  return response({image:data(webp())});
 };
 const images=()=>root.rows().filter(n=>n.tag==='img');
 await teacherPages(client,false,'test-teacher');
 assert.equal(images().length,1);assert.equal(images()[0].src,data(webp()));
 assert.equal(requests[0].url,'/api/teacher-portrait');
 const {options}=requests[0];
 assert.deepEqual(JSON.parse(options.body),{op:'public',photo:reference(),handle:'test-teacher'});
 assert.equal(options.credentials,'omit');assert.equal(options.headers.Authorization,undefined);
 root.close();await teamBrandPublic(client,'test-studio');
 assert.equal(images().length,0);assert.equal(requests.length,1);
 for(const photo of [reference().toUpperCase(),reference().replace('4def','2def'),data(webp()),'data:image/svg+xml;base64,AAAA']){
  root.close();card.photo=photo;
  await teacherPages(client,false,'test-teacher');assert.equal(images().length,0);
  assert.equal(requests.length,1);
 }
 card.photo=reference();
 for(const result of [response({},404),response({image:data(webp(54))}),response({image:'https://i.imgur.com/a.jpeg'})]){
  globalThis.fetch=async()=>result;
  root.close();await teacherPages(client,false,'test-teacher');
  assert.equal(images().length,0);assert.ok(root.rows().some(n=>n.textContent==='測'));
 }
});
