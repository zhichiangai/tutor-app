export async function classroom(db,teaching,code=null){
 const d=document.getElementById('connect-now');
 if(d.open)return;
 d.replaceChildren();
 const el=(tag,text,parent=d)=>{
  const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
 };
 const button=(text,fn,parent)=>{
  const b=el('button',text,parent);b.type='button';b.onclick=fn;return b;
 };
 const title=code?'課堂簽到':'線上教室與簽到';
 d.setAttribute('aria-label',title);
 const exit=()=>{if(code)sessionStorage.removeItem('room-check');d.close()};
 button('關閉',exit).className='connect-close';
 el('h2',title);
 const status=el('p','正在核對課程…');status.setAttribute('role','status');
 const valid=()=>d.open&&d.contains(status);
 d.showModal();
 if(code)d.addEventListener('close',()=>sessionStorage.removeItem('room-check'),{once:true});
 async function rpc(name,args){
  const {data,error}=await db.rpc(name,args);
  if(error||!valid())throw Error();
  return data;
 }
 try{
  if(code){
   const item=await rpc('attend_class',{code,confirm_attendance:false});
   status.textContent=item.day+' '+item.starts+' · '+item.subject;
   const confirm=button('確認本人簽到',async()=>{
    confirm.disabled=true;
    try{
     await rpc('attend_class',{code,confirm_attendance:true});
     status.textContent='簽到完成，老師可以查看出席狀態。';
     sessionStorage.removeItem('room-check');
    }catch{status.textContent='無法確認簽到，請先向老師核對紀錄。'}
   });
   return;
  }
  const rows=(await Promise.all(['classroom_times','series_times'].map(name=>rpc(name,{teaching})))).flat()
   .sort((a,b)=>(a.day+a.starts).localeCompare(b.day+b.starts));
  status.textContent=rows.length?'台灣時間 · 單堂與固定課程。課前 15 分鐘起可簽到。':'未來 180 天沒有可查看的預排課程。';
  const list=el('div','');list.className='slot-list';
  const format=/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
  for(const row of rows){
   const card=el('article','',list);
   el('strong',row.subject+' · '+row.day+' '+row.starts+'–'+row.ends,card);
   el('p',row.student_name+' · '+(row.checked_at?'已簽到':row.available?'可簽到':'尚未開放簽到'),card);
   const link=el('a','進入 Google Meet ↗',card);
   link.target='_blank';link.rel='noopener noreferrer';
   const update=url=>{link.hidden=!format.test(url);if(link.hidden)link.removeAttribute('href');else link.href=url};
   update(row.meet);
   if(!teaching)continue;
   const input=el('input','',el('label','Google Meet 網址',card));
   input.type='url';input.placeholder='https://meet.google.com/xxx-xxxx-xxx';input.value=row.meet||'';
   const note=el('p','',card);note.setAttribute('role','status');
   const configure=(issue,address=null)=>row.rule?
    rpc('configure_series_room',{rid:row.rule,original:row.origin,expected:row.day,issue,address}):
    rpc('configure_room',{lid:row.lesson,issue,address});
   const save=button('儲存教室',async()=>{
    const address=input.value.trim();
    if(address&&!format.test(address)){note.textContent='請貼上完整 Google Meet 網址，不含參數。';return}
    save.disabled=true;input.disabled=true;
    try{
     await configure(false,address);
     update(address);note.textContent=address?'已儲存，已連結的學生可以進入。':'已移除教室連結。';
    }catch{note.textContent='無法儲存，請重新開啟確認。'}
    finally{save.disabled=false;input.disabled=false}
   },card);
   if(!row.available||row.checked_at)continue;
   const issue=button('產生簽到連結與 QR Code',async()=>{
    issue.disabled=true;qr.replaceChildren();
    try{
     const ticket=await configure(true);
     const url=new URL('/v2/index.html',location.origin);url.hash='attend-'+ticket;
     const hint='請私訊這堂課的學生。限本人登入，10 分鐘內有效，課程結束或重新產生後失效。';
     const field=el('input','',el('label','學生簽到連結',qr));
     field.readOnly=true;field.value=url.href;
     const copy=button('複製簽到連結',async()=>{
      try{await navigator.clipboard.writeText(url.href);copy.textContent='已複製簽到連結'}
      catch{field.focus();field.select();copy.textContent='已選取，請手動複製'}
     },qr);
     note.textContent=hint;
     issue.textContent='重新產生並停用舊連結';
     const image=el('div','',qr);
     try{new window.QRCode(image,{text:url.href,width:176,height:176,correctLevel:window.QRCode.CorrectLevel.M})}
     catch{image.remove();note.textContent='QR Code 暫時無法顯示，仍可複製連結。'+hint}
    }catch{note.textContent='無法產生簽到碼，請重新確認課程時間。'}
    finally{issue.disabled=false}
   },card);
   const qr=el('div','',card);
  }
 }catch{status.textContent=code?'簽到碼失效或登入帳號不符，請向老師確認。':'課程暫時無法讀取，請稍後再試。'}
}
