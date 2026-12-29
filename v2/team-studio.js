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
const money=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
const count=n=>Number.isSafeInteger(n)&&n>=0;
export function studioPeriod(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).formatToParts(now);
 const part=key=>Number(parts.find(p=>p.type===key).value);
 const y=part('year'),m=part('month');
 const first=(year,month)=>year+'-'+String(month).padStart(2,'0')+'-01';
 return {month:first(y,m),end:m===12?first(y+1,1):first(y,m+1),label:m+' 月'};
}

// Only use the selected team's manager-only net report. A mismatched or
// incomplete period must never look like an empty ledger.
export function studioIssues(report,team,month){
 if(!team||!month||report?.team_id!==team||report.month!==month||report.currency!=='TWD'||
  report.financial_authority!=='manager_only'||report.ledger_basis!=='net_after_immutable_reversals'||
  report.cash_verified_by_bank!==false||!Array.isArray(report.projects))return null;
 const seen=new Set(),assign=[],plan=[];
 let pending=0,balance=0,check=false;
 for(const p of report.projects){
  if(!p?.project_id||seen.has(p.project_id)||!['active','archived'].includes(p.status)||typeof p.name!=='string'||
   ![p.assigned_teacher_count,p.enrolled_student_count,p.scheduled_lessons,p.completed_lessons,
    p.unconfirmed_completed_lessons,p.confirmed_receivable_cents,p.direct_net_cents,p.advance_net_cents,p.outstanding_cents].every(count))return null;
  seen.add(p.project_id);
  if(p.status==='active'){
   if(!p.assigned_teacher_count)assign.push(p);
   else if(p.enrolled_student_count&&!p.scheduled_lessons&&!p.completed_lessons)plan.push(p);
  }
  if(p.confirmed_receivable_cents!==p.direct_net_cents+p.advance_net_cents+p.outstanding_cents||
     p.unconfirmed_completed_lessons>p.completed_lessons)check=true;
  balance+=p.outstanding_cents;
  pending+=p.unconfirmed_completed_lessons;
 }
 if(!count(balance)||!count(pending))return null;
 return {assign,plan,check,pending,balance:check?null:balance};
}

// Compare half-open intervals separately by instructor and learner. Count
// affected lessons once even when both people overlap in the same pair.
export function studioConflicts(rows,team){
 if(!team||!Array.isArray(rows))return null;
 const conflicts=new Set(),teachers=new Map(),students=new Map(),seen=new Set();
 const lessons=[];
 for(const l of rows){
  if(l?.team_id!==team||!l.id||seen.has(l.id))return null;
  seen.add(l.id);
  if(l.status!=='scheduled')continue;
  const start=Date.parse(l.lesson_start),end=Date.parse(l.lesson_end);
  if(!l.teacher_user_id||!l.student_id||!(start<end))return null;
  lessons.push({...l,start,end});
 }
 lessons.sort((a,b)=>a.start-b.start);
 for(const row of lessons){
  for(const [by,key] of [[teachers,row.teacher_user_id],[students,row.student_id]]){
   const previous=by.get(key);
   if(previous&&previous.end>row.start){conflicts.add(previous);conflicts.add(row)}
   if(!previous||previous.end<row.end)by.set(key,row);
  }
 }
 return {total:conflicts.size,first:lessons.find(row=>conflicts.has(row))};
}

export function studioAgenda(studio,data,actor){
 const manager=studio.manager===true&&data.managed.some(g=>g.workspace_id===studio.workspace&&g.manager_user_id===actor);
 const assignments=new Set(data.assignments.filter(a=>a.workspace_id===studio.workspace&&a.user_id===actor).map(a=>a.project_id));
 const mine=l=>l.teacher_user_id===actor&&assignments.has(l.project_id);
 const lessons=studio.lessons.filter(l=>manager||mine(l));
 const upcoming=lessons.filter(l=>Date.parse(l.lesson_end)>Date.now()).sort((a,b)=>Date.parse(a.lesson_start)-Date.parse(b.lesson_start));
 return {manager,lessons,next:upcoming[0]};
}

function actionRow(title,detail,label,action,attention=false){
 const row=button(null,action,'studio-task'+(attention?' attention':''));
 const copy=el('span');
 copy.append(el('strong',title),el('small',detail));
 row.append(copy,el('span',label+' →','studio-jump'));
 return row;
}

// Each source fails independently. No finance or roster-review query on an
// instructor's workspace, even if the same user manages a different team.
async function loadPriorities({client,team,period,draw,current}){
 const {month,end}=period;
 async function read(key,query,extract){
  let value=null;
  try{
   const result=await query();
   if(!result.error)value=extract(result);
  }catch{/* Keep the source explicitly unavailable. */}
  if(current())draw(key,value);
 }
 const boundary=date=>date+'T00:00:00+08:00';
 await Promise.all([
  read('ops',()=>client.rpc('v5_team_operations_overview',{p_team_id:team.id,p_month:month}),
   r=>studioIssues(r.data,team.id,month)),
  read('calendar',()=>client.from('v5_team_lessons')
   .select('id,team_id,teacher_user_id,student_id,lesson_start,lesson_end,status',{count:'exact'})
   .eq('team_id',team.id).eq('status','scheduled').gt('lesson_end',boundary(month))
   .lt('lesson_start',boundary(end)).order('lesson_start').limit(500),r=>{
    const found=studioConflicts(r.data,team.id);
    return found&&{...found,complete:r.count===r.data.length};
   }),
  read('brand',()=>client.rpc('studio_brand',{space:team.workspace,op:'read'}),
   ({data})=>data?.manager===true&&data.available===true&&Array.isArray(data.roster)&&
    data.roster.every(r=>['approved','returned','pending'].includes(r?.state))?
    data.roster.filter(r=>r.state==='pending').length:null)
 ]);
}
export function createTeamStudio({getClient,getUser,notify,refresh,selectWorkspace,goSection,openBrand,onStudioSaved}){
 let last=null,selected='',busy=false,revision=0;
 const mount=()=>document.getElementById('team-studio');
 function clear(){
  revision++;last=null;selected='';busy=false;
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
  const stamp=++revision;
  const current=()=>stamp===revision&&getUser()?.id===actor&&last===data&&selected===t.id;
  const {manager,lessons,next}=studioAgenda(t,data,actor);
  const jump=section=>{if(current())goSection(section)};
  const focus=(id,value)=>{
   const target=document.getElementById(id);
   if(!target||!current())return;
   if(value&&Array.from(target.options).some(o=>o.value===value))target.value=value;
   target.focus();target.scrollIntoView({block:'center'});
  };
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
  const calendar=()=>jump('learning'),billing=()=>jump('billing');
  const brand=async()=>{
   if(!current()||!openBrand)return;
   await openBrand(t.workspace,manager);
   const dialog=document.getElementById('teacher-pages');
   if(manager&&current()&&dialog?.open)dialog.addEventListener('close',()=>{
    if(current())void refresh();
   },{once:true});
  };
  actions.append(button('開啟課表',calendar,'studio-btn primary'));
  actions.append(button('訊息與試教',()=>window.dispatchEvent(new CustomEvent('private-trials')),'studio-btn'));
  if(manager)actions.append(button('帳務與拆帳',billing));
  if(openBrand)actions.append(button(manager?'團隊介紹頁':'我的團隊簡介',brand));
  head.append(actions);
  const metrics=el('div',null,'studio-metrics');
  for(const [label,n] of [['今日課程',t.today],['待結課',t.overdue],['待讀交接',t.unread]]){
   const tile=el('div');tile.append(el('strong',count(n)?String(n):'—'),el('span',label));metrics.append(tile);
  }
  const priorities=el('section',null,'studio-priorities');
  const period=studioPeriod(),barTop=el('div',null,'studio-bar');
  barTop.append(el('h3',manager?period.label+'營運焦點':'我的下一堂'),el('small','台灣時間'));
  priorities.append(barTop);
  if(manager){
   const tasks=el('div',null,'studio-tasks');
   tasks.setAttribute('aria-live','polite');
   priorities.append(tasks);
   const sources={};
   const draw=(key,value)=>{
    if(key)sources[key]=value;
    const {ops,calendar:overlap,brand:reviews}=sources;
    const urgent=[],other=[];
    const add=(title,copy,label,run,attention=false)=>
     (attention?urgent:other).push(actionRow(title,copy,label,run,attention));
    if(overlap?.total)add(overlap.total+' 堂時段重疊',taiwan.format(overlap.first.start)+' 起，請核對老師或學生的時間。'+(overlap.complete?'':'僅檢查部分課程。'),'看課表',calendar,true);
    else if(overlap?.complete)add('本月預排未見重疊','核對同團隊師生的預排時段。','看課表',calendar);
    else add('時段重疊待確認',overlap===undefined?'正在比對本月時段…':overlap?'課程筆數較多，僅取得部分課表。':'暫時無法讀取本月課表。','看課表',calendar);
    if(ops){
     const names=rows=>rows.slice(0,2).map(p=>p.name).join('、')+(rows.length>2?' 等':'');
     if(ops.assign.length)add(ops.assign.length+' 個專案待指派',names(ops.assign),'指派老師',
      ()=>focus('v5-team-project-select',ops.assign[0].project_id),true);
     if(ops.plan.length)add(ops.plan.length+' 個專案本月未排課',names(ops.plan)+' · 已有學生加入','排課',calendar,true);
     if(!ops.assign.length&&!ops.plan.length){
      const active=data.projects.some(p=>p.workspace_id===t.workspace&&p.status==='active');
      if(active)add('專案已分派','本月未見有學生但尚未排課的專案。','看專案',()=>focus('v5-team-project-select'));
      else add('建立第一個專案','先建立專案，再加入老師和學生。','新增',()=>focus('v5-team-project-name'));
     }
     if(ops.check)add('課費明細需核對','收款、折抵與應收資料不一致。','查帳務',billing,true);
     else add('本月待收 NT$'+money.format(ops.balance/100),
      (ops.pending?ops.pending+' 堂課費尚未確認，未計入待收。':'依已確認課費及折抵計算。'),'對帳',billing,ops.pending>0||ops.balance>0);
    }else add('專案與課費待確認',ops===undefined?'正在讀取本月營運摘要…':'暫時讀不到完整摘要，請重新整理。','查帳務',billing);
    if(openBrand)add(count(reviews)?'師資簡介待審 '+reviews+' 份':'審閱數待確認',
     reviews===undefined?'正在核對授權…':reviews===null?'請開啟教室名片確認。':reviews?'請確認公開內容及展示授權。':'目前沒有待審閱的簡介。','看名片',brand,reviews>0);
    tasks.replaceChildren(...urgent,...other);
   };
   draw();
   if(document.body?.classList?.contains('team-section-projects'))
    void loadPriorities({client:getClient(),team:t,period,draw,current});
  }else{
   const limited=t.lessons.length>=12;
   const upcoming=next?(Date.parse(next.lesson_start)<=Date.now()?'進行中 · ':'')+
    taiwan.format(new Date(next.lesson_start))+' · '+next.subject:'近期清單中沒有即將開始的課';
   priorities.append(actionRow(upcoming,next?next.student+' · '+next.project:'可到課表查看其他月份。','看課表',calendar));
   if(limited)priorities.append(el('small','依工作台最近讀取的 12 堂顯示，完整時段請查看課表。'));
  }
  const grid=el('div',null,'studio-grid'),list=el('section',null,'studio-card'),side=el('section',null,'studio-card');
  const bar=el('div',null,'studio-bar');
  bar.append(el('h3',manager?'排課與交接':'我的待辦'),button('重新整理',()=>refresh()));
  list.append(bar,el('small','先列出未讀交接與近期課程，最多 12 堂。完整清單請開啟課表。'));
  if(!lessons.length)list.append(el('p',manager?'目前沒有預排課程。可先在下方建立專案、指派老師，再開啟課表新增學生。':'目前沒有待辦。主管指派的課程會出現在這裡。','studio-empty'));
  for(const l of lessons){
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
  grid.append(list,side);root.append(head,metrics,priorities,grid);
 }
 return {render,clear};
}
