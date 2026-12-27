import {filePanel} from './file-panel.js';
const sources=new Map([['drive.google.com','Google Drive'],['docs.google.com','Google 文件'],['www.youtube.com','YouTube'],['youtu.be','YouTube']]);
export function safeMaterial(raw){
 try{
  const u=new URL(raw);
  if(!sources.has(u.host)||u.protocol!=='https:'||u.username||u.password||u.pathname==='/'||/[\s\\]/.test(raw)||raw.length>2048)return null;
  // Remove the sender's account index so links work for other Google accounts.
  if(u.host==='drive.google.com'||u.host==='docs.google.com'){
   u.pathname=u.pathname.replace(/^\/(drive|file|document|presentation|spreadsheets)\/u\/\d+\//,'/$1/');
   u.searchParams.delete('authuser');
  }
  if(u.host==='drive.google.com'&&!/^\/(?:file\/d|drive\/folders)\/[\w-]+(?:\/(?:view|preview)?)?$/.test(u.pathname))return null;
  if(u.host==='docs.google.com'&&!/^\/(?:document|spreadsheets|presentation)\/d\/[\w-]+(?:\/(?:edit|view|preview|present)?)?$/.test(u.pathname))return null;
  if(u.host==='youtu.be'||u.host==='www.youtube.com'){
   const video=u.host==='youtu.be'?u.pathname.slice(1):u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/shorts\/([\w-]+)$/)?.[1];
   if(!/^[\w-]{11}$/.test(video||''))return null;
   return {url:'https://www.youtube.com/watch?v='+video,source:'YouTube'};
  }
  return {url:u.href,source:sources.get(u.host)};
 }catch{return null}
}
export function courseItems(rows,mode,scope,studentId){
 if(mode==='parent')return scope(rows);
 if(mode==='student'&&studentId)return rows.filter(row=>row.student_id===studentId);
 return rows;
}
export async function materials(db,mode,students,valid,scope,studentId=null){
 const d=document.querySelector('#connect-now');
 if(d.open||!valid())return;
 d.replaceChildren();
 const add=(p,tag,text='',cls='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;p.append(e);return e};
 const box=add(d,'div','','material-hub'),owner=mode==='teacher';
 const alive=()=>valid()&&d.open&&d.contains(box);
 const title=owner?'教材與檔案':mode==='student'?'我的教材':'孩子的教材';
 d.setAttribute('aria-label',title);
 add(box,'button','關閉','connect-close').onclick=()=>d.close();
 add(box,'small','課程資源  /  外部連結');
 add(box,'h2',title);
 const note=add(box,'p',owner?'教材留在你的 Google Drive，平台只記錄連結與分享資訊，不占附件容量。':'請用老師授權的 Google 帳號開啟教材。若無法存取，請老師確認分享權限。');
 const status=add(box,'p','讀取中…');status.setAttribute('role','status');
 const list=add(box,'div');
 let busy=false;
 async function load(msg=''){
  const {data,error}=await db.rpc('teaching_materials',{mode});
  if(!alive())return;
  if(error)throw error;
  list.replaceChildren();
  const items=courseItems(data,mode,scope,studentId);
  status.textContent=msg+(items.length?'共 '+items.length+' 份教材':'目前沒有分享的教材');
  for(const m of items){
   const info=safeMaterial(m.url);
   const card=add(list,'article');
   add(card,'small',m.student_name+' · '+(info?.source||'無法開啟')+(owner?(m.family?' · 學生與家長':' · 僅學生'):''));
   add(card,'strong',m.title);
   if(info){const a=add(card,'a','開啟教材 ↗');a.href=info.url;a.target='_blank';a.rel='noopener noreferrer'}
   if(owner)add(card,'button','停止分享').onclick=()=>{
    if(confirm('從平台移除此連結？原檔與 Google 分享權限仍會保留。'))run('revoke_teaching_link',{mid:m.id},'已移除平台連結。')
   };
  }
 }
 async function run(fn,args,msg){
  if(!alive()||busy)return;
  busy=true;box.setAttribute('aria-busy','true');
  let saved=false;
  try{
   const {error}=await db.rpc(fn,args);if(error)throw error;
   saved=true;if(!alive())return;
   box.querySelector('form')?.reset();await load(msg);
  }catch{if(alive())status.textContent=saved?'已儲存，請重新開啟確認。':'無法儲存，請確認權限與連結。'}
  finally{busy=false;box.removeAttribute('aria-busy')}
 }
 if(owner&&students.length){
  const form=document.createElement('form');box.insertBefore(form,status);
  const guide=add(form,'div','','drive-guide');
  const drive=add(guide,'a','開啟我的 Google Drive ↗');
  drive.href='https://drive.google.com/drive/my-drive';drive.target='_blank';drive.rel='noopener noreferrer';
  add(guide,'p','選擇檔案 → 共用 → 輸入學生的 Google 信箱，設為「檢視者」。一般存取權保留「受限制」，再複製連結。');
  add(form,'strong','分享教材連結');
  const field=(name,type='input')=>{const e=add(form,type);e.setAttribute('aria-label',name);e.required=true;e.placeholder=name;return e};
  const who=field('分享給學生','select');who.add(new Option('選擇學生',''));
  for(const s of students)who.add(new Option(s.name,s.id));
  if(studentId&&students.some(s=>s.id===studentId))who.value=studentId;
  const label=field('教材名稱');label.maxLength=90;
  const link=field('貼上 Google Drive、Google 文件或 YouTube 網址');link.type='url';link.maxLength=2048;
  link.placeholder='貼上 Drive、Google 文件或 YouTube 連結';
  const hint=add(form,'small');hint.setAttribute('aria-live','polite');
  const line=add(form,'label'),family=add(line,'input');family.type='checkbox';line.append(' 同時分享給已連結的家長');
  function explain(){
   const info=safeMaterial(link.value);
   hint.textContent=!link.value?'':!info?'請貼上檔案或資料夾的共用連結，不能使用雲端硬碟首頁。':info.source+(/\/drive\/folders\//.test(info.url)?' · 分享資料夾前，請確認內容都適合對方查看。':'');
   if(family.checked&&info?.source!=='YouTube')hint.textContent+=' 請在 Google Drive 另外授權家長信箱。';
  }
  link.oninput=family.onchange=explain;
  form.onreset=()=>{hint.textContent=''};
  add(form,'button','分享教材','primary-button').type='submit';
  form.onsubmit=e=>{
   e.preventDefault();const info=safeMaterial(link.value);
   if(!label.value.trim()||!info){status.textContent='請填寫名稱和有效的 Google 教材或 YouTube 連結。';return}
   run('share_teaching_link',{sid:who.value,label:label.value.trim(),address:info.url,include_family:family.checked},info.source==='YouTube'?'已分享。':'已分享連結。Google Drive 權限仍由你管理。');
  };
 }else if(owner)note.textContent='請先建立學生，再分享教材。';
 const toggle=add(box,'button',owner?'查看學生作業與既有附件':mode==='student'?'交作業與下載檔案':'查看共讀檔案','file-toggle');
 const panel=add(box,'section','','file-panel');panel.hidden=true;
 toggle.setAttribute('aria-expanded','false');
 toggle.onclick=async()=>{
  panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));
  if(!panel.hidden&&!panel.childElementCount)await filePanel(db,mode,rows=>courseItems(rows,mode,scope,studentId),panel,add,alive,mode==='student'?studentId:null);
 };
 if(owner){box.insertBefore(toggle,note.nextSibling);toggle.after(panel)}
 d.showModal();
 if(location.hostname==='tutor.rapid4grad.com'){
  toggle.hidden=true;
  void (async()=>{
   const jwt=(await db.auth.getSession()).data?.session?.access_token;
   if(!jwt||!alive())return;
   const r=await fetch('/api/lesson-files',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+jwt,'Content-Type':'application/json'},body:JSON.stringify({op:'access'})});
   if(r.ok&&alive()){
    const info=await r.json();
    if(info.allowed===true){panel.dataset.trial=String(info.trial===true);toggle.hidden=false}
   }
  })().catch(()=>{});
 }
 try{await load()}catch{if(alive())status.textContent='目前無法讀取教材，請稍後重試。'}
}
