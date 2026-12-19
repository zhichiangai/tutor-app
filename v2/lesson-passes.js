export async function lessonPasses({client,mode,students,lessons,refresh}){
 const d=document.getElementById('connect-now');
 if(d.open)return;
 d.replaceChildren();d.setAttribute('aria-label','課程套票');
 const make=(tag,text='',parent=d)=>{
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
 };
 const button=(label,fn,parent)=>{
  const b=make('button',label,parent);b.type='button';b.onclick=fn;return b;
 };
 button('關閉',()=>d.close()).className='connect-close';
 make('h2','課程套票');
 const teacher=mode==='teacher';
 make('p',teacher?'僅登記已另行安排的堂數，不產生收款。單堂預排可預留，完成後扣堂，請假歸還。':'可用堂數已扣除預留的課程。若要調整請聯絡老師。');
 const status=make('p','載入中…');status.setAttribute('role','status');
 const area=make('div');area.className='slot-list';
 const active=()=>d.open&&d.contains(area);
 d.showModal();
 let pending=false,requestId=crypto.randomUUID();
 async function load(message=''){
  const {data,error}=await client.rpc('lesson_passes',{mode});
  if(!active())return;
  if(error||!Array.isArray(data))throw Error();
  area.replaceChildren();
  const passes=data.filter(p=>students.some(s=>s.id===p.student_id));
  status.textContent=message||(passes.length?'':'目前沒有套票。');
  if(teacher){
   const form=make('form','',area);
   const select=make('select','',make('label','選擇學生',form));
   for(const s of students)select.add(new Option(s.name,s.id));
   const label=make('input','',make('label','套票名稱',form));label.maxLength=50;label.required=true;
   const units=make('input','',make('label','堂數',form));
   Object.assign(units,{type:'number',min:1,max:200,value:10,required:true});
   make('button','登記套票',form).type='submit';
   form.onsubmit=e=>{
    e.preventDefault();
    if(!label.value.trim()||!select.value)return;
    if(confirm('為 '+select.selectedOptions[0].text+' 登記 '+units.value+' 堂「'+label.value.trim()+'」？不會建立收款。'))
     mutate('new_lesson_pass',{request_id:requestId,student_id:select.value,title:label.value.trim(),units:Number(units.value)});
   };
  }
  const occupied=new Set(data.flatMap(p=>p.entries.map(e=>e.lesson)));
  for(const p of passes){
   const left=p.quantity-p.used-p.reserved;
   const card=make('article','',area);
   make('strong',p.student_name+' · '+p.label,card);
   make('p','可用 '+left+' 堂 · 預留 '+p.reserved+' 堂 · 已用 '+p.used+' 堂',card);
   for(const e of p.entries){
    const title=e.day+' · '+e.subject;
    make('p',title+(e.used?' · 已扣堂':' · 已預留'),card);
    if(teacher&&!e.used)button('解除預留',()=>{
     if(confirm(title+' 將恢復原本的單堂計費，確認解除？'))
      mutate('apply_lesson_pass',{pid:p.id,lid:e.lesson,release_slot:true});
    },card);
   }
   if(!teacher||left<=0)continue;
   const available=lessons.filter(l=>l.student_id===p.student_id&&l.type==='planned'&&!occupied.has(l.id));
   if(!available.length){make('p','目前沒有可預留的單堂預排。',card);continue}
   const choose=make('select','',make('label','指定課程',card));
   for(const l of available.sort((a,b)=>a.lesson_date.localeCompare(b.lesson_date)))
    choose.add(new Option(l.lesson_date+' '+l.start_time+' · '+l.subject,l.id));
   button('預留一堂',()=>{
    if(confirm(choose.selectedOptions[0].text+' 將使用一堂套票，不再另計單堂費用。確認預留？'))
     mutate('apply_lesson_pass',{pid:p.id,lid:choose.value,release_slot:false});
   },card);
  }
 }
 async function mutate(name,args){
  if(!active()||pending)return;
  pending=true;area.inert=true;status.textContent='處理中…';
  let saved=false;
  try{
   const {error}=await client.rpc(name,args);
   if(error)throw error;
   saved=true;
   requestId=crypto.randomUUID();
   await refresh();
   if(active())await load('套票已更新。');
  }catch{
   status.textContent=saved?'已儲存，請重新整理確認。':'無法確認結果，請重新開啟核對剩餘堂數。';
   area.replaceChildren();
  }finally{pending=false;area.inert=false}
 }
 try{await load()}catch{status.textContent='套票暫時無法讀取，請稍後再試。'}
}
