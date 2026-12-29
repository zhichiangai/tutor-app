import { actualDefaults, durationHours, validateActual } from './lesson-actual.js';
import { overlaps } from './role-journey.js';

const minute=(day,time)=>Date.parse(day+'T'+time.slice(0,5)+':00+08:00');
const cents=n=>Math.round(Number(n)*100);
const tuitionFor=(hours,rate)=>Math.round(cents(hours)*cents(rate)/100)/100;
const dayOf=ms=>new Date(ms+28800000).toISOString().slice(0,10);
const money=value=>'NT$ '+Number(value).toLocaleString('zh-TW',{maximumFractionDigits:2});
const labelDate=(day,time)=>day.slice(5).replace('-','/')+' '+time.slice(0,5);
const samePerson=(a,b)=>a.student_id===b.student_id&&a.owner_id===b.owner_id&&b.source!=='team';
export function nextClass(rows,current,now){
 return rows.filter(r=>r.type==='planned'&&r.id!==current.id&&samePerson(current,r)&&r.subject===current.subject&&
  minute(r.lesson_date,r.start_time)>=Math.max(now,minute(current.lesson_date,current.end_time)))
  .sort((a,b)=>minute(a.lesson_date,a.start_time)-minute(b.lesson_date,b.start_time))[0];
}
export function afterClassPlan(row,person,input,calendar,now=Date.now()){
 if(!row?.owner_id||row.type!=='planned'||row.source==='team'||person?.is_archived||
    person?.teacher_id!==row.owner_id||person.id!==row.student_id)throw Error('課程或學生狀態已變更，請更新課表。');
 const actual=validateActual(input.start,input.end,input.hours);
 const rate=Number(row.hourly_rate),fare=Number(row.visit_fee??0);
 if(row.hourly_rate==null||![rate,fare].every(x=>Number.isFinite(x)&&x>=0))throw Error('費率資料不完整，請先核對原課程。');
 const tuition=tuitionFor(actual.hours,rate);
 const patch={...actual,type:'lesson',lesson_content:input.note.trim(),total_amount:(cents(tuition)+cents(fare))/100};
 const plan={patch,tuition,fare,early:Math.max(minute(row.lesson_date,row.end_time),minute(row.lesson_date,input.end))>now};
 if(input.title.trim()){
  const due=Date.parse(input.deadline+':00+08:00');
  if(!Number.isFinite(due)||due<=now||due>now+730*86400000)throw Error('請選擇未來兩年內的作業期限。');
  plan.task={sid:person.id,label:input.title.trim(),details:input.details.trim(),deadline:new Date(due).toISOString()};
 }else if(input.details.trim())throw Error('有填作業說明，請一併填寫作業名稱。');
 if(input.schedule){
  const hours=durationHours(input.from,input.to);
  const at=minute(input.day,input.from);
  if(!hours||!Number.isFinite(at)||at<=now||at<minute(row.lesson_date,input.end))throw Error('下次上課請選擇本堂結束後的未來時段。');
  const futureRate=Number(input.rate??rate);
  if((rate===0&&input.rate==null)||String(input.rate??rate).trim()===''||!Number.isFinite(futureRate)||futureRate<0||futureRate>999999||cents(futureRate)/100!==futureRate)
   throw Error('請確認下堂鐘點費，免費課請填 0。');
  const next={student_id:person.id,owner_id:person.teacher_id,student:person.name,subject:row.subject,
   lesson_date:input.day,start_time:input.from,end_time:input.to,hours,hourly_rate:futureRate,
   total_amount:tuitionFor(hours,futureRate),type:'planned',status:'未付款',time_accuracy:'recorded'};
  if(nextClass(calendar,row,now))throw Error('已有下一堂同科課程。請取消續排並更新課表。');
  if(overlaps(calendar,next).length)throw Error('下次時段已經有課，請改時間或取消續排。');
  plan.next=next;
 }
 return plan;
}

// A lesson is the only mandatory write. Never replay it after a partial success.
// Extra writes run independently; each reports its own outcome on the receipt.
export async function applyAfterClass(db,row,person,plan,valid){
 if(!valid())throw Error('身分已變更。');
 let result;
 if(row.virtual_occurrence){
  const {owner_id,student_id,subject,schedule_id,scheduled_date,lesson_date,start_time,end_time,hourly_rate}=row;
  result=await db.from('lesson_records').insert({owner_id,student_id,student:person.name,subject,schedule_id,scheduled_date,
   lesson_date,start_time,end_time,hourly_rate,remarks:row.remarks||'',status:'未付款',...plan.patch}).select('id,total_amount').single();
 }else{
  if(!row.updated_at)throw Error('缺少版本，請從課表重新開啟。');
  result=await db.from('lesson_records').update(plan.patch).eq('id',row.id).eq('owner_id',row.owner_id)
   .eq('student_id',row.student_id).eq('type','planned').eq('updated_at',row.updated_at).select('id,total_amount').single();
 }
 if(result.error||!result.data?.id)throw Error('無法確認完課結果，請重新讀取課表，避免重複送出。');
 const receipt={id:result.data.id,amount:result.data.total_amount};
 if(plan.task&&valid()){
  try{
   const r=await db.rpc('assign_homework',plan.task);
   receipt.task=!r.error&&!!r.data;
  }catch{receipt.task=false}
 }
 if(plan.next&&valid()){
  try{
   const r=await db.from('lesson_records').insert(plan.next).select('id').single();
   receipt.next=!r.error&&!!r.data?.id;
  }catch{receipt.next=false}
 }
 return receipt;
}

export function openAfterClass(ctx){
 const {row,person,db,valid,calendar,refresh,render,receive}=ctx;
 if(!valid()||document.getElementById('after-class'))return;
 const dialog=document.createElement('dialog');
 dialog.id='after-class';
 dialog.setAttribute('aria-labelledby','ac-title');
 dialog.innerHTML=`
  <form class="ac-form">
   <header><div><small>教學紀錄　／　課後速記</small><h2 id="ac-title"></h2></div>
    <button type="button" class="ac-close" aria-label="關閉課後速記">×</button></header>
   <div class="ac-body">
    <details class="ac-time"><summary><span>實際時間 <b></b></span><span>調整</span></summary>
     <div class="ac-times"><label>開始<input type="time" name="start" required></label>
      <label>結束<input type="time" name="end" required></label></div>
     <label>計費時數<input type="number" min="0.01" max="16" step=".01" required name="hours" inputmode="decimal"></label>
     <small>修改起訖時間會重新計算時數，也可手動調整。</small>
    </details>
    <p class="ac-pass" hidden></p>
    <section><label>這堂課學了什麼？<textarea name="note" rows="2" maxlength="2000" placeholder="學習重點，學生和家長可查看"></textarea></label>
     <div class="ac-chips" data-for="note"><button type="button">觀念複習</button><button type="button">題型練習</button><button type="button">訂正錯題</button></div>
    </section>
    <section><label>回家作業 <small>選填</small><input name="task" maxlength="90" placeholder="填寫名稱才會指派"></label>
     <div class="ac-chips" data-for="task"><button type="button">複習本堂重點</button><button type="button">完成課堂練習</button></div>
     <div class="ac-task" hidden><label>截止時間（台灣）<input name="deadline" type="datetime-local"></label>
      <details><summary>補充作業說明</summary><textarea aria-label="作業說明" name="details" rows="2" maxlength="800"></textarea></details>
     </div>
    </section>
    <section class="ac-again">
     <strong>下一堂課</strong>
     <p class="ac-existing" hidden></p>
     <label class="ac-choice"><input type="checkbox" name="schedule">續排下週同時段</label>
     <div class="ac-when" hidden><label>下次日期<input type="date" name="day"></label>
      <div class="ac-times"><label>下次開始<input type="time" name="from"></label><label>下次結束<input type="time" name="to"></label></div>
      <label>下堂鐘點費（NT$）<input type="number" name="rate" min="0" step=".01" inputmode="decimal" placeholder="免費請填 0"></label>
      <small>單堂預排，不沿用套票及交通費。</small></div>
    </section>
   </div>
   <footer><p class="ac-fees"></p><p class="ac-msg" role="status"></p>
    <button class="ac-submit" type="submit">確認完課</button><small>只記錄應收，未登記收款，不會扣款</small></footer>
  </form>`;
 document.body.append(dialog);
 const get=s=>dialog.querySelector(s),form=get('form'),fields=form.elements;
 const field=name=>fields.namedItem(name),submit=get('.ac-submit'),message=get('.ac-msg');
 const now=Date.now(),d=actualDefaults(row);
 const next=nextClass(calendar(),row,now);
 const week=7*86400000;
 const base=minute(row.lesson_date,row.start_time);
 const day=dayOf(base+Math.max(1,Math.floor((now-base)/week)+1)*week);
 const values={start:d.actualStart,end:d.actualEnd,hours:d.actualHours,note:row.lesson_content||'',
  day,from:d.scheduledStart,to:d.scheduledEnd,rate:Number(row.hourly_rate)||'',deadline:next?next.lesson_date+'T'+next.start_time.slice(0,5):day+'T'+d.scheduledStart};
 for(const [k,v] of Object.entries(values))field(k).value=v;
 get('h2').textContent=person.name+' · '+row.subject;
 if(next){
  get('.ac-choice').hidden=true;
  const label=get('.ac-existing');label.hidden=false;
  label.textContent='已排定 '+labelDate(next.lesson_date,next.start_time)+'，保留原安排。';
 }else if(day!==dayOf(base+week))get('.ac-choice').lastChild.textContent='續排下一個同星期時段';
 if(Number(row.hourly_rate)===0){
  const hint=get('.ac-pass');hint.hidden=false;
  hint.textContent='本堂鐘點費為 0。若已預約套票，完課會扣除一堂。';
  if(!row.virtual_occurrence)Promise.resolve(db.rpc('lesson_passes',{mode:'teacher'})).then(({data,error})=>{
   if(!error&&Array.isArray(data)&&valid()&&dialog.open){
    const reserved=data.some(p=>p.student_id===person.id&&p.entries?.some(x=>x.lesson===row.id&&!x.used));
    if(reserved)hint.textContent='本堂已預約套票，確認完課會扣除一堂。';
   }
  }).catch(()=>{});
 }
 const read=()=>({...Object.fromEntries(new FormData(form)),title:field('task').value,schedule:field('schedule').checked,
  ...Object.fromEntries(['day','from','to','rate'].map(k=>[k,field(k).value]))});
 let busy=false;
 function preview(event){
  if(event&&['start','end'].includes(event.target.name))field('hours').value=durationHours(field('start').value,field('end').value)??'';
  const input=read();
  get('.ac-time b').textContent=labelDate(row.lesson_date,input.start)+'–'+input.end;
  get('.ac-task').hidden=!input.title.trim()&&!input.details.trim();
  get('.ac-when').hidden=!input.schedule;
  for(const field of dialog.querySelectorAll('.ac-when input'))field.disabled=!input.schedule;
  try{
   const plan=afterClassPlan(row,person,input,calendar(input.day));
   get('.ac-fees').textContent=input.hours+' 小時 × '+money(row.hourly_rate)+(plan.fare?' ＋ 交通費 '+money(plan.fare):'');
   submit.textContent='確認完課 · 應收 '+money(plan.patch.total_amount);
   message.textContent='';submit.disabled=false;
  }catch(e){message.textContent=e.message;get('.ac-fees').textContent='';submit.textContent='請先確認資料';submit.disabled=true}
 }
 form.oninput=preview;
 for(const b of dialog.querySelectorAll('.ac-chips button'))b.onclick=()=>{
  const f=field(b.parentNode.dataset.for);
  if(!f.value.includes(b.textContent))f.value=[f.value.trim(),b.textContent].filter(Boolean).join('、').slice(0,f.maxLength);
  preview();
 };
 get('.ac-close').onclick=()=>{if(!busy)dialog.close()};
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 dialog.onclose=()=>dialog.remove();
 function receipt(result,plan,synced){
  form.oninput=null;
  form.replaceChildren();
  const add=(tag,text,cls='')=>{
   const el=document.createElement(tag);el.textContent=text;el.className=cls;form.append(el);return el;
  };
  form.className='ac-receipt';
  add('small','課後速記　／　'+person.name);
  const partial=!synced||result.task===false||result.next===false;
  add('h2',partial?'已完課，請核對下列項目':'這堂課已記好','').id='ac-title';
  add('strong','本堂應收 '+money(result.amount));
  add('p','✓ 已完成上課'+(plan.patch.lesson_content?'，已記錄學習重點':'')+'。尚未登記收款。');
  if(plan.task)add('p',result.task?'✓ 已指派作業 · '+plan.task.label:'請查看作業清單，確認是否已指派「'+plan.task.label+'」再補登。',result.task?'':'ac-warn');
  if(plan.next)add('p',result.next?'✓ 已排課 · '+labelDate(plan.next.lesson_date,plan.next.start_time):'請核對課表，確認是否已排入 '+labelDate(plan.next.lesson_date,plan.next.start_time)+' 再補排。',result.next?'':'ac-warn');
  if(result.task===false)add('p','期限 '+new Date(plan.task.deadline).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+'　'+plan.task.details);
  if(result.next===false)add('p','預排 '+plan.next.lesson_date+' '+plan.next.start_time+'–'+plan.next.end_time+'　時薪 '+money(plan.next.hourly_rate));
  const kept=synced&&nextClass(calendar(),row,Date.now());
  if(kept&&!plan.next)add('p','✓ 下次上課 · '+labelDate(kept.lesson_date,kept.start_time));
  if(!synced)add('p','畫面尚未同步，請重新整理後核對。','ac-warn');
  const done=add('button','完成','ac-submit');done.type='button';done.onclick=()=>dialog.close();
  if(synced&&Number(result.amount)>0&&ctx.canReceive(result.id)){
   const pay=add('button','另開當日收款明細','ac-secondary');pay.type='button';
   pay.onclick=()=>{dialog.close();if(valid())receive()};
  }
  dialog.scrollTop=0;done.focus();
 }
 form.onsubmit=async ev=>{
  ev.preventDefault();
  if(busy||!valid())return;
  const input=read();
  let plan;
  try{plan=afterClassPlan(row,person,input,calendar(input.day))}catch(err){message.textContent=err.message;return}
  if(plan.early&&!confirm('還沒到下課時間。確認已經上完課，並記錄應收 '+money(plan.patch.total_amount)+'？'))return;
  busy=true;
  const controls=[...form.querySelectorAll('input,textarea,button')];
  controls.forEach(el=>el.disabled=true);
  message.textContent='核對課表中…';
  let started=false;
  try{
   try{await Promise.all([refresh(),input.schedule?ctx.syncTeam(input.day):null])}
   catch{throw Error(input.schedule?'無法核對續排時段，請稍後再試或先取消續排。':'無法核對課表。')}
   if(!valid())return;
   const fresh=ctx.current();
   if(!fresh||fresh.type!=='planned'||fresh.updated_at!==row.updated_at||fresh.student_id!==row.student_id||
    fresh.lesson_date!==row.lesson_date||fresh.start_time!==row.start_time||fresh.end_time!==row.end_time||
    fresh.hourly_rate!==row.hourly_rate||fresh.visit_fee!==row.visit_fee||fresh.subject!==row.subject){
    render();throw Error('課程已變更，請關閉後重新選課。');
   }
   plan=afterClassPlan(fresh,ctx.student(),input,calendar(input.day));
   started=true;message.textContent='儲存課後紀錄中…';
   const result=await applyAfterClass(db,fresh,person,plan,valid);
   if(!valid())return;
   let synced=true;
   try{await refresh();if(valid())render()}catch{synced=false}
   if(valid())receipt(result,plan,synced);
  }catch(e){
   if(valid()){
    controls.forEach(el=>el.disabled=false);
    if(started){
     form.oninput=null;submit.disabled=true;
     for(const el of controls)if(el!==get('.ac-close'))el.disabled=true;
     message.textContent='無法確認完課結果，請關閉並重新整理課表後核對。未繼續指派作業或排課。';
    }else message.textContent=/^(無法核對續排|已有下一堂|下次時段|課程已變更|課程或學生|請選擇未來)/.test(e.message)?e.message:'無法核對課表，尚未送出，請稍後再試。';
   }
  }finally{busy=false;if(!valid())dialog.close()}
 };
 preview();
 dialog.showModal();
 get('.ac-close').focus({preventScroll:true});
}
