// During a rolling upgrade the older schema still serves Team operations.
// Retry only a missing optional column, never a denial or network error.
export async function studioColumns(query){
 const response=await query(true);
 if(!['42703','PGRST204'].includes(response.error?.code))return response;
 return query(false);
}
export function studioRoster(client,extended=true){
 const base='workspace_id,user_id';
 const read=extra=>client.from('v5_team_roster').select(base+(extra?',studio_name,skills,availability':''));
 return extended?studioColumns(read):read(false);
}
export async function studioOverview(client){
 const result=await client.rpc('studio_overview');
 return ['PGRST202','42883'].includes(result.error?.code)?{data:[]}:result;
}
// Dashboard data is restricted again on the server. No profile or draft is cached across accounts.
const el=(tag,text,cls)=>{
 const n=document.createElement(tag);
 if(text!=null)n.textContent=text;
 if(cls)n.className=cls;
 return n;
};
const button=(text,handler,cls='studio-btn')=>{
 const b=el('button',text,cls);b.type='button';b.onclick=handler;return b;
};
const field=(name,input)=>{const label=el('label',name);label.append(input);return label};
export function studioLabel(members,id){
 const m=members.find(x=>x.user_id===id);
 return m?.studio_name||'老師 · '+String(id).slice(-6);
}
export function studioError(err){
 return err?.code==='23P01'?'老師或學生在這段時間已有課程，請換時段或換老師。':
  err?.code==='40001'?'交接內容已更新，請重新整理再確認。':
  err?.code==='22023'?'請確認時間順序，單堂課最長 24 小時。':
  '操作未完成，請確認名額、專案指派與權限。';
}
export function handoffPanel({lesson,team,actor,manager,teachers,members,save}){
 const mine=actor===lesson.teacher_user_id;
 const root=el('div',null,'studio-handoff');
 const send=(p_teacher,p_note,p_ack)=>save({p_team:team,p_lesson:lesson.id,
  p_revision:lesson.handoff_revision,p_teacher,p_note,p_ack});
 if(lesson.replaced_teacher)root.append(el('small',manager?
  '代課 · 原授課老師 '+studioLabel(members,lesson.replaced_teacher):'代課安排'));
 if(lesson.handoff){
  root.append(el('strong',lesson.handoff_seen?'交接已讀':'待授課老師確認','studio-pill'),
   el('p',lesson.handoff,'studio-note'));
  if(mine&&!lesson.handoff_seen)root.append(button('我已閱讀交接',()=>send(actor,'',true)));
 }
 if(lesson.status&&lesson.status!=='scheduled'||!manager&&!mine)return root;
 const details=el('details'),form=el('form');
 details.append(el('summary',manager?'代課與交接':'填寫交接'));
 const select=el('select');
 if(manager){
  for(const id of new Set([lesson.teacher_user_id,...teachers])){
   const m=members.find(x=>x.user_id===id);
   const option=el('option',studioLabel(members,id)+(id===lesson.teacher_user_id?'（現任）':'')+
    (m?.skills?' · '+m.skills:''));
   option.value=id;select.append(option);
  }
  const schedule=el('small');
  select.onchange=()=>{
   const m=members.find(x=>x.user_id===select.value);
   schedule.textContent=m?.availability?'可授課時間 · '+m.availability:'尚未提供可授課時間';
  };
  select.onchange();
  form.append(field('授課老師',select),schedule);
  if(select.options.length<2)form.append(el('small','代課老師需先加入這個專案。'));
 }
 const note=el('textarea');note.rows=3;note.maxLength=600;note.required=true;
 note.value=lesson.handoff||'';note.placeholder='教材進度、上次練習與下堂重點';
 const submit=el('button','儲存交接','studio-btn primary');submit.type='submit';
 const update=select.onchange;
 if(manager)select.onchange=()=>{update();submit.textContent=select.value===lesson.teacher_user_id?'儲存交接':'指派代課並交接'};
 form.append(field('交接內容',note),el('small','同專案老師和主管可看見，請勿填寫聯絡方式或費用。'),submit);
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!note.value.trim()||submit.disabled)return;
  submit.disabled=true;
  try{await send(manager?select.value:actor,note.value.trim(),false)}
  finally{submit.disabled=false}
 };
 details.append(form);root.append(details);return root;
}
const taiwan=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function createTeamStudio({getClient,getUser,notify,refresh,selectWorkspace,goSection,openBrand,onStudioSaved}){
 let last=null,selected='',busy=false;
 const mount=()=>document.getElementById('team-studio');
 function clear(){
  last=null;selected='';busy=false;
  const root=mount();if(!root)return;
  root.replaceChildren();root.hidden=true;delete root.dataset.team;
 }
 function render(data,workspace){
  const root=mount(),actor=getUser()?.id;
  if(!root)return;
  if(!actor||!data?.studios?.length)return clear();
  const t=data.studios.find(s=>s.workspace===workspace)||data.studios[0];
  const members=data.members.filter(m=>m.workspace_id===t.workspace);
  const me=members.find(m=>m.user_id===actor);
  if(!me)return clear();
  if(last===data&&selected===t.id)return;
  busy=false;
  last=data;selected=t.id;root.hidden=false;root.dataset.team=t.id;root.replaceChildren();
  const current=()=>getUser()?.id===actor&&last===data&&selected===t.id;
  const manager=t.manager===true&&data.managed.some(g=>g.workspace_id===t.workspace&&g.manager_user_id===actor);
  const save=async(name,args)=>{
   if(busy||!current())return;
   busy=true;
   try{
    const r=await getClient().rpc(name,args);
    if(!current())return;
    if(r.error)throw r.error;
    notify(name==='studio_profile'?'已更新團隊名片':args.p_ack?'交接已讀':'已儲存交接與授課老師');
    onStudioSaved?.();await refresh();
   }catch(e){if(current())notify(studioError(e))}
   finally{if(current())busy=false}
  };
  const head=el('header',null,'studio-head'),greeting=el('div');
  greeting.append(el('small',manager?'團隊主管  /  營運':'授課老師  /  教學'),el('h2',manager?'團隊工作台':'我的教學工作台'));
  head.append(greeting);
  if(data.studios.length>1){
   const chooser=el('select');chooser.setAttribute('aria-label','切換工作團隊');
   for(const item of data.studios){
    const option=el('option',(item.manager?'主管':'老師')+' · '+item.id.slice(-8));
    option.value=item.workspace;chooser.append(option);
   }
   chooser.value=t.workspace;chooser.onchange=()=>selectWorkspace(chooser.value);head.append(chooser);
  }
  const actions=el('div',null,'studio-actions');
  actions.append(button('開啟課表',()=>goSection('learning'),'studio-btn primary'));
  if(manager)actions.append(button('帳務與拆帳',()=>goSection('billing')));
  if(openBrand)actions.append(button(manager?'團隊介紹頁':'我的團隊簡介',()=>{if(current())openBrand(t.workspace,manager)}));
  head.append(actions);
  const metrics=el('div',null,'studio-metrics');
  for(const [label,n] of [['今日課程',t.today],['待結課',t.overdue],['待讀交接',t.unread]]){
   const tile=el('div');tile.append(el('strong',String(n)),el('span',label));metrics.append(tile);
  }
  const grid=el('div',null,'studio-grid'),list=el('section',null,'studio-card'),side=el('section',null,'studio-card');
  const bar=el('div',null,'studio-bar');
  bar.append(el('h3',manager?'排課與交接':'我的待辦'),button('重新整理',()=>refresh()));
  list.append(bar,el('small','先列出未讀交接與近期課程，最多 12 堂。完整清單請開啟課表。'));
  if(!t.lessons.length)list.append(el('p',manager?'目前沒有預排課程。可先在下方建立專案、指派老師，再開啟課表新增學生。':'目前沒有待辦。主管指派的課程會出現在這裡。','studio-empty'));
  for(const l of t.lessons){
   const row=el('article',null,'studio-row'),due=Date.parse(l.lesson_end)<=Date.now();
   row.append(el('small',taiwan.format(new Date(l.lesson_start))+' · '+(due?'待結課':l.project)),
    el('strong',l.student+' · '+l.subject),el('span',manager?studioLabel(members,l.teacher_user_id):l.project));
   row.append(handoffPanel({lesson:l,team:t.id,actor,manager,members,
    teachers:data.assignments.filter(x=>x.workspace_id===t.workspace&&x.project_id===l.project_id).map(x=>x.user_id),
    save:args=>save('studio_handoff',args)}));
   list.append(row);
  }
  side.append(el('h3','我的團隊名片'),el('small','僅你與現任主管能查看。可授課時間提供排課參考，每次儲存課程仍會核對時段。'));
  const form=el('form');
  for(const [label,name,value,max,hint] of [['顯示名稱','p_name',me.studio_name,50,'例如 陳老師'],['教學專長','p_skills',me.skills,100,'例如 數學、理化'],['可授課時間','p_time',me.availability,160,'例如 週二、四 17:00–21:00']]){
   const input=el('input');input.value=value||'';input.placeholder=hint;input.maxLength=max;
   input.name=name;input.required=name==='p_name';form.append(field(label,input));
  }
  const update=el('button','儲存名片','studio-btn primary');update.type='submit';form.append(update);
  form.onsubmit=e=>{e.preventDefault();void save('studio_profile',{p_team:t.id,...Object.fromEntries(new FormData(form))})};
  side.append(form);
  if(manager){
   side.append(el('h3','授課成員 · '+members.length));
   for(const m of members){
    const member=el('div',null,'studio-row');
    member.append(el('strong',studioLabel(members,m.user_id)+(m.user_id===actor?'（我）':'')),
      el('span',m.skills||'尚未填寫專長'),el('small',m.availability||'尚未填寫可授課時間'));
    side.append(member);
   }
   side.append(button('邀請老師',()=>document.getElementById('v5-team-invite-email')?.focus()));
  }
  grid.append(list,side);root.append(head,metrics,grid);
 }
 return {render,clear};
}
