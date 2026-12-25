// The personal desk only receives already-authorised, visible records.
// Route preferences are local to this browser. No student names, addresses or
// lesson content go into preferences or the numeric summary download.
const min=60000;
const taipei=t=>new Date(t+480*min).toISOString();
const when=(row,field)=>/^([01]\d|2[0-3]):[0-5]\d/.test(row[field]||'')
 ?Date.parse(row.lesson_date+'T'+row[field].slice(0,5)+':00+08:00'):NaN;
const shortDate=iso=>iso.slice(5,10).replace('-','/');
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
 late.reverse();
 const done=lessons.filter(l=>l.type==='lesson').sort((a,b)=>
  (b.lesson_date+b.start_time).localeCompare(a.lesson_date+a.start_time));
 return {future,late,done};
}
export function monthFigures(lessons,month,readRoute){
 const report={month,count:0,missing:0,invalid:0,tuition:0,fees:0,cost:0,hours:0,commute:0,net:0,rate:null};
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('請選擇月份');
 for(const row of lessons){
  if(row.type!=='lesson'||row.source==='team'||row.is_qa||row.lesson_date?.slice(0,7)!==month)continue;
  const hours=Number(row.actual_hours??row.hours),gross=Number(row.total_amount),fee=Number(row.visit_fee??0);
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
  b.type='button';b.onclick=()=>{if(ok())fn()};return b;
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
  const note=el(form,'p','僅存此瀏覽器。請勿填門牌。供行前提醒及時薪估算，不會更動上課約定或向家庭收費。');
  note.setAttribute('role','status');
  const update=()=>{for(const x of [zone,travel,early,cost])x.disabled=mode.value==='遠距自理'};
  mode.onchange=update;update();
  el(form,'button','儲存行前設定','ld-button ld-main').type='submit';
  form.onsubmit=e=>{
   e.preventDefault();if(!ok())return;
   const route=routeOf({mode:mode.value,zone:zone.value,travel:travel.valueAsNumber,early:early.valueAsNumber,cost:cost.valueAsNumber});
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
  const last=lessons.filter(row=>row.student_id===l.student_id&&row.subject===l.subject&&row.type==='lesson'&&
   (row.lesson_date+row.start_time)<(l.lesson_date+l.start_time)&&row.lesson_content)
   .sort((a,b)=>(b.lesson_date+b.start_time).localeCompare(a.lesson_date+a.start_time))[0];
  if(last)el(panel,'p','上次進度　'+last.lesson_content,'ld-note');
  const group=text=>{el(panel,'h3',text);return el(panel,'div','','ld-buttons')};
  const jump=(parent,label,fn,primary)=>button(parent,label,()=>{close();fn()},primary);
  const before=group('行前準備');
  button(before,'行前與交通',()=>routeForm(l,()=>center(l)));
  if(!done&&!l.virtual_occurrence)jump(before,'核對上課約定',()=>ctx.visitDesk(false,l.id));
  if(l.virtual_occurrence)el(panel,'p','固定課程的地點與交通費請先與家庭另行約定。');
  const during=group('課堂工具');
  if(!done)jump(during,'開啟簽到',()=>ctx.openClassroom(null,l.id));
  jump(during,'查看教材',()=>ctx.openMaterials(l.student_id));
  const after=group('課後與續課');
  jump(after,done?'查看或補寫紀錄':'完成上課與回饋',()=>ctx.openLessonPopup(l.id),true);
  if(done&&(official(l)||ctx.showQA))jump(after,'核對當日收款',()=>ctx.openPeriodModal(l.student_id,l.lesson_date,l.lesson_date,true));
  if(!person.is_archived){
   jump(after,'續排下一堂',()=>ctx.openRecord(null,l.student_id));
   jump(after,'學生與邀請',()=>ctx.openStudentManager(l.student_id));
  }
  if(!done)el(panel,'p','完成上課後即可核對收款。每個步驟都需另行確認。');
 }
 function report(month=taipei(Date.now()).slice(0,7)){
  const panel=modal('有效時薪月報','依已載入的個人已完成課程試算，排除測試資料。採課程金額，不等於實收或稅後所得。');
  const select=el(el(panel,'label','統計月份'),'select');
  const rows=lessons.filter(l=>l.type==='lesson'&&official(l));
  const months=[...new Set([month,...rows.map(l=>l.lesson_date.slice(0,7))])].sort().reverse();
  months.forEach(v=>select.add(new Option(v,v)));select.value=month;
  select.onchange=()=>{if(ok())report(select.value)};
  const r=monthFigures(rows,month,read);
  const field=(label,value)=>{const item=el(panel,'div','','ld-stat');el(item,'span',label);el(item,'b',value)};
  field('授課 '+r.count+' 堂',r.hours+' 小時');
  field('課費 ＋ 納入交通費',money(r.tuition)+' ＋ '+money(r.fees));
  field('來回移動與提早抵達',r.commute+' 分');
  field('交通支出',money(r.cost));
  field('每小時有效收入',r.rate===null?'—':money(r.rate));
  el(panel,'p','（課費 ＋ 已納入交通費 − 交通支出）÷（授課時間 ＋ 來回移動與提早抵達時間）。');
  if(!r.count&&!r.invalid)el(panel,'p','本月尚無已完成的正式課程。');
  if(r.invalid)el(panel,'p',r.invalid+' 堂課缺少有效時數或金額，請先核對課程紀錄。');
  if(r.missing)el(panel,'p','尚有 '+r.missing+' 堂未設定交通。補齊後才顯示時薪與開放匯出。');
  if(r.rate!==null)button(panel,'匯出月報 CSV（無姓名）',()=>{
   const url=URL.createObjectURL(new Blob([numericCSV(r)],{type:'text/csv;charset=utf-8'}));
   const a=el(panel,'a');a.download='teaching-'+month+'.csv';a.href=url;a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  },true);
  for(const l of rows.filter(l=>l.lesson_date.slice(0,7)===month)){
   const line=el(panel,'div','','ld-stat');el(line,'span',date(l)+' '+title(l));
   button(line,read(l)?'修改交通':'補交通',()=>routeForm(l,()=>report(month)));
  }
 }
 function paint(checkOnly=false){
  if(!ok())return;
  const {future,late,done}=dailyDesk(lessons.filter(l=>!people.get(l.student_id).is_archived));
  const focus=future[0]||late[0]||done[0];
  const route=focus&&read(focus),leaving=focus&&departure(focus,route);
  const stamp=JSON.stringify([focus?.id,route,leaving,late.length,focus&&when(focus,'start_time')<=Date.now()]);
  if(checkOnly&&stamp===lastStamp)return;
  lastStamp=stamp;
  root.replaceChildren();
  const lead=el(root,'div','','ld-lead');
  const live=el(lead,'span','','ld-eyebrow');live.setAttribute('aria-live','polite');
  if(focus){
   live.textContent=focus===done[0]?'最近完成':focus===late[0]?'待補登':when(focus,'start_time')<=Date.now()?'上課時段':'下一堂課';
   el(lead,'h2',date(focus));
   el(lead,'strong',title(focus));
   const alert=el(lead,'p',route?[route.mode,route.zone,leaving].filter(Boolean).join(' · '):
    (focus===future[0]?'設定交通時間，這裡會顯示建議出發時間。':'補上交通時間與支出，就能估算有效時薪。'));
   alert.setAttribute('role','status');
   const actions=el(lead,'div','','ld-buttons');
   button(actions,'進入課程中心',()=>center(focus),true);
   button(actions,focus===future[0]?'行前設定':'交通紀錄',()=>routeForm(focus));
  }else{
   live.textContent='個人教室';el(lead,'h2','準備第一堂課');
   el(lead,'p','從排課開始。還在接洽的學生，可以先記錄試教進度。');
   button(lead,'安排一堂試教',()=>ctx.visitDesk(true),true);
  }
  const side=el(root,'div','','ld-side');el(side,'h3','教學與經營');
  const actions=el(side,'div','','ld-buttons');
  if(done.length&&done[0]!==focus)button(actions,'最近一堂',()=>center(done[0]));
  if(late.length&&late[0]!==focus)button(actions,'補登課程（'+late.length+'）',()=>center(late[0]));
  if(focus)button(actions,'試教與轉正',()=>ctx.visitDesk(true));
  button(actions,'有效時薪月報',()=>report());
  button(actions,'行程試算',()=>ctx.travelPlanner());
  if(future.length>1)button(actions,'其他預排課',()=>{
   const p=modal('其他預排課','選一堂課查看進度、教材與出發時間。');
   for(const l of future.slice(1)){
    const line=el(p,'div','','ld-stat');el(line,'span',date(l)+' '+title(l));button(line,'開啟',()=>center(l));
   }
  });
 }
 paint();
 timer=setInterval(()=>{if(!alive)return;if(!ok()){dispose?.();return}if(!document.hidden&&!root.contains(document.activeElement))paint(true)},30000);
}
