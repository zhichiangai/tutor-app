// Private introductions. All participant, time and contact decisions are enforced by trial_desk.
const phases={ask:'詢問中',offer:'挑選時間',pick:'最後確認',booked:'已約好',expired:'邀約已到期',cancel:'已取消',done:'試教完成',absent:'未到場',closed:'暫不合作',enroll:'正式邀請',agreed:'已同意合作',joined:'已轉正式'};
const zone='Asia/Taipei';
const stamp=t=>t?new Intl.DateTimeFormat('zh-TW',{timeZone:zone,month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):'';
const toLocal=t=>new Date(Date.parse(t)+28800000).toISOString().slice(0,16);
const finished=phase=>['expired','joined','cancel','decline','absent','closed'].includes(phase);
const visibleContact=r=>!!(r?.contact?.details||r?.exchange?.details);
const audience=r=>JSON.stringify([r.role,r.staffId,r.staffName,r.assigned]);
const pollingKeys=new Set(['version','cursor','historyBefore','posts','delta','more','unread','changed','hasReply']);
// Only retain the live controls when their permissions and displayed values still match.
function sameContext(room,change){
 for(const key of new Set([...Object.keys(room),...Object.keys(change)])){
  if(!pollingKeys.has(key)&&JSON.stringify(room[key])!==JSON.stringify(change[key]))return false;
 }
 return true;
}
const roomLink=/^room:([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i;
function addMessage(posts,m,before=null){
 const msg=document.createElement('div');
 msg.className=m.kind==='message'?m.mine?'pt-mine':'pt-theirs':'pt-event';
 msg.textContent=m.text;
 const time=el(msg,'small',(m.mine?'我 · ':'')+stamp(m.at));
 if(m.kind!=='message')time.className='pt-event-time';
 if(before)posts.insertBefore(msg,before);else posts.append(msg);
}
export function nextTrial(r){
 if(r.blocked)return '已停止聯絡';
 if(!r.connected&&['ask','offer'].includes(r.phase))return '等對方加入';
 if(r.phase==='offer')return r.offered?'等對方選時間':r.boss||r.family?'請選擇時段':'等待雙方確認';
 if(r.phase==='pick')return r.offered?'請確認時間':'等待對方確認';
 if(r.phase==='enroll')return r.family?'請確認上課條件':'等家長回覆';
 if(r.phase==='agreed'&&r.boss)return '確認學生名額';
 return phases[r.phase]||'請重新整理';
}
export function calendarTrials(data){
 return [...(data.rooms||[]),...(data.following||[])].filter(x=>x.booked||x.when).filter(x=>['booked','pick','offer'].includes(x.phase||x.status)).map(x=>{
 const t=x.booked||x.when,a=toLocal(t),b=toLocal(new Date(Date.parse(t)+(x.minutes||60)*60000).toISOString());
 return {trial:true,id:'trial-'+x.id,type:'planned',lesson_date:a.slice(0,10),start_time:a.slice(11),end_time:b.slice(11),subject:x.topic};
 });
}
function el(parent,tag,text='',cls=''){
 const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className='pt-'+cls;parent.append(n);return n;
}
function field(parent,label,value='',kind='text',limit=100){
 const box=el(parent,'label',label);
 const input=el(box,'input');input.type=kind;input.maxLength=limit;input.value=value;input.autocomplete='off';return input;
}
function pick(parent,label,values){
 const n=el(el(parent,'label',label),'select');
 for(const value of values)n.add(Array.isArray(value)?new Option(value[1],value[0]):new Option(value,value));
 return n;
}
function check(parent,label,value=false){
 const box=el(parent,'label','','check'),input=el(box,'input');input.type='checkbox';input.checked=value;el(box,'span',label);return input;
}
const friendly={'not available':'邀請已被使用、已到期或無法聯絡。請向對方確認。','trial conflict':'這段時間與課表、交通緩衝或其他試教衝突。請換個時段。','bad time':'請選至少 6 小時後、180 天內、不跨日且不重疊的時間。','guardian required':'請由家長接手確認。學生帳號不會顯示費用。','not allowed':'目前無法操作。請確認使用身分及最新進度。','same method':'請選擇與對方相同的聯絡方式。','unsafe message':'請輸入單行純文字。不要放聯絡資訊、網址或住址。','monthly limit':'已達本月新邀約上限，原有對話仍可使用。','slow down':'操作次數較多，請稍後再試。','bad id':'請用英文字母開頭，限 6 至 30 個英數字、底線或短橫線。','area only':'只需填科目與行政區，請勿放私人資訊。','invalid contact':'請檢查 ID、電話或信箱格式。','wrong role':'請切到受邀的身分後再試。','duplicate name':'有同名學生，請先核對原有資料。','stale':'對方已更新，請重新整理後再確認。','invalid terms':'請填妥正式姓名、鐘點費和時間。'};
function alertText(e){if(/^同時使用中的學生已達名額上限/.test(e?.message))return '學生名額已滿。請到「學生」封存不再上課的學生，再回來確認。家長的同意會保留。';
 return friendly[e?.message]|| (e?.code==='23505'?'資料已存在，請核對或換一個 ID。':'操作未完成，請重新整理核對狀態。')}
export async function trialApi(client,persona,action,payload={}){
 const {data,error}=await client.rpc('trial_desk',{action,persona,payload});if(error||!data)throw error||Error();return data;
}
function modal(title,subtitle){
 const root=el(document.body,'dialog','','desk');root.setAttribute('aria-label',title);
 const top=el(root,'header'),intro=el(top,'div');el(intro,'small',subtitle);el(intro,'h2',title);
 const close=el(top,'button','關閉');close.type='button';close.onclick=()=>root.close();
 const body=el(root,'div','','body'),status=el(root,'div','','notice');status.setAttribute('role','status');
 root.onclose=()=>root.remove();root.showModal();
 return {root,body,status};
}
export async function previewTrial(client,code,ready,next){
 const {root,body,status}=modal('私人試教邀請','好好上課 ・ 實體試教');
 status.textContent='正在核對邀請…';
 try{
 const {data,error}=await client.rpc('trial_preview',{code_input:code});
 if(error||!data)throw Error();
 const box=el(body,'section','','hero');el(box,'h3',data.topic+' ・ '+data.minutes+' 分鐘');el(box,'p',data.area);
 for(const slot of data.slots||[])el(box,'p',stamp(slot));
 el(body,'p','時間以台灣為準。登入後才會加入對話，選時間不代表已預約。');
 const btn=el(body,'button',ready()?'核對身分並繼續':'登入後繼續','primary');btn.onclick=()=>{root.close();next(code,data.role)};
 status.textContent='邀請有效至 '+stamp(data.until);
 }catch{status.textContent='此邀請已使用、撤回或到期。請向對方索取新連結。'}
}
export async function openTrials({client,role,team,valid,initial,refresh,recruitment}){
 if(!valid()||document.querySelector('dialog.pt-desk[open]'))return;
 const teacher=role==='teacher',student=role==='student';
 const {root,body,status}=modal('訊息與試教',team?'團隊教室':teacher?'個人教學':student?'學生專區':'家長專區');
 root.dataset.persona=team?'team':role;
 let ws=null,teams=[],data={},busy=false,current=null,screen='',timer;
 let polling=false,serial=0,lockedId=null,chat=null;
 const drafts=new Map();
 const live=()=>valid()&&root.open;
 const api=(action,payload={})=>trialApi(client,role,action,{workspace:ws,...payload});
 const note=t=>{if(live())status.textContent=t};
 const active=()=>!busy&&live();
 const view=key=>{
  if(key!=='room')current=null;
  if(key!=='locked')lockedId=null;
  screen=key;chat=null;body.replaceChildren();body.scrollTop=0;note('');
 };
 const card=(parent=body,cls='card')=>el(parent,'section','',cls);
 const row=parent=>el(parent,'div','','row');
 const info=(parent,t)=>el(parent,'p',t,'hint');
 async function run(fn,quiet=false){
  if(!active())return;
  busy=true;serial++;body.inert=!quiet;body.setAttribute('aria-busy','true');
  note(quiet?'':'正在處理…');
  try{await fn();if(status.textContent==='正在處理…')note('')}
  catch(e){
   if(e?.message==='stale'&&current&&screen==='room'){
    const id=current.id;
    try{await read(id);note('剛收到更新，請核對後再送出。')}
    catch(error){roomError(error)}
   }else if(screen==='room')roomError(e);
   else note(alertText(e));
  }
  finally{
   busy=false;body.inert=false;body.removeAttribute('aria-busy');
   if(!valid())root.close();
  }
 }
 const btn=(parent,label,fn,cls='')=>{const b=el(parent,'button',label,cls);b.type='button';b.onclick=()=>run(fn);return b};
 const back=()=>btn(body,'‹ 回到收件匣',home,'link');
 async function read(id){
  const r=await api('read',{id});
  if(!live())return;
  if(document.hidden){lockRoom(id);return}
  if(r.id!==id)throw Error('not allowed');
  replaceRoom(r);
 }
 function roomError(e){
  if(!live())return;
  if(['not allowed','not available','wrong role','blocked','closed'].includes(e?.message)){
   drafts.delete(current?.id);view('unavailable');back();
   info(body,'這段對話已結束或權限已變更，請回收件匣查看。');return;
  }
  if(visibleContact(current)&&!friendly[e?.message])lockRoom(current.id);
  note(alertText(e));
 }
 async function act(r,action,extra={}){
  const out=await api(action,{id:r.id,version:r.version,...extra});
  if(!live())return;
  if(out.code)share(out);else if(action==='convert'){await refresh?.(true);if(!live())return;await home();note('建檔完成。請核對課程邀請及正式課表。')}else{
   if(action==='contact_revoke'||action==='revoke'||action==='block'||action==='cancel')lockRoom(r.id);
   await read(out.id||r.id);
  }
  refresh?.();
 }
 function share(o){
  view('share');back();
  const box=card(body,'hero');el(box,'small','限指定對象 ・ 單次加入');el(box,'h3','把私人連結交給對方');
  info(box,'最長 72 小時有效。第一位符合身分的登入者可加入，請勿張貼在社團或公開頁面。');
  const url=new URL('./index.html',location.href);url.hash='trial-'+o.code;
  const input=field(body,'私人邀請連結',url.href);input.readOnly=true;
  const buttons=row(body);
  btn(buttons,'複製私人連結',async()=>{try{await navigator.clipboard.writeText(url.href);note('已複製，請私下傳給對方。')}catch{input.select();note('請手動複製上方網址。')}},'primary');
  const mail=el(buttons,'a','開啟郵件草稿');mail.href='mailto:?subject='+encodeURIComponent('好好上課｜私人試教邀請')+'&body='+encodeURIComponent('請用以下連結確認試教資訊，時間以雙方最後確認為準。\n'+url.href);
  const qr=el(body,'div','','qr');
  try{new window.QRCode(qr,{text:url.href,width:152,height:152,correctLevel:window.QRCode.CorrectLevel.M})}catch{qr.remove()}
  btn(body,'回到這筆對話',()=>read(o.id));
 }
 function slots(parent){
  const list=el(parent,'div','','slots'),entries=[];
  const add=btn(parent,'＋ 加一個時段',()=>append());
  function paint(){
   list.replaceChildren();entries.forEach((input,i)=>{
    const line=row(list);el(line,'label','時段 '+(i+1)+'（台灣時間）').append(input);
    if(entries.length>1)btn(line,'移除時段 '+(i+1),()=>{entries.splice(i,1);paint()},'link');
   });add.hidden=entries.length>=3;
  }
  function append(){if(entries.length<3){const i=document.createElement('input');i.type='datetime-local';entries.push(i);paint()}}
  append();
  return ()=>entries.map(i=>i.value?i.value+'+08:00':'');
 }
 function price(parent,r){
  const grid=row(parent);
  const minutes=pick(grid,'試教分鐘',['30','45','60','75','90','120','150','180']);minutes.value=String(r?.minutes||60);
  const gap=field(grid,'交通緩衝（分鐘）',String(r?.buffer??30),'number');gap.min=0;gap.max=120;
  const money=row(parent);
  const fee=field(money,'試教費（元）',String(r?.amount||0),'number'),travel=field(money,'交通費（元）',String(r?.travel||0),'number');
  fee.min=travel.min=0;fee.max=100000;travel.max=10000;
  const sum=info(parent,'');const show=()=>sum.textContent='預計合計 NT$ '+(+fee.value + +travel.value)+' ・ 0 元為免費試教，平台不代收';
  fee.oninput=travel.oninput=show;show();
  return ()=>({minutes:+minutes.value,fee:+fee.value,travel:+travel.value,buffer:+gap.value});
 }
 function create(handle=''){
  view('new');back();el(body,'h3',teacher?'邀請試教':handle?'詢問老師':'請老師聯絡我');
  const box=card();const topic=field(box,'試教科目','','text',32),area=field(box,'縣市及行政區','','text',32);
  topic.placeholder='例如 國二數學';area.placeholder='例如 臺北市大安區';
  info(box,'先填科目和大致地區。請勿填姓名、住址或聯絡資料。');
  const cost=teacher?price(box):()=>({minutes:60});
  const choose=teacher?slots(box):()=>[];
  if(teacher)info(box,'至少提前 6 小時，不跨日。可空白，等對方加入再討論。');
  if(!teacher)info(box,handle?'送出後可在站內與老師討論時間。':'把產生的連結傳給認識的老師，老師加入後就能討論時間。');
  btn(body,handle?'送出私人詢問':'建立私人邀約',async()=>{
   const times=choose();if(!topic.value.trim()||!area.value.trim()||times.length>1&&times.includes(''))return note('請填妥科目、地區及新增的時段。');
   const out=await api(handle?'inquire':'create',{topic:topic.value.trim(),area:area.value.trim(),code:handle,...cost(),slots:times.filter(Boolean)});
   if(out.code)share(out);else await read(out.id);
  },'primary');
 }
 async function join(key=''){
  view('join');back();el(body,'h3','加入私人對話');
  const input=field(body,teacher?'私人邀請碼或連結':'老師 ID、私人邀請碼或連結',key,'text',500);
  const holder=el(body,'div');
  const checkCode=async()=>{
   const code=input.value.trim().split('#trial-').pop().replace(/^@/,'').toLowerCase();
   holder.replaceChildren();
   if(!teacher&&/^[a-z][a-z0-9_-]{5,29}$/.test(code))return create(code);
   if(!/^[a-f0-9]{32}$/.test(code))return note('請核對完整的私人邀請連結或 ID。');
   const {data:v}=await client.rpc('trial_preview',{code_input:code});
   if(!v)return note('這份邀請已到期或已使用。');
   const box=card(holder,'hero');el(box,'h3',v.topic+' ・ '+v.area);info(box,v.minutes+' 分鐘 ・ '+stamp(v.until)+' 到期');
   for(const t of v.slots)el(box,'p',stamp(t));
   if((v.role==='teacher')!==teacher||v.role==='guardian'&&role!=='parent')return note('請切換至受邀身分。');
   const guardian=v.role==='guardian';
   const consent=guardian?check(holder,'我是這位學生的監護人，同意接手對話及確認試教。'):null;
   info(holder,'僅加入私人對話，不會建立正式師生關係。');
   btn(holder,'確認加入對話',async()=>{
    if(guardian&&!consent.checked)return note('請先確認監護人身分。');
    const o=await api('claim',{code,guardian:guardian?'yes':'no'});sessionStorage.removeItem('trial-pending');await read(o.id);
   },'primary');
  };
  btn(body,'核對邀請',checkCode);
  if(key)await checkCode();
 }

 function panel(label){
  const box=el(body,'details','','panel');el(box,'summary',label);return box;
 }
 async function home(){
  const next=await api('list');if(!live())return;data=next;current=null;view('home');
  if(teams.length>1){
   const select=pick(body,'教室',teams.map(t=>[t.id,t.name]));select.value=ws;
   select.onchange=()=>run(async()=>{ws=select.value;await home()});
  }
  const rows=data.rooms,unread=rows.reduce((s,r)=>s+(r.unread||0),0);
  const upcoming=rows.filter(r=>r.booked&&Date.parse(r.booked)>Date.now()).sort((a,b)=>a.booked.localeCompare(b.booked));
  const focus=card(body,'hero');
  el(focus,'small',teacher?(team?'團隊招生':'個人招生'):'我的試教');
  el(focus,'h3',unread?unread+' 則新訊息':upcoming.length?'下次試教':'先聊一聊，再約時間');
  info(focus,upcoming.length?stamp(upcoming[0].booked)+'　'+upcoming[0].topic:
   teacher?(team&&!data.manager?'只顯示主管指派給你的對話。':'分享私人邀請，或輸入對方的邀請碼。確認前不占正式名額。'):
   '使用老師 ID 或私人連結就能開始對話。');
  if(!teacher||data.manager){
   const bar=row(focus);
   btn(bar,teacher?'＋ 邀請試教':'聯絡老師',()=>teacher?create():join(),'primary');
   btn(bar,teacher?'輸入邀請碼':'分享需求',()=>teacher?join():create());
   if(!team&&typeof recruitment==='function'){
    btn(focus,teacher?'找學生 · 封閉測試':'找老師 · 封閉測試',async()=>{
     const result=await recruitment({client,role,valid:live});
     if(live()&&result?.id)await read(result.id);
    },'secondary');
   }
  }
  if(teacher&&data.manager){
   const stats=row(body);
   for(const [k,v] of [['對話',rows.length],['已約',upcoming.length],['已轉正式',rows.filter(r=>r.phase==='joined').length]]){
    const a=card(stats,'stat');el(a,'b',String(v));el(a,'small',k);
   }
   if(rows.length===100)info(body,'統計最近 100 筆對話。');
  }
  const heading=row(body);el(heading,'h3','我的訊息');btn(heading,'更新',home,'link');
  const list=el(body,'div','','list');
  if(!rows.length)info(list,'還沒有對話。對方加入後，時間、訊息與確認結果會留在同一張卡片。');
  for(const r of [...rows].sort((a,b)=>Number(!!b.unread)-Number(!!a.unread))){
   const entry=btn(list,'',()=>read(r.id),'entry');
   const wrap=el(entry,'span');el(wrap,'strong',r.topic+' · '+r.name);
   el(wrap,'small',r.area+' · '+stamp(r.booked||r.changed));
   const progress=r.contact?.state==='pending'?(teacher?'請回覆聯絡申請':'等待老師回覆'):(r.reminder||nextTrial(r));
   if(r.unread){
    el(wrap,'small',progress);
    el(entry,'span',r.unread+' 則未讀','count');
   }else el(entry,'span',progress,r.reminder?'fresh':'tag');
  }
  for(const item of data.following||[])info(body,'家長已接手 · '+item.topic+'　'+(stamp(item.when)||phases[item.status]));
  const pref=panel('通知與聯絡設定');
  if(teacher&&!team){
   info(pref,'設定專屬 ID 後，持有完整 ID 或已分享名片的人可以詢問。清空後儲存即可關閉。');
   const id=field(pref,'我的好好上課 ID',data.handle||'','text',30);id.placeholder='例如 wangmath';
   btn(pref,'儲存 ID',async()=>{await api('handle',{handle:id.value});await home();note('已更新聯絡設定。')});
  }
  const reminds=check(pref,'試教前一天及兩小時在站內提醒',data.reminders);
  const mail=check(pref,'接收 Email 提醒',data.mail);mail.disabled=!data.eligible;
  info(pref,data.eligible?'僅寄至已驗證且訂閱的測試信箱。未讀提醒合併寄送，不含對話內容。':'目前 Email 限已訂閱的測試帳號。站內訊息仍可使用。');
  btn(pref,'儲存通知設定',async()=>{await api('pref',{reminders:reminds.checked,mail:mail.checked});await home();note('已更新提醒。')});
 }
 function propose(r){
  view('offer');btn(body,'‹ 回到對話',()=>read(r.id),'link');
  el(body,'h3',r.booked?'提出改期':'提供試教時段');
  const form=card();info(form,r.booked?'原時間 '+stamp(r.booked)+' 仍有效，雙方確認後才會改期。':'確認前可修改方案。實體試教請預留交通時間。');
  const cost=r.booked?()=>({}):price(form,r),choose=slots(form);
  info(form,'至少提前 6 小時，可提供 1 到 3 個時段。');
  btn(body,'送出時段',()=>{const times=choose();if(times.includes(''))return note('請填妥所有時段。');return act(r,'offer',{...cost(),slots:times})},'primary');
 }
 function detail(r){
  current=r;view('room');const header=row(body);btn(header,'‹ 收件匣',home,'link');btn(header,'重新整理',()=>read(r.id),'link');
  const boss=r.boss,own=boss||r.family,ended=finished(r.phase);
  const main=card(body,'hero');
  el(main,'small',r.name+' ・ '+nextTrial(r));el(main,'h3',r.topic+'　'+r.minutes+' 分鐘');
  info(main,'實體試教 · '+r.area+(r.staffName?' · '+r.staffName:''));
  if(r.reminder)el(main,'strong',r.reminder+' · 請核對時間和見面地點');
  if(!student&&own&&r.amount!=null){
   if(r.phase==='ask'&&!r.booked)info(main,'試教時間與費用待確認，以老師提出的時段與金額為準。');
   else info(main,'試教 NT$ '+r.amount+' ＋ 交通 NT$ '+r.travel+' ＝ NT$ '+(r.amount+r.travel)+'　自行結算');
  }
  if(r.booked)el(main,'strong',(r.phase==='booked'?'已確認　':'原時間　')+stamp(r.booked));
  if(r.location)info(main,'見面地點 · '+r.location);
  if(r.progress&&teacher)info(main,r.progress);
  if(!r.connected&&!ended)info(main,'私人連結於 '+stamp(r.expires)+' 到期。');
  if(!ended&&!r.blocked){
   if(r.phase==='offer'&&r.slots){
    info(main,'請在 '+stamp(r.expires)+' 前選擇，時間以台灣為準。');
    const adult=student&&r.canSelfBook?check(main,'我是成年人，為自己預約免費試教'):null;
    for(const t of r.slots){
     if(r.offered||!own||student&&!adult)el(main,'p',stamp(t));
     else btn(main,'選擇 '+stamp(t),()=>{if(student&&!adult.checked)return note('未成年請交由家長確認。');
      if(confirm('選擇 '+stamp(t)+'？對方確認後才算約好。'))return act(r,'pick',{slot:t,adult:adult?.checked?'yes':'no'})},'slot');
    }
   }
   if(r.phase==='pick'){
    el(main,'strong','候選時間　'+stamp(r.selection));info(main,'暫留至 '+stamp(r.hold)+'，超時自動釋放。');
    if(r.offered&&own)btn(main,'確認約好試教',()=>{if(confirm('確認 '+stamp(r.selection)+' 在'+r.area+'試教？'))return act(r,'confirm')},'primary');
   }
   if(r.booked&&['offer','pick'].includes(r.phase)&&own)btn(main,'保留原時間',()=>act(r,'keep'));
   if(r.connected&&((boss&&['offer','ask','pick'].includes(r.phase)&&!r.booked)||(r.phase==='booked'&&own&&!student&&Date.parse(r.booked)>Date.now())))
    btn(main,r.booked?'申請改期':'提供試教時間',()=>propose(r),'primary');
   if(student&&r.connected&&!r.booked&&['offer','ask'].includes(r.phase)){
    info(main,'第一次實體見面，未成年或需付費請交給家長。家長接手後會看見這段對話。');
    btn(main,'請家長確認',()=>{if(confirm('建立交給監護人的單次連結？接手後你只能查看試教進度。'))return act(r,'guardian')});
   }
   if(boss&&r.team&&!r.booked&&['ask','offer'].includes(r.phase)){
    const assignment=panel('安排授課老師');
    const staff=pick(assignment,'交給誰',[['','主管本人'],...(data.staff||[]).map(m=>[m.id,m.name])]);
    if(r.staffId){
     if(!data.staff?.some(x=>x.id===r.staffId))staff.add(new Option('原老師已離開，請重新指派',r.staffId));
     staff.value=r.staffId;
    }
    info(assignment,'指派後老師可查看這段對話，原提案會失效。');
    btn(assignment,'確認指派',()=>staff.value===(r.staffId||'')?note('授課安排沒有變更。'):act(r,'assign',{staff:staff.value||null}));
   }
   if(boss&&r.phase==='booked'&&Date.parse(r.booked)>Date.now()){
    const place=panel('約定見面地點');const input=field(place,'已私下談好的會合處',r.location||'');
    info(place,'僅本次參與者看得到，建議使用公共地點。');
    btn(place,'更新地點',()=>act(r,'place',{text:input.value}));
   }
   if(teacher&&r.phase==='booked'&&Date.parse(r.booked)+r.minutes*60000<=Date.now()){
    const done=card();const result=pick(done,'這次試教如何？',['適合繼續','考慮中','暫不合作','未到場']);
    btn(done,'完成試教',()=>act(r,'finish',{text:result.value}),'primary');
   }
   if(boss&&r.amount+r.travel>0&&['done','enroll'].includes(r.phase)&&r.progress!=='試教已收款')
    btn(main,'記錄試教已收款',()=>{if(confirm('只記錄已收狀態，不會向對方扣款。'))return act(r,'receipt')});
   if(boss&&r.phase==='done'&&r.role==='parent'){
    const en=panel('邀請正式上課');
    const who=field(en,'正式學生姓名','','text',32),rate=field(en,'正式鐘點費（元）','','number'),schedule=field(en,'希望固定上課時間','','text',80);
    btn(en,'送出正式邀請',()=>act(r,'enroll',{text:who.value,rate:rate.value,schedule:schedule.value}),'primary');
   }
   if(!student&&own&&r.regular&&['enroll','agreed'].includes(r.phase)){
    const plan=card();el(plan,'h3','正式上課條件');el(plan,'p',r.regular.student+' · '+r.topic+' · 每小時 NT$ '+r.regular.rate);
    el(plan,'p',r.regular.schedule);info(plan,'確認後由老師建檔。課程邀請需另行接受，不自動排課或扣款。');
    if(r.phase==='enroll'){
     if(r.family)btn(plan,'同意正式上課',()=>{if(confirm('同意上述正式上課條件？'))return act(r,'accept')},'primary');
     btn(plan,'再討論一下',()=>act(r,'discuss'));
    }else if(boss)btn(plan,'確認轉正式學生',()=>{if(confirm('核對學生資料並轉正式？新學生將占用一個名額。'))return act(r,'convert')},'primary');
   }
  }
  const canPost=r.connected&&!ended&&!r.blocked;
  if(!canPost)drafts.delete(r.id);
  chat=conversation(r,canPost);
  if(teacher&&boss&&!team&&!r.team&&r.phase==='expired'&&r.canRevoke===true){
   const contact=card(body,'contact');
   el(contact,'h3','聯絡資料已隱藏');
   info(contact,'邀約已到期。你可以刪除這次分享，對方已另存的資料無法收回。');
   btn(contact,'撤回聯絡方式',()=>act(r,'contact_revoke'),'danger');
  }
  if(canPost&&own&&!team&&!r.team){
   if(r.contact)contactForm(r);
   else if(!student&&r.role==='parent'&&(r.exchange?.sent||r.exchange?.incoming)){
    const contact=panel(r.exchange.details?'查看已交換的聯絡方式':r.exchange.incoming?'對方想交換聯絡方式':'交換聯絡方式');
    info(contact,'雙方同意同一種方式後才顯示。撤回無法收回對方已保存的資料。');
    if(r.exchange.details)el(contact,'strong',r.exchange.details.method+'　'+r.exchange.details.value);
    if(r.exchange.sent)btn(contact,'撤回交換',()=>act(r,'revoke'));
    else{
     const method=pick(contact,'聯絡方式',['LINE','Email','手機']);
     if(r.exchange.incoming&&r.exchange.method){method.value=r.exchange.method;method.disabled=true}
     const value=field(contact,'我的聯絡資料','','text',120);const syncMethod=()=>{value.placeholder=method.value==='LINE'?'例如 LINE ID':method.value==='手機'?'09 開頭的十碼手機號碼':'電子信箱'};method.onchange=syncMethod;syncMethod();
     const consent=check(contact,'我同意讓這位對象在雙方確認後查看');
     btn(contact,'同意交換',()=>consent.checked?act(r,'exchange',{method:method.value,text:value.value,consent:'yes'}):note('請先確認交換範圍。'));
     if(r.exchange.incoming)btn(contact,'暫不交換',()=>act(r,'revoke'));
    }
   }
  }
  if(own){
   const manage=panel('取消與聯絡安全');
   if(['ask','offer','pick','booked','expired','enroll','agreed'].includes(r.phase))
    btn(manage,'取消本次邀約',()=>{if(confirm('確定取消？已約定及暫留時段都會釋放。'))return act(r,'cancel')},'danger');
   if(r.connected){
    info(manage,'封鎖會停止傳訊及交換資料。若已約好，請另行取消試教。');
    btn(manage,r.myBlock?'解除封鎖':'封鎖對方',()=>{if(confirm(r.myBlock?'解除封鎖？':'停止與對方聯絡？'))return act(r,r.myBlock?'unblock':'block')});
    const reason=pick(manage,'檢舉原因',['騷擾','冒用身分','不當邀約','其他']);
    btn(manage,'送出檢舉',async()=>{if(confirm('將檢舉原因提交管理中心？')){await act(r,'report',{text:reason.value});note('已登記檢舉。')}});
   }
  }
 }
 function contactForm(r){
  const {state,details}=r.contact;
  const box=card(body,'contact');
  if(state==='shared'){
   el(box,'h3',teacher?'已分享聯絡方式':'老師的聯絡方式');
   if(details){
    const contact=el(box,'div','','contact-value');
    el(contact,'small',details.method==='LINE'?'LINE ID':details.method);
    el(contact,'strong',details.value);
   }
   if(teacher){
    info(box,'停止顯示後，對方已另存的資料無法收回。');
    btn(box,'停止顯示',()=>act(r,'contact_revoke'),'danger');
   }else info(box,'僅供本次聯絡，請勿轉傳。站外訊息不會同步。');
   return;
  }
  if(!teacher){
   if(state==='pending'){
    el(box,'h3','等待老師回覆聯絡申請');
    info(box,'可以繼續站內聊天。送出後 24 小時內，同一位老師只能申請一次。');
    btn(box,'取消申請',()=>act(r,'contact_cancel'));
   }else if(state==='open'){
    el(box,'h3','想換個方式談？');
    info(box,'由老師決定是否分享 LINE、Email 或手機。你不需要提供自己的資料。');
    const adult=student?check(box,'我已成年，為自己申請老師的聯絡方式'):null;
    if(student)info(box,'未成年請交給家長聯絡。');
    btn(box,'申請聯絡方式',()=>{
     if(adult&&!adult.checked)return note('未成年請交給家長聯絡。');
     return act(r,'contact_request',adult?{adult:'yes'}:{});
    },'secondary');
   }else{
    el(box,'h3',state==='revoked'?'老師已停止顯示聯絡方式':'老師希望繼續站內聯絡');
    info(box,'仍可在這裡討論課程與試教時間。');
   }
   return;
  }
  const pending=state==='pending';
  if(!pending&&r.role==='student'){info(box,'請繼續使用站內訊息。');return}
  if(pending)el(box,'h3',r.name+' 申請你的聯絡方式');
  else if(state==='declined'||state==='revoked')info(box,'雙方目前使用站內訊息。你仍可主動分享。');
  const form=el(box,'details','','share');
  el(form,'summary',pending?'選擇聯絡方式':'分享聯絡方式');
  form.open=pending;
  const method=pick(form,'願意提供哪一種？',[['LINE','教學用 LINE'],['Email','教學用 Email'],['手機','手機']]);
  const value=field(form,'我的聯絡資料','','text',120);
  const consent=check(form,'我同意只向這位'+(r.role==='student'?'成年學生':'家長')+'顯示上方資料');
  const update=()=>{
   value.value='';consent.checked=false;
   value.type=method.value==='Email'?'email':method.value==='手機'?'tel':'text';
   value.placeholder=method.value==='LINE'?'請填 LINE ID':method.value==='手機'?'09 開頭的十碼手機號碼':'教學用電子信箱';
  };
  update();method.onchange=update;value.oninput=()=>{consent.checked=false};
  info(form,'建議用教學專用帳號。可隨時停止顯示，對方已另存的資料無法收回。');
  btn(form,'確認分享',()=>{
   if(!value.value.trim())return note('請先填寫要分享的資料。');
   if(!consent.checked)return note('請先確認分享範圍。');
   return act(r,'contact_share',{method:method.value,text:value.value.trim(),consent:'yes'});
  },'primary');
  if(pending)btn(box,'只在站內聊',()=>act(r,'contact_decline'));
 }
 function conversation(r,canPost){
  const thread=card(body,'thread'),top=row(thread);
  el(top,'h3','對話紀錄');
  const sync=el(top,'small',canPost?'自動更新':'','sync');
  const older=el(thread,'button','載入較早訊息','history');older.type='button';
  older.hidden=!r.historyBefore;
  const posts=el(thread,'div','','posts');
  posts.setAttribute('role','log');posts.setAttribute('aria-label','對話紀錄');
  posts.setAttribute('aria-live','polite');posts.setAttribute('aria-relevant','additions');
  for(const m of r.posts)addMessage(posts,m);
  const latest=el(thread,'button','↓ 查看新訊息','latest');latest.type='button';latest.hidden=true;
  const bottom=()=>posts.scrollHeight-posts.scrollTop-posts.clientHeight<30;
  const follow=()=>{posts.scrollTop=posts.scrollHeight;latest.hidden=true};
  latest.onclick=follow;posts.onscroll=()=>{if(bottom())latest.hidden=true};
  older.onclick=()=>run(async()=>{
   if(!r.historyBefore||current!==r)return;
   older.disabled=true;
   try{
    const earlier=await api('history',{id:r.id,before:r.historyBefore});
    if(!live()||document.hidden||current!==r)return;
    const first=posts.firstElementChild,h=posts.scrollHeight;
    posts.setAttribute('aria-live','off');
    for(const m of earlier.posts)addMessage(posts,m,first);
    posts.setAttribute('aria-live','polite');
    r.posts=[...earlier.posts,...r.posts];r.historyBefore=earlier.historyBefore;
    older.hidden=!r.historyBefore;
    posts.scrollTop=Math.max(0,posts.scrollHeight-h-posts.clientHeight/2);
    latest.hidden=bottom();
   }finally{older.disabled=false}
  },true);
  const state={posts,bottom,follow,latest,sync,canPost};
  if(!canPost){
   info(thread,r.blocked?'已停止聯絡。':finished(r.phase)?'本次邀約已結束。':'對方加入後，就能在這裡互傳訊息。');
   return state;
  }
  const chips=el(thread,'div','','chips');
  const compose=el(thread,'form','','compose');
  const fieldMsg=el(compose,'input');
  fieldMsg.type='text';fieldMsg.maxLength=500;fieldMsg.autocomplete='off';fieldMsg.enterKeyHint='send';
  fieldMsg.setAttribute('aria-label','傳送文字訊息');fieldMsg.placeholder='輸入訊息…';
  if(drafts.get(r.id)?.audience!==audience(r))drafts.delete(r.id);
  fieldMsg.value=drafts.get(r.id)?.text||'';
  fieldMsg.oninput=()=>drafts.set(r.id,{text:fieldMsg.value,audience:audience(r)});
  for(const s of teacher?['可以安排試教','請提供方便的時間','目前已額滿']:['還有收學生嗎？','可以到府嗎？','想安排試教']){
   const chip=el(chips,'button',s,'chip');chip.type='button';
   chip.onclick=()=>{
    if(!active())return;
    const next=fieldMsg.value.trim()?fieldMsg.value+' '+s:s;
    if(next.length>500)return note('訊息最多 500 字。');
    fieldMsg.value=next;fieldMsg.oninput();fieldMsg.focus();
   };
  }
  const submit=el(compose,'button','傳送','primary');submit.type='submit';
  submit.setAttribute('aria-label','送出訊息');
  let composing=false;
  fieldMsg.oncompositionstart=()=>{composing=true};fieldMsg.oncompositionend=()=>{composing=false};
  compose.onsubmit=e=>{
   e.preventDefault();
   if(composing||!active()||current!==r)return;
   const draft=fieldMsg.value,text=draft.trim();
   if(!text)return note('請先輸入訊息。');
   if(text.length>500)return note('訊息最多 500 字。');
   run(async()=>{
    submit.disabled=true;submit.textContent='傳送中';
    try{
     await api('message',{id:r.id,version:r.version,text});
     if(!live())return;
     if(drafts.get(r.id)?.text===draft)drafts.delete(r.id);
     if(fieldMsg.value===draft)fieldMsg.value='';
     if(current!==r||document.hidden)return;
     try{await updateRoom(r,true)}catch(err){
      roomError(err);
      if(current===r)note('訊息已送出。連線恢復後會自動更新。');
     }
    }finally{submit.disabled=false;submit.textContent='傳送'}
   },true);
  };
  info(thread,'只用文字討論課程，請勿輸入聯絡資料、住址或帳務資訊。');
  state.input=fieldMsg;
  return state;
 }
 function replaceRoom(r){
  const prior=current?.id===r.id?chat:null;
  if(prior&&!r.delta&&r.posts[0]?.id&&audience(r)===audience(current)&&!r.blocked){
   const overlap=current.posts.findIndex(p=>p.id===r.posts[0].id);
   if(overlap>0){
    r.posts=[...current.posts.slice(0,overlap),...r.posts];
    r.historyBefore=current.historyBefore;
   }
  }
  const bodyY=body.scrollTop,logY=prior?.posts.scrollTop,follow=prior?.bottom();
  const oldInput=prior?.input,focused=oldInput&&document.activeElement===oldInput;
  const start=oldInput?.selectionStart,end=oldInput?.selectionEnd;
  detail(r);
  if(prior)body.scrollTop=bodyY;
  if(!prior||follow)chat.follow();else{
   chat.posts.scrollTop=logY;
   chat.latest.hidden=chat.bottom();
  }
  if(focused&&chat.input){
   chat.input.focus({preventScroll:true});chat.input.setSelectionRange(start,end);
  }
 }
 async function updateRoom(r,ownMessage=false){
  const ticket=serial;
  const payload={id:r.id,version:r.version,phase:r.phase,cursor:r.cursor};
  const change=await api('poll',payload);
  if(!live()||document.hidden||current!==r||serial!==ticket)return;
  chat.sync.textContent=chat.canPost?'自動更新':'';
  if(change.unchanged)return;
  if(change.id!==r.id||!Array.isArray(change.posts))throw Error('not allowed');
  const posts=change.delta?[...r.posts,...change.posts]:change.posts;
  if(change.delta)change.historyBefore=r.historyBefore;
  if(!change.delta||!sameContext(r,change)){
   replaceRoom({...change,posts});
   if(ownMessage)chat.follow();
   return;
  }
  const follow=ownMessage||chat.bottom();
  Object.assign(r,change,{posts});
  for(const m of change.posts)addMessage(chat.posts,m);
  if(follow)chat.follow();else if(change.posts.length)chat.latest.hidden=false;
 }
 function lockRoom(id){
  serial++;lockedId=id;view('locked');
  info(body,'已隱藏對話。重新開啟時會核對最新權限。');
  btn(body,'重新開啟對話',()=>read(id),'primary');back();
 }
 function hideContact(){
  if(!live()){root.close();return}
  if(document.hidden&&current&&screen==='room')lockRoom(current.id);
  else if(!document.hidden&&screen==='locked'&&lockedId&&active())run(()=>read(lockedId));
 }
 async function poll(){
  if(!live()){clearInterval(timer);root.close();return}
  if(!active()||document.hidden||screen!=='room'||!current||polling)return;
  const r=current,ticket=serial;polling=true;
  try{await updateRoom(r)}
  catch(e){
   if(live()&&current===r&&serial===ticket&&!document.hidden){
    if(visibleContact(r)||['not allowed','not available','wrong role','blocked','closed'].includes(e?.message))roomError(e);
    else chat.sync.textContent='連線中斷，將自動重試';
   }
  }finally{polling=false}
 }
 root.addEventListener('close',()=>{
  clearInterval(timer);serial++;drafts.clear();chat=current=null;
  document.removeEventListener('visibilitychange',hideContact);refresh?.();
 },{once:true});
 document.addEventListener('visibilitychange',hideContact);
 timer=setInterval(poll,12000);
 await run(async()=>{
  if(team){teams=await api('teams');if(!teams.length)return note('找不到可使用的團隊。');ws=teams[0].id}
  await home();
  if(initial&&live()){
   if(roomLink.test(initial))await read(initial.slice(5));
   else if(/^[ts]:/.test(initial)&&!teacher)create(initial);
   else await join(initial);
  }
 });
}
