// The personal desk only receives already-authorised, visible records.
// Route preferences are local to this browser. No student names, addresses or
// lesson content go into preferences or the numeric summary download.
const min=60000;
const taipei=t=>new Date(t+480*min).toISOString();
const when=(row,field)=>/^([01]\d|2[0-3]):[0-5]\d/.test(row[field]||'')
 ?Date.parse(row.lesson_date+'T'+row[field].slice(0,5)+':00+08:00'):NaN;
const shortDate=iso=>iso.slice(5,10).replace('-','/');
const starts=row=>when(row,'start_time');
const ends=row=>when(row,'end_time');
const money=n=>'NT$ '+n.toLocaleString('zh-TW',{maximumFractionDigits:2});
const decimal=n=>Math.round(n*100)/100;
const modes=['到府','約定場所','老師教室','遠距自理'];
export function routeOf(input){
 if(!input||!modes.includes(input.mode))return null;
 if(input.mode==='遠距自理')return {mode:input.mode,zone:'',travel:0,early:0,cost:0};
 const zone=String(input.zone||'').trim();
 if(zone&&!/^[\u3400-\u9fff]{1,9}[區鄉鎮市]$/.test(zone))return null;
 const {travel,early,cost}=input;
 if(![travel,early,cost].every(n=>Number.isSafeInteger(n)&&n>=0)||travel>360||early>120||cost>10000)return null;
 return {mode:input.mode,zone,travel,early,cost};
}
export function departure(row,route,now=Date.now()){
 const start=when(row,'start_time');
 if(!Number.isFinite(start)||!route||route.mode==='遠距自理'||start<=now)return '';
 const leave=start-(route.travel+route.early)*min,stamp=taipei(leave);
 const day=stamp.slice(0,10)===taipei(now).slice(0,10)?'':shortDate(stamp)+' ';
 const until=Math.ceil((leave-now)/min);
 return '建議 '+day+stamp.slice(11,16)+' 出發'+(until<=0?' · 請準備出發':until<=30?' · 還有 '+until+' 分鐘':'');
}
export function dailyDesk(lessons,now=Date.now()){
 const sorted=lessons.filter(l=>l.type==='planned'&&Number.isFinite(when(l,'start_time')))
  .sort((a,b)=>when(a,'start_time')-when(b,'start_time'));
 const future=[],late=[];
 for(const row of sorted)((when(row,'end_time')||when(row,'start_time'))>now?future:late).push(row);
 late.sort((a,b)=>(ends(b)||starts(b))-(ends(a)||starts(a)));
 const done=lessons.filter(l=>l.type==='lesson').sort((a,b)=>
  (b.lesson_date+b.start_time).localeCompare(a.lesson_date+a.start_time));
 return {future,late,done};
}
// People often update the class they just left while checking how soon
// they need to leave for the next one. Keep both on screen during this hour.
export function deskPlan(lessons,now=Date.now()){
 const {future,late,done}=dailyDesk(lessons,now);
 const today=taipei(now).slice(0,10);
 const current=future.find(l=>starts(l)<=now);
 const next=future.find(l=>starts(l)>now);
 const recent=late.find(l=>ends(l)>=now-60*min);
 const focus=current||recent||next||late[0]||done[0];
 const stage=current?'live':recent?'recent':next?'upcoming':late.length?'late':done.length?'done':'empty';
 const count=[...future,...late,...done].filter(l=>l.lesson_date===today).length;
 const day=Number(today.slice(-2));
 const closing=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0)).getUTCDate()-day<3;
 return {future,late,done,today,count,closing,focus,stage,next};
}
// Compare the teacher's own travel estimate to the gap between lessons.
// No addresses, routing service or guessed travel times are involved.
export function transferNotice(lessons,target,route){
 if(!target||target.type!=='planned')return '';
 const start=starts(target);
 let end=-Infinity;
 for(const row of lessons){
  if(row===target||row.id&&row.id===target.id||!['planned','lesson'].includes(row.type))continue;
  const from=row.type==='lesson'?when(row,'actual_start_time')||starts(row):starts(row);
  const to=row.type==='lesson'?when(row,'actual_end_time')||ends(row):ends(row);
  if(from<=start&&to>from)end=Math.max(end,to);
 }
 if(!Number.isFinite(end))return '';
 const gap=Math.floor((start-end)/min);
 if(gap<0)return '上課時段重疊，請先核對課表。';
 if(!route)return gap<30?'兩堂相隔 '+gap+' 分鐘，請確認移動時間。':'';
 const need=route.travel+route.early;
 if(gap>=need)return '';
 return '兩堂相隔 '+gap+' 分鐘，移動與提早抵達需 '+need+' 分鐘，還差 '+(need-gap)+' 分鐘。';
}
function teachingHours(row){
 // Actual clock time may differ from billable time after a correction.
 if(!row.actual_start_time&&!row.actual_end_time)return Number(row.actual_hours??row.hours);
 return (when(row,'actual_end_time')-when(row,'actual_start_time'))/(60*min);
}
export function monthFigures(lessons,month,readRoute){
 const report={month,count:0,missing:0,invalid:0,tuition:0,fees:0,cost:0,hours:0,commute:0,net:0,rate:null};
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('請選擇月份');
 for(const row of lessons){
  if(row.type!=='lesson'||row.source==='team'||row.is_qa||row.lesson_date?.slice(0,7)!==month)continue;
  const hours=teachingHours(row),gross=Number(row.total_amount),fee=Number(row.visit_fee??0);
  if(![hours,gross,fee].every(Number.isFinite)||hours<=0||gross<fee||fee<0||row.total_amount==null){
   report.invalid++;continue;
  }
  // total_amount already includes the approved visit charge. Never add it twice.
  report.count++;
  report.tuition+=gross-fee;
  report.fees+=fee;
  report.hours+=hours;
  const route=routeOf(readRoute(row));
  if(!route){report.missing++;continue}
  report.commute+=route.travel*2+route.early;
  report.cost+=route.cost;
 }
 report.net=decimal(report.tuition+report.fees-report.cost);
 if(report.count&&!report.missing&&!report.invalid)report.rate=decimal(report.net/(report.hours+report.commute/60));
 for(const key of ['tuition','fees','hours'])report[key]=decimal(report[key]);
 return report;
}
export function numericCSV(r){
 const line=[r.count,r.tuition,r.fees,r.hours,r.commute,r.cost,r.net,r.rate];
 if(r.missing||r.invalid||!r.count||!line.every(Number.isFinite)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month))throw Error('資料尚未完整');
 return '\ufeff月份,堂數,課費,已納入交通費,授課時數,交通與預留分鐘,交通成本,扣除交通成本後,有效時薪\r\n'+
  r.month+','+line.join(',')+'\r\n';
}
function el(parent,tag,copy='',cls=''){
 const x=document.createElement(tag);
 if(cls)x.className=cls;
 x.textContent=copy;parent.append(x);return x;
}
let dispose;
export function renderLessonDesk(ctx){
 dispose?.();dispose=null;
 const root=document.getElementById('lesson-desk');
 if(!root)return;
 root.replaceChildren();root.hidden=true;
 if(!ctx?.uid||!ctx.workspace||!ctx.valid())return;
 const {uid,workspace}=ctx;
 const personal=r=>!r.workspace_id||r.workspace_id===workspace;
 const people=new Map(ctx.students.filter(s=>s.teacher_id===uid&&personal(s)).map(s=>[s.id,s]));
 if(!people.size)return;
 const lessons=ctx.lessons.filter(l=>people.has(l.student_id)&&l.owner_id===uid&&personal(l)&&l.source!=='team');
 const active=lessons.filter(l=>!people.get(l.student_id).is_archived);
 const official=l=>!l.is_qa&&!people.get(l.student_id)?.is_qa&&ctx.official?.(l)===true;
 const title=l=>[people.get(l.student_id)?.name||'學生',l.subject||'課程'].join(' · ');
 const date=l=>shortDate(l.lesson_date)+'　'+String(l.start_time||'').slice(0,5)+'–'+String(l.end_time||'').slice(0,5);
 const preference=l=>'route:v1:'+uid+':'+workspace+':'+l.student_id+':'+(l.schedule_id&&l.scheduled_date?l.schedule_id+':'+l.scheduled_date:l.id);
 function read(l){
  try{return routeOf(JSON.parse(localStorage.getItem(preference(l))))}catch{return null}
 }
 let dialog,timer,alive=true,lastStamp;
 const ok=()=>alive&&ctx.valid();
 const close=()=>{if(dialog){dialog.close();dialog.remove();dialog=null}};
 dispose=()=>{alive=false;clearInterval(timer);close();root.replaceChildren();root.hidden=true};
 root.hidden=false;
 function button(parent,label,fn,primary=false){
  const b=el(parent,'button',label,primary?'ld-button ld-main':'ld-button');
  let busy=false;
  b.type='button';b.onclick=async()=>{
   if(!ok()||busy)return;
   busy=true;
   try{await fn()}finally{busy=false}
  };return b;
 }
 function modal(heading,copy){
  close();
  const panel=dialog=el(document.body,'dialog','','ld-modal');
  panel.setAttribute('aria-label',heading);
  const line=el(panel,'div','','ld-line');
  el(line,'h2',heading);button(line,'關閉',close);
  if(copy)el(panel,'p',copy);
  panel.onclose=()=>{if(dialog===panel)close()};
  panel.showModal();return panel;
 }
 function routeForm(l,back){
  const panel=modal('行前與交通設定',title(l)+' ／ '+date(l));
  const form=el(panel,'form'),grid=el(form,'div','','ld-fields');
  const saved=read(l)||{mode:'到府',zone:'',travel:0,early:0,cost:0};
  const field=(name,tag='input')=>el(el(grid,'label',name),tag);
  const mode=field('授課方式','select');
  modes.forEach(m=>mode.add(new Option(m,m)));
  mode.value=saved.mode;
  const zone=field('行政區（選填）');zone.placeholder='例　大安區';zone.maxLength=10;zone.value=saved.zone;
  const numeric=(name,key,max)=>{
   const x=field(name);x.type='number';x.min=0;x.max=max;x.step=1;x.required=true;x.value=saved[key];return x;
  };
  const travel=numeric('單程移動（分）','travel',360),early=numeric('提早抵達（分）','early',120),cost=numeric('來回交通支出（元）','cost',10000);
  const same=el(form,'label','','ld-check');
  const batch=el(same,'input');batch.type='checkbox';
  const related=lessons.filter(r=>r.id!==l.id&&r.student_id===l.student_id&&r.lesson_date.slice(0,7)===l.lesson_date.slice(0,7)&&
   ['lesson','planned'].includes(r.type)&&!read(r));
  same.append('也套用到同一學生 '+l.lesson_date.slice(0,7)+' 其他未設定課程（'+related.length+' 堂）');
  same.hidden=!related.length;
  const preview=el(form,'div','','ld-preview');
  preview.setAttribute('role','status');
  const note=el(form,'p','僅存此瀏覽器。請勿填門牌。以你設定的移動時間估算，沒有即時路況。此處不會更動上課約定或向家庭收費。');
  note.setAttribute('role','status');
  const values=()=>routeOf({mode:mode.value,zone:zone.value,travel:travel.valueAsNumber,early:early.valueAsNumber,cost:cost.valueAsNumber});
  const update=()=>{
   for(const x of [zone,travel,early,cost])x.disabled=mode.value==='遠距自理';
   const route=values();
   const warning=route&&transferNotice(active,l,route);
   const details=route?[departure(l,route),warning].filter(Boolean).join('。'):'';
   preview.hidden=!details;preview.textContent=details;
   preview.className=warning?'ld-preview ld-alert':'ld-preview';
  };
  form.oninput=update;mode.onchange=update;update();
  el(form,'button','儲存行前設定','ld-button ld-main').type='submit';
  form.onsubmit=e=>{
   e.preventDefault();if(!ok())return;
   const route=values();
   if(!route){note.textContent='請確認行政區名稱與交通數字。行政區請以區、鄉、鎮或市結尾，或留白。';return}
   try{
    for(const row of batch.checked?[l,...related.filter(r=>!read(r))]:[l])localStorage.setItem(preference(row),JSON.stringify(route));
   }catch{note.textContent='此瀏覽器無法儲存全部設定，請檢查儲存空間。';return}
   close();paint();back?.();
  };
 }
 function center(l){
  const done=l.type==='lesson',person=people.get(l.student_id);
  const panel=modal(title(l),date(l)+(done?' · 已完成':' · 預定課程'));
  const route=read(l);
  const leaving=departure(l,route),warning=transferNotice(active,l,route);
  if(leaving)el(panel,'p',leaving,'ld-preview');
  if(warning)el(panel,'p',warning,'ld-alert');
  const last=lessons.filter(row=>row.student_id===l.student_id&&row.subject===l.subject&&row.type==='lesson'&&
   (row.lesson_date+row.start_time)<(l.lesson_date+l.start_time)&&row.lesson_content)
   .sort((a,b)=>(b.lesson_date+b.start_time).localeCompare(a.lesson_date+a.start_time))[0];
  if(last)el(panel,'p','上次進度　'+last.lesson_content,'ld-note');
  const group=text=>{el(panel,'h3',text);return el(panel,'div','','ld-buttons')};
  const jump=(parent,label,fn,primary)=>button(parent,label,()=>{close();return fn()},primary);
  const before=group('行前準備');
  button(before,'行前與交通',()=>routeForm(l,()=>center(l)));
  if(!done&&!l.virtual_occurrence)jump(before,'核對上課約定',()=>ctx.visitDesk(false,l.id));
  if(l.virtual_occurrence)el(panel,'p','固定課程的地點與交通費請先與家庭另行約定。');
  const during=group('課堂工具');
  if(!done&&ends(l)>Date.now())jump(during,'開啟簽到',()=>ctx.openClassroom(null,l.id));
  jump(during,'查看教材',()=>ctx.openMaterials(l.student_id));
  const after=group('課後與續課');
  if(!done&&!person.is_archived&&ctx.afterClass)jump(after,'課後速記',()=>ctx.afterClass(l.id),true);
  jump(after,done?'查看或補寫紀錄':'完成上課與回饋',()=>ctx.openLessonPopup(l.id),done||!ctx.afterClass);
  if(done&&(official(l)||ctx.showQA))jump(after,'核對當日收款',()=>ctx.openPeriodModal(l.student_id,l.lesson_date,l.lesson_date,true));
  if(!person.is_archived){
   jump(after,'續排下一堂',()=>ctx.openRecord(null,l.student_id));
   jump(after,'學生與邀請',()=>ctx.openStudentManager(l.student_id));
  }
  if(!done)el(panel,'p','完成上課後即可核對收款。每個步驟都需另行確認。');
 }
 function report(month=taipei(Date.now()).slice(0,7)){
  const panel=modal('有效時薪月報','依個人已完成課程試算，排除測試資料。這裡採應收課費，核對實收款請到收款頁。');
  const select=el(el(panel,'label','統計月份'),'select');
  const rows=lessons.filter(l=>l.type==='lesson'&&official(l));
  const months=[...new Set([month,...rows.map(l=>l.lesson_date.slice(0,7))])].sort().reverse();
  months.forEach(v=>select.add(new Option(v,v)));select.value=month;
  select.onchange=()=>{if(ok())report(select.value)};
  const r=monthFigures(rows,month,read);
  const preview=el(panel,'div','','ld-preview');
  el(preview,'span','扣除交通支出後的有效時薪');
  el(preview,'strong',r.rate===null?'暫無估算':money(r.rate)+' ／ 小時');
  const field=(label,value)=>{const item=el(panel,'div','','ld-stat');el(item,'span',label);el(item,'b',value)};
  field('授課 '+r.count+' 堂',r.hours+' 小時');
  field('課費 ＋ 納入交通費',money(r.tuition)+' ＋ '+money(r.fees));
  field('來回移動與提早抵達',r.commute+' 分');
  field('交通支出',money(r.cost));
  if(r.rate!==null)field('扣除交通支出後',money(r.net));
  el(panel,'p','將課費及交通費扣除支出，再除以授課、往返和提早抵達時間。依實際上下課時間計算，舊紀錄缺少起訖時採計費時數。');
  if(!r.count&&!r.invalid)el(panel,'p','本月尚無已完成的正式課程。');
  if(r.invalid)el(panel,'p',r.invalid+' 堂課缺少有效時數或金額，請先核對課程紀錄。');
  if(r.missing)el(panel,'p','尚有 '+r.missing+' 堂未設定交通。補齊後才顯示時薪與開放匯出。');
  const actions=el(panel,'div','','ld-buttons');
  if(ctx.openBilling)button(actions,'核對當月收款',()=>{close();ctx.openBilling(month)});
  if(r.rate!==null)button(actions,'匯出月報 CSV（無姓名）',()=>{
   const url=URL.createObjectURL(new Blob([numericCSV(r)],{type:'text/csv;charset=utf-8'}));
   const a=el(panel,'a');a.download='teaching-'+month+'.csv';a.href=url;a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  },true);
  for(const l of rows.filter(l=>l.lesson_date.slice(0,7)===month).sort((a,b)=>starts(a)-starts(b))){
   const line=el(panel,'div','','ld-stat');el(line,'span',date(l)+' '+title(l));
   button(line,read(l)?'修改交通':'補交通',()=>routeForm(l,()=>report(month)));
  }
 }
 function paint(checkOnly=false){
  if(!ok())return;
  const now=Date.now();
  const {future,late,done,today,count,closing,focus,stage,next}=deskPlan(active,now);
  const month=today.slice(0,7);
  const route=focus&&read(focus),leaving=focus&&departure(focus,route,now);
  const upcoming=stage==='upcoming'
   ?(future[1]?.lesson_date===today?future[1]:null)
   :next;
  const nextRoute=upcoming&&read(upcoming);
  const nextLeave=upcoming&&departure(upcoming,nextRoute,now);
  const ready=stage==='live'||(stage==='upcoming'&&starts(focus)-now<=15*min);
  const stamp=JSON.stringify([today,stage,focus?.id,route,leaving,ready,upcoming?.id,nextRoute,nextLeave,late.length]);
  if(checkOnly&&stamp===lastStamp)return;
  lastStamp=stamp;
  const previous=document.activeElement;
  const focused=previous&&root.contains(previous)?previous.textContent:null;
  root.replaceChildren();
  const lead=el(root,'div','','ld-lead');
  const live=el(lead,'span','','ld-eyebrow');live.setAttribute('aria-live','polite');
  if(focus){
   const finish=stage==='recent'||stage==='late';
   const label={done:'最近完成',late:'待補登',recent:'剛下課 · 待補登',live:'上課中',upcoming:ready?'即將上課':'下一堂課'}[stage];
   live.textContent=label+'　／　今天共 '+count+' 堂';
   const time=String(focus.start_time||'').slice(0,5)+'–'+String(focus.end_time||'').slice(0,5);
   el(lead,'h2',focus.lesson_date===today?time:date(focus));
   el(lead,'strong',title(focus));
   const hint=finish?'核對實際上下課時間，記下這堂課的學習重點。':
    stage==='done'?'課程已完成，可補寫回饋或安排下次上課。':
    route?[route.mode,route.zone,leaving].filter(Boolean).join(' · '):
    ready?'查看簽到狀態或從課程中心開啟教材。':'設定單程交通與提早抵達時間，查看建議出發時間。';
   el(lead,'p',hint).setAttribute('role','status');
   const warning=!finish&&transferNotice(active,focus,route);
   if(warning)el(lead,'p',warning,'ld-alert');
   const actions=el(lead,'div','','ld-buttons');
   if(ctx.afterClass&&(finish||stage==='live'))button(actions,'課後速記',()=>ctx.afterClass(focus.id),true);
   else if(finish)button(actions,'完成上課與回饋',()=>ctx.openLessonPopup(focus.id),true);
   if(ready)button(actions,'開啟簽到',()=>ctx.openClassroom(null,focus.id),true);
   button(actions,'進入課程中心',()=>center(focus),!ready&&!finish);
   if(!ready&&!finish)button(actions,stage==='done'?'交通紀錄':'行前設定',()=>routeForm(focus));
  }else{
   live.textContent='個人教室';
   if(ctx.onboarding){
    el(lead,'h2','還在接洽學生？');
    el(lead,'p','先記下試教時間、交通費和上課約定。');
    button(el(lead,'div','','ld-buttons'),'安排一堂試教',()=>ctx.visitDesk(true),false);
   }else{
    el(lead,'h2','準備第一堂課');
    el(lead,'p','從排課開始。還在接洽的學生，可以先記錄試教進度。');
    const actions=el(lead,'div','','ld-buttons');
    if(ctx.schedule)button(actions,'安排第一堂課',ctx.schedule,true);
    button(actions,'安排一堂試教',()=>ctx.visitDesk(true),!ctx.schedule);
   }
  }
  const side=el(root,'div','','ld-side');
  if(upcoming){
   el(side,'h3',(stage==='upcoming'?'接著上課':'下一堂')+'　'+date(upcoming));
   const note=transferNotice(active,upcoming,nextRoute);
   el(side,'p',title(upcoming)+(nextLeave?' · '+nextLeave:''));
   if(note)el(side,'p',note,'ld-alert');
  }else el(side,'h3',closing?'月底對帳與行程':'行程與收款');
  const actions=el(side,'div','','ld-buttons');
  if(upcoming)button(actions,stage==='upcoming'?'查看接續課程':'查看下一堂',()=>center(upcoming));
  const overdue=late.filter(l=>l!==focus);
  if(overdue.length)button(actions,'待補登 '+overdue.length+' 堂',()=>{
   const p=modal('待補登課程','請先核對是否如期上課。未上課的時段可另行改期或請假。');
   for(const l of overdue){
    const line=el(p,'div','','ld-stat');el(line,'span',date(l)+' '+title(l));
    button(line,'補登',()=>{close();ctx.openLessonPopup(l.id)});
   }
  });
  if(ctx.openBilling)button(actions,closing?'月底對帳':'查看收款',()=>ctx.openBilling(month));
  button(actions,'有效時薪月報',()=>report());
  const tools=el(side,'details','','ld-tools');
  el(tools,'summary','更多行程工具');
  const extra=el(tools,'div','','ld-buttons');
  if(done.length&&done[0]!==focus)button(extra,'最近一堂',()=>center(done[0]));
  button(extra,'行程試算',()=>ctx.travelPlanner());
  if(ctx.training)button(extra,'招生與試教',ctx.training);
  if(future.length)button(extra,'預排課程',()=>{
   const p=modal('預排課程','檢查個人課表，選一堂課查看進度、教材與建議出發時間。');
   for(const l of future){
    const line=el(p,'div','','ld-stat');
    const description=el(line,'div',date(l)+' '+title(l));
    const route=read(l),warning=transferNotice(active,l,route);
    if(warning)el(description,'p',warning,'ld-alert');
    button(line,'開啟',()=>center(l));
   }
  });
  if(focused){
   const target=[...root.querySelectorAll('button,summary')].find(b=>b.textContent===focused);
   if(target?.closest('details'))tools.open=true;
   target?.focus({preventScroll:true});
  }
 }
 paint();
 timer=setInterval(()=>{if(!alive)return;if(!ok()){dispose?.();return}if(!document.hidden)paint(true)},30000);
}
