const chunk=3000000;
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
async function encode(blob){
 return new Promise((resolve,reject)=>{
  const f=new FileReader();f.onload=()=>resolve(f.result.split(',')[1]);f.onerror=reject;f.readAsDataURL(blob)
 })
}
export async function filePanel(db,mode,scope,panel,add,alive,courseId=null){
 const teacher=mode==='teacher',readonly=mode==='parent';
 add(panel,'h3',teacher?'教材與學生作業':readonly?'家庭共讀':'我的作業與教材');
 const feedback=add(panel,'p','正在確認權限…');feedback.setAttribute('role','status');
 const entries=add(panel,'div');
 const rpc=async(name,args={})=>{const r=await db.rpc(name,args);if(r.error||!alive())throw Error();return r.data};
 const call=async body=>{
  const token=(await db.auth.getSession()).data?.session?.access_token;
  if(!token||!alive())throw Error();
  const res=await fetch('/api/lesson-files',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',body:JSON.stringify(body)});
  if(!res.ok||!alive())throw Error(res.status===401?'登入已過期，請重新登入。':res.status===403?'此帳號沒有附件權限，請確認使用身分。':res.status===413?'單次傳輸過大，請重新選檔。':({reserve:'未能預留空間，請重新確認額度或稍後再試。',part:'檔案傳輸中斷，請稍後重新選檔。',queue:'檔案驗證未完成，請重新整理檔案狀態。',download:'下載未完成，請確認分享是否仍有效。'})[body.op]);
  return res.json()
 };
 let locked=false;
 async function go(fn){
  if(locked)return;
  locked=true;panel.setAttribute('aria-busy','true');
  try{await fn()}catch(e){feedback.textContent=/^[\u4e00-\u9fff]/.test(e.message||'')?e.message:'無法完成操作，請確認連線後重新整理。'}
  finally{locked=false;panel.removeAttribute('aria-busy')}
 }
 async function refresh(){
  const rows=await rpc('lesson_file_list',{mode});
  const files=readonly||courseId?scope(rows):rows;
  // Processing statuses have no student ID. Only show them in the all-course view.
  const pending=readonly||courseId?[]:await rpc('my_file_status');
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
  feedback.textContent=courseId?'這門課可下載 '+files.length+' 份':
   files.length||pending.length?'可下載 '+files.length+' 份 · 處理中或未完成 '+pending.length+' 份':'目前沒有檔案'
 }
 if(courseId)add(panel,'small','目前只顯示這門課。尚在處理的附件請至「作業」的「我的教材與附件」查看。');
 add(panel,'button','重新整理檔案').onclick=()=>go(refresh);
 await go(async()=>{
  if(mode==='student'){
   const allowed=await rpc('lesson_upload_targets',{mode});
   const targets=courseId?allowed.filter(target=>target.id===courseId):allowed;
   if(targets.length){
    const form=document.createElement('form');panel.insertBefore(form,feedback);
    const who=add(form,'select');who.setAttribute('aria-label','作業對象');who.required=true;
    if(targets.length>1)who.add(new Option('請選擇課程對象',''));
    for(const t of targets)who.add(new Option(t.label,t.id));
    const file=add(form,'input');file.type='file';file.accept='application/pdf,image/png,image/jpeg,image/webp';file.required=true;
    file.setAttribute('aria-label','選擇附件');
    const limits=add(form,'small','先選擇對象，即可查看可用空間。');
    const preview=add(form,'small');preview.setAttribute('aria-live','polite');
    add(form,'small','檔案會經平台 Windows 防毒掃描及加密備份，完成後才能下載。');
    let quota=null;
    function check(){
     const f=file.files[0];if(!f){preview.textContent='';return ''}
     const type=f.type||({'pdf':'application/pdf','png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp'})[f.name.split('.').pop().toLowerCase()];
     const size=(f.size/1e6).toFixed(2)+' MB';
     const max=quota?.[type==='application/pdf'?'pdf':'image'];
     const problem=!type||!file.accept.split(',').includes(type)?'僅接受 PDF、PNG、JPEG 或 WebP。':!f.size?'檔案是空的。':f.name.length>120?'檔名超過 120 字，請縮短。':max&&f.size>max*1e6?'已超過單檔 '+max+' MB，請壓縮或分割。':quota&&f.size>quota.available?'已超過剩餘容量。':'';
     preview.textContent=f.name+' · '+size+' '+problem;preview.style.color=problem?'#99361d':'#105953';
     return problem;
    }
    async function update(){
     const id=who.value;quota=null;limits.textContent=id?'確認可用空間中…':'請先選擇對象。';
     if(id)try{
      const q=await rpc('lesson_upload_limits',{sid:id});if(id!==who.value)return;
      if(!q)throw Error();quota=q;
      limits.textContent='PDF '+q.pdf+' MB · 圖片 '+q.image+' MB · 可用 '+(q.available/1e6).toFixed(2)+' MB';
     }catch{limits.textContent='暫時無法查詢容量，送出時會再次檢查。'}
     check()
    }
    file.onchange=check;who.onchange=update;void update();
    if(panel.dataset.trial==='true'){
     const demo=add(form,'button','選用無個資測試圖片');demo.type='button';
     demo.onclick=()=>{
      const data=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
      const dt=new DataTransfer();dt.items.add(new File([data],'QA120-homework.png',{type:'image/png'}));file.files=dt.files;check()
     }
    }
    add(form,'button','繳交作業','primary-button').type='submit';
    form.onsubmit=e=>{e.preventDefault();go(async()=>{
     const f=file.files[0];
     const error=check();if(error)throw Error(error);
     const type=f.type||({'pdf':'application/pdf','png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp'})[f.name.split('.').pop().toLowerCase()];
     feedback.textContent='確認檔案與額度…';
     const hash=await digest(await f.arrayBuffer());
     const {id}=await call({op:'reserve',sid:who.value,label:f.name,mime:type,bytes:f.size,family:false});
     for(let i=0;i<Math.ceil(f.size/chunk);i++){
      feedback.textContent='正在上傳 '+(i+1)+' / '+Math.ceil(f.size/chunk);
      await call({op:'part',id,index:i,part:await encode(f.slice(i*chunk,(i+1)*chunk))})
     }
     await call({op:'queue',id,hash});form.reset();check();void update();
     try{await refresh()}catch{
      feedback.textContent='已繳交，清單暫時無法更新。請重新整理檔案，無需再次繳交。';return
     }
     if(courseId)feedback.textContent='已繳交，等待掃描。請到「作業」的「我的教材與附件」查看進度。';
    })}
   }else add(panel,'p','請先與老師完成連結。')
  }
  await refresh()
 })
}
