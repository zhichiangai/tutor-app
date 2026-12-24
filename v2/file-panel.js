const chunk=3000000;
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
async function encode(blob){
 return new Promise((resolve,reject)=>{
  const f=new FileReader();f.onload=()=>resolve(f.result.split(',')[1]);f.onerror=reject;f.readAsDataURL(blob)
 })
}
export async function filePanel(db,mode,child,panel,add,alive){
 const teacher=mode==='teacher',readonly=mode==='parent';
 add(panel,'h3',teacher?'教材與學生作業':readonly?'家庭共讀':'我的作業與教材');
 const feedback=add(panel,'p','正在確認權限…');feedback.setAttribute('role','status');
 const entries=add(panel,'div');
 const rpc=async(name,args={})=>{const r=await db.rpc(name,args);if(r.error||!alive())throw Error();return r.data};
 const call=async body=>{
  const token=(await db.auth.getSession()).data?.session?.access_token;
  if(!token||!alive())throw Error();
  const res=await fetch('/api/lesson-files',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',body:JSON.stringify(body)});
  if(!res.ok||!alive())throw Error();
  return res.json()
 };
 let locked=false;
 async function go(fn){
  if(locked)return;
  locked=true;panel.setAttribute('aria-busy','true');
  try{await fn()}catch{feedback.textContent='操作未完成。請確認連線、檔案大小與剩餘空間後再試。'}
  finally{locked=false;panel.removeAttribute('aria-busy')}
 }
 async function refresh(){
  const files=(await rpc('lesson_file_list',{mode})).filter(f=>!child||child===f.student_id);
  const pending=readonly?[]:await rpc('my_file_status');
  entries.replaceChildren();
  for(const f of pending){
   const el=add(entries,'article');add(el,'strong',f.label);
   add(el,'small',({queued:'等待掃描與加密備份',reserved:'等待上傳完成',rejected:'未通過檢查，請重新選檔'})[f.state])
  }
  for(const f of files){
   const el=add(entries,'article');
   add(el,'small',f.student_name+' · '+(f.kind==='homework'?'作業':'教材')+' · '+Math.ceil(f.bytes/1000)+' KB');
   add(el,'strong',f.label);
   add(el,'button','下載檔案').onclick=()=>go(async()=>{
    feedback.textContent='下載並核對檔案中…';
    const parts=[];
    for(let i=0;i<Math.ceil(f.bytes/chunk);i++){
     const {part}=await call({op:'download',id:f.id,mode,index:i});
     parts.push(Uint8Array.from(atob(part),c=>c.charCodeAt(0)))
    }
    const blob=new Blob(parts,{type:'application/octet-stream'});
    if(blob.size!==f.bytes||await digest(await blob.arrayBuffer())!==f.checksum||!alive())throw Error();
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=f.label;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);feedback.textContent='已核對檔案，請查看瀏覽器下載。'
   })
  }
  feedback.textContent=files.length||pending.length?'可下載 '+files.length+' 份 · 處理中或未完成 '+pending.length+' 份':'目前沒有檔案'
 }
 add(panel,'button','重新整理檔案').onclick=()=>go(refresh);
 await go(async()=>{
  if(!readonly){
   const targets=await rpc('lesson_upload_targets',{mode});
   if(targets.length){
    const form=document.createElement('form');panel.insertBefore(form,feedback);
    const who=add(form,'select');who.setAttribute('aria-label',teacher?'教材接收人':'作業對象');who.required=true;
    if(targets.length>1)who.add(new Option(teacher?'請選擇學生':'請選擇課程對象',''));
    for(const t of targets)who.add(new Option(t.label,t.id));
    const file=add(form,'input');file.type='file';file.accept='application/pdf,image/png,image/jpeg,image/webp';file.required=true;
    file.setAttribute('aria-label','選擇附件');
    add(form,'small','免費版 PDF 10 MB、圖片 5 MB。檔案會經平台 Windows 防毒掃描及加密備份，完成後才能下載。');
    let family;
    if(teacher){const line=add(form,'label');family=add(line,'input');family.type='checkbox';line.append(' 允許已連結家長下載')}
    add(form,'button',teacher?'送出教材':'繳交作業','primary-button').type='submit';
    form.onsubmit=e=>{e.preventDefault();go(async()=>{
     const f=file.files[0];
     if(!f||!f.size||f.size>(f.type==='application/pdf'?50000000:10000000)||!file.accept.split(',').includes(f.type))throw Error();
     feedback.textContent='確認檔案與額度…';
     const hash=await digest(await f.arrayBuffer());
     const {id}=await call({op:'reserve',sid:who.value,label:f.name,mime:f.type,bytes:f.size,family:!!family?.checked});
     for(let i=0;i<Math.ceil(f.size/chunk);i++){
      feedback.textContent='正在上傳 '+(i+1)+' / '+Math.ceil(f.size/chunk);
      await call({op:'part',id,index:i,part:await encode(f.slice(i*chunk,(i+1)*chunk))})
     }
     await call({op:'queue',id,hash});form.reset();await refresh()
    })}
   }else add(panel,'p',teacher?'先新增學生才能上傳教材。':'請先與老師完成連結。')
  }
  await refresh()
 })
}
