const dateFormat=new Intl.DateTimeFormat('zh-TW',{
 timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const stamp=value=>dateFormat.format(new Date(value));
const day=86400000;
const localMinute=ms=>new Date(ms+8*3600000).toISOString().slice(0,16);
const validMode=mode=>['teacher','parent','student'].includes(mode);

export function homeworkStage(task,now=Date.now()){
 if(task.reviewed_at)return 'reviewed';
 if(task.submitted_at)return 'submitted';
 return Date.parse(task.due_at)<now?'late':'pending';
}
async function tasks(db,persona,child,instructor,compact){
 if(!validMode(persona))throw Error('invalid role');
 const {data,error}=await db.rpc('homework_list',{
  persona,child:child||null,instructor:!instructor||instructor==='all'?null:instructor,compact
 });
 if(error||!Array.isArray(data))throw error||Error('missing homework');
 return data;
}
export async function homeworkSummary(db,mode,child=null,teacher=null){
 const data=await tasks(db,mode,child,teacher,true);
 const pending=data.filter(t=>!t.submitted_at);
 return {
  pending:pending.length,
  overdue:pending.filter(t=>homeworkStage(t)==='late').length,
  submitted:data.filter(t=>t.submitted_at&&!t.reviewed_at).length,
  next:pending[0]||null
 };
}
function add(p,tag,text='',cls=''){
 const e=document.createElement(tag);e.className=cls;e.textContent=text;p.append(e);return e;
}
function button(p,label,fn,primary=false){
 const b=add(p,'button',label,primary?'hw-key':'hw-alt');
 b.type='button';b.onclick=fn;return b;
}
function field(p,name,tag='input',max=0){
 const label=add(p,'label',name),input=add(label,tag);
 if(max)input.maxLength=max;
 return input;
}

export function studyPlan(rows,lessons=[],now=Date.now()){
 const open=rows.filter(r=>!r.submitted_at).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
 const sent=rows.filter(r=>r.submitted_at&&!r.reviewed_at);
 const reviewed=rows.filter(r=>r.reviewed_at);
 const latest=new Map();
 for(const l of lessons){
  if(!l.student_id||l.type!=='lesson'||l.source==='team'||!l.lesson_content?.trim())continue;
  const prev=latest.get(l.student_id);
  if(!prev||l.lesson_date+l.start_time>prev.lesson_date+prev.start_time)latest.set(l.student_id,l);
 }
 return {open,sent,reviewed,latest,late:open.filter(r=>homeworkStage(r,now)==='late').length};
}
export async function homework(db,mode,students,valid,child=null,studentId=null,openMaterials=null,host=null,teacher=null,study=null){
 const d=host||document.querySelector('#connect-now');
 if(!d||(!host&&d.open)||!validMode(mode)||!valid())return;
 const owner=mode==='teacher',family=mode==='parent';
 const scope=family?child:owner?studentId:null;
 const title=owner?'指派與批閱作業':family?'孩子的作業進度':'我的作業';
 d.replaceChildren();
 const box=add(d,'section','','hw-board hw-'+mode);
 const alive=()=>valid()&&d.contains(box)&&(host?d.isConnected:d.open);
 box.setAttribute('aria-label',title);
 if(!host){
  d.setAttribute('aria-label',title);
  button(box,'關閉',()=>d.close()).className='connect-close';
 }
 add(box,'small','個人家教 · 台灣時間','hw-eyebrow');
 add(box,'h2',title);
 add(box,'p',owner?'指派給指定學生，繳交後可查看回覆。':family?'僅顯示作業時程與進度，學生的回覆只提供本人和授課老師查看。':'可直接回覆老師，或做完紙本後回報完成。過了期限也可以補交。','hw-note');
 const tools=add(box,'div','','hw-tools');
 if(!family&&typeof openMaterials==='function'){
  button(tools,owner?'教材與附件':'我的教材與附件',()=>{
   if(!alive())return;
   if(!host)d.close();
   openMaterials();
  });
 }
 button(tools,'更新作業',()=>run());
 const compose=add(box,'div');
 const status=add(box,'p','讀取中…','hw-status');status.setAttribute('role','status');
 const board=add(box,'div');
 let locked=false;
 const messages={
  'homework duplicate':'同一學生已有同名、同期限作業。請更改名稱或截止時間。',
  'homework deadline':'截止時間請設在現在起兩年內，時間以台灣為準。',
  'homework denied':'權限或連結已變更，請更新作業。',
  'homework changed':'這份作業的狀態已變更，請更新作業。',
  'homework length':'請確認名稱、說明或回覆的長度。'
 };
 async function run(fn=null,args=null,msg='',onSaved=null){
  if(!alive()||locked)return;
  locked=true;box.setAttribute('aria-busy','true');
  const controls=[...box.querySelectorAll('button:not(.connect-close),textarea,input,select')];
  controls.forEach(el=>{el.disabled=true});
  status.textContent=fn?'正在儲存…':'讀取中…';
  let saved=false;
  try{
   if(fn){
    const {error}=await db.rpc(fn,args);
    if(!alive())return;
    if(error)throw error;
    saved=true;onSaved?.();
   }
   const rows=await tasks(db,mode,scope,family?teacher:null,false);
   if(!alive())return;
   show(rows);
   if(mode==="student"&&host)document.dispatchEvent(new CustomEvent("student-work-count",{detail:rows.filter(t=>!t.submitted_at).length}));
   status.textContent=msg||(!rows.length?'目前沒有作業。':'');
  }catch(e){
   if(!alive())return;
   if(mode==="student"&&host)document.dispatchEvent(new CustomEvent("student-work-count",{detail:0}));
   if(saved||!fn||e?.message==='homework denied')board.replaceChildren();
   status.textContent=saved?'已儲存。暫時讀不到最新進度，請按「更新作業」。':
    messages[e?.message]||(fn?'無法確認是否已儲存，請先更新作業再試。':'目前無法讀取作業，請稍後再試。');
  }finally{
   controls.forEach(el=>{el.disabled=false});
   locked=false;box.removeAttribute('aria-busy');
   if(alive()&&fn){
    status.scrollIntoView({block:'nearest'});
    if(saved)document.dispatchEvent(new CustomEvent('homework-updated'));
   }
  }
 }
 function assign(){
  const available=students.filter(s=>!s.is_archived&&(!scope||s.id===scope));
  if(!available.length){add(compose,'p','請先新增學生，再指派作業。','hw-note');return}
  const details=add(compose,'details','','hw-compose');
  add(details,'summary','＋ 指派作業');
  const form=add(details,'form');
  const who=field(form,'指派給','select');who.required=true;
  if(available.length>1)who.add(new Option('選擇學生',''));
  for(const s of available)who.add(new Option(s.name+(s.subject?' · '+s.subject:''),s.id));
  const label=field(form,'作業名稱','input',90);
  label.required=true;label.placeholder='例如：閱讀練習第 12 頁';
  const deadline=field(form,'截止時間（台灣）');deadline.required=true;deadline.type='datetime-local';
  deadline.min=localMinute(Date.now()+60000);
  deadline.value=localMinute(Date.now()+7*day).slice(0,10)+'T19:00';
  const instructions=field(form,'作業說明（選填）','textarea',800);
  instructions.rows=3;instructions.placeholder='請寫下題號或繳交方式。';
  add(form,'small','已連結的家長只會看到名稱、期限與進度。教材請另至「教材與附件」分享。');
  button(form,'確認指派',null,true).type='submit';
  form.onsubmit=e=>{
   e.preventDefault();
   const due=Date.parse(deadline.value+'+08:00');
   if(!label.value.trim()){label.focus();status.textContent='請填寫作業名稱。';return}
   if(!Number.isFinite(due)||due<=Date.now()){deadline.focus();status.textContent='請選擇未來的截止時間。';return}
   run('assign_homework',{sid:who.value,label:label.value.trim(),details:instructions.value.trim(),deadline:new Date(due).toISOString()},'已指派作業。',()=>{
    label.value='';instructions.value='';details.open=false;
   });
  };
 }
 function action(task,operation,response=null){
  return run('homework_action',{task:task.id,operation,response},{
   submit:'已繳交，老師可以查看你的回覆。',review:'已標記看過作業。',cancel:'已撤回指派。'
  }[operation]);
 }
 function taskCard(container,t){
  const stage=homeworkStage(t);
  const card=add(container,'article','','hw-card hw-'+stage);
  const top=add(card,'div','','hw-row');
  add(top,'small',[mode==='student'?null:t.student_name,t.subject,owner?null:t.teacher_name].filter(Boolean).join(' · '));
  add(top,'span',({late:'逾期未交',pending:'待繳交',submitted:owner?'待查看':'已繳交',reviewed:'老師已看過'})[stage],'hw-chip');
  add(card,'h3',t.title);
  add(card,'p',stamp(t.due_at)+' 截止','hw-time');
  if(!family&&t.instructions)add(card,'p',t.instructions,'hw-copy');
  if(t.reviewed_at)add(card,'p',stamp(t.reviewed_at)+' 老師已查看','hw-time');
  if(mode==='student'&&study&&recent?.has(t.student_id)){
   const row=recent.get(t.student_id);
   const summary=add(card,'details','','hw-recap');
   add(summary,'summary','最近上課重點 · '+row.lesson_date.slice(5).replace('-','/'));
   add(summary,'small',(row.subject||'課程')+' · 同一位老師的最近紀錄');
   add(summary,'p',row.lesson_content,'hw-copy');
  }
  if(t.submitted_at){
   const late=Date.parse(t.submitted_at)>Date.parse(t.due_at);
   add(card,'p',stamp(t.submitted_at)+(late?' 補交':' 繳交'),'hw-time');
   if(!family&&t.answer)add(card,'p','學生回覆\n'+t.answer,'hw-reply');
   if(owner&&!t.answer)add(card,'p','學生已回報完成，沒有附文字回覆。','hw-note');
   if(owner&&!t.reviewed_at)button(card,'標記已看過',()=>action(t,'review'),true);
  }else if(owner){
   const details=add(card,'details');
   add(details,'summary','撤回指派');
   add(details,'p','撤回後學生和家長將不再看到這份作業。');
   button(details,'確認撤回指派',()=>action(t,'cancel'));
  }else if(!family){
   const details=add(card,'details','','hw-submit');
   add(details,'summary',stage==='late'?'補交作業':'交作業');
   const form=add(details,'form');
   const response=field(form,'回覆老師（選填）','textarea',1000);
   response.rows=3;response.placeholder='寫下答案或需要老師幫忙的地方。';
   add(form,'small','不填回覆就只回報完成。送出後無法修改。若需附檔，請另依老師約定的方式繳交。');
   button(form,'確認繳交',null,true).type='submit';
   form.onsubmit=e=>{e.preventDefault();action(t,'submit',response.value.trim()||null)};
  }
 }
 let recent;
 function show(rows){
  board.replaceChildren();
  const {open:waiting,sent,reviewed:done,latest,late}=studyPlan(rows,study?.rows);
  recent=latest;
  if(study&&mode==='student'&&rows.length){
   const recap=add(board,'section','','hw-overview');
   const finished=sent.length+done.length;
   add(recap,'strong',waiting.length?(late?'有 '+late+' 份可以補交':'下一份 · '+waiting[0].title):'目前作業都交了');
   const progress=add(recap,'progress');progress.max=rows.length;progress.value=finished;
   progress.setAttribute('aria-label','作業已繳交進度');
   add(recap,'p','已交 '+finished+' / '+rows.length+' 份　·　老師看過 '+done.length+' 份');
   const links=add(recap,'div','','hw-shortcuts');
   if(waiting.length)button(links,late?'先補交':'前往最近截止',()=>{
    const first=board.querySelector('.hw-submit');
    if(first){first.open=true;first.scrollIntoView({block:'center'});first.querySelector('summary').focus({preventScroll:true})}
   },true);
   if(host&&study.open)button(links,'查看學習足跡',study.open);
  }
  const group=(label,items)=>{
   if(!items.length)return;
   add(board,'h3',label+' · '+items.length,'hw-group');
   for(const task of items)taskCard(board,task);
  };
  if(owner)group('等我查看',sent);
  group('待繳交',waiting);
  if(!owner)group('已繳交',sent);
  if(done.length){
   const archive=add(board,'details','','hw-history');
   add(archive,'summary','老師已看過 · '+done.length);
   for(const task of done)taskCard(archive,task);
   archive.open=!waiting.length&&!sent.length;
  }
 }
 if(owner)assign();
 if(!host)d.showModal();
 await run();
}
