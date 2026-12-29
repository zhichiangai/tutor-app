// Calendar data is deliberately limited to a generic title and Taipei times.
const zone='Asia/Taipei';
const scope='https://www.googleapis.com/auth/calendar.app.created';
async function hash(value){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function local(stamp){
 const ms=Date.parse(stamp);
 return Number.isFinite(ms)?new Date(ms+28800000).toISOString().slice(0,16):'';
}
export async function eventsFor(rows,role,uid,day){
 const items=new Map();
 const end=new Date(Date.parse(day)+60*86400000).toISOString().slice(0,10);
 for(const row of rows){
  if(!row.id||!['planned','leave','lesson'].includes(row.type))continue;
  const start=row.lesson_date+'T'+String(row.start_time).slice(0,5);
  const finish=(row.end_date||row.lesson_date)+'T'+String(row.end_time).slice(0,5);
  if(![start,finish].every(t=>/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t))||finish<=start)continue;
  const key=row.schedule_id&&row.scheduled_date?'rule:'+row.schedule_id+':'+row.scheduled_date:row.id;
  const id='aa'+await hash([uid,role,key].join('/'));
  items.set(id,{id,start,finish,row,range:row.lesson_date>=day&&row.lesson_date<end});
 }
 return items;
}
function payload(item,marker){
 const {start,finish}=item;
 return {summary:'好好上課 · 課程',visibility:'private',
  start:{dateTime:start+':00+08:00',timeZone:zone},end:{dateTime:finish+':00+08:00',timeZone:zone},
  extendedProperties:{private:{marker,baseline:start+'/'+finish}}};
}
function originalEvent(event,marker){
 const meta=event.extendedProperties?.private;
 const start=local(event.start?.dateTime),end=local(event.end?.dateTime);
 return Boolean(start&&end&&meta?.marker===marker&&meta.baseline===start+'/'+end&&
  /^aa[a-f0-9]{64}$/.test(event.id)&&event.summary==='好好上課 · 課程'&&
  !event.description&&!event.location&&!event.attachments?.length&&!event.conferenceData&&
  !event.attendees?.length&&!event.recurrence&&!event.recurringEventId);
}
function untouched(event,marker,day){
 const date=local(event.start?.dateTime).slice(0,10);
 return Boolean(day&&originalEvent(event,marker)&&date>=day&&Date.parse(date)<Date.parse(day)+60*86400000);
}
export function compareEvents(items,remote,marker,role,day){
 const changes=[];
 const seen=new Set();
 for(const event of remote){
  const meta=event.extendedProperties?.private;
  if(event.status==='cancelled'||meta?.marker!==marker||!event.etag)continue;
  const item=items.get(event.id);
  if(seen.has(event.id))continue;
  seen.add(event.id);
  if(!item){
   if(untouched(event,marker,day))changes.push({kind:'missing',event,day});
   continue;
  }
  if(item.row.type==='leave'){
   changes.push({kind:originalEvent(event,marker)?'cancel':'preserve',item,event});continue;
  }
  if(item.row.type!=='planned')continue;
  const a=local(event.start?.dateTime),b=local(event.end?.dateTime);
  const site=item.start+'/'+item.finish,google=a+'/'+b;
  if(site===google&&site===meta.baseline)continue;
  const conflict=google!==meta.baseline&&site!==google;
  const canMove=conflict&&site===meta.baseline&&role==='teacher'&&item.row.updated_at&&
   !item.row.schedule_id&&!item.row.trial&&item.row.source!=='team'&&a&&b&&a.slice(0,10)===b.slice(0,10)&&
   Date.parse(b+'Z')-Date.parse(a+'Z')===Date.parse(item.finish+'Z')-Date.parse(item.start+'Z');
  changes.push({kind:conflict?'conflict':'update',item,event,move:canMove?{lid:item.row.id,
   revision:item.row.updated_at,d:a.slice(0,10),a:a.slice(11),b:b.slice(11)}:null,google});
 }
 for(const item of items.values())if(item.range&&item.row.type==='planned'&&!seen.has(item.id))changes.push({kind:'add',item});
 return changes;
}
export async function calendarSession({token,uid,role,valid,request=fetch,storage=localStorage}){
 const marker=await hash('hh-calendar-1/'+uid+'/'+role);
 const key='hh.calendar.'+marker;
 async function api(path,method='GET',body,etag){
  if(!valid())throw Error('session');
  const response=await request('https://www.googleapis.com/calendar/v3/calendars'+path,{
   method,redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(etag?{'If-Match':etag}:{})},
   body:body?JSON.stringify(body):undefined
  });
  if(!response.ok||!valid())throw Error('calendar '+response.status);
  return response.status===204?null:response.json();
 }
 let id=storage.getItem(key);
 if(!id){
  const created=await api('','POST',{summary:'好好上課 · '+({teacher:'授課',parent:'孩子課表',student:'學習'})[role],
    description:marker,timeZone:zone});
  id=created.id;storage.setItem(key,id);
 }
 const base='/'+encodeURIComponent(id);
 const info=await api(base);
 if(info.description!==marker)throw Error('wrong calendar');
 const path=base+'/events';
 const remote=[];
 let page='';
 do{
  const query=new URLSearchParams({privateExtendedProperty:'marker='+marker,maxResults:'250'});
  if(page)query.set('pageToken',page);
  const data=await api(path+'?'+query);
  remote.push(...(data.items||[]));page=data.nextPageToken;
 }while(page);
 return {remote,marker,apply:async change=>{
  const {kind,item,event}=change;
  if(kind==='missing'){
   if(!event?.etag||!untouched(event,marker,change.day))throw Error('protected');
   return api(path+'/'+encodeURIComponent(event.id),'DELETE',undefined,event.etag);
  }
  if(kind==='add')return api(path,'POST',{id:item.id,...payload(item,marker)});
  if(!event?.etag||event.id!==item.id||event.extendedProperties?.private?.marker!==marker||
   event.attendees?.length||event.recurrence||event.recurringEventId)throw Error('protected');
  const url=path+'/'+encodeURIComponent(item.id);
  if(kind==='cancel'){
   if(item.row.type!=='leave'||!originalEvent(event,marker))throw Error('protected');
   return api(url,'DELETE',undefined,event.etag);
  }
  if(!['update','conflict'].includes(kind))throw Error('protected');
  return api(url,'PATCH',payload(item,marker),event.etag);
 }};
}
export function connectCalendar(clientId,callback){
 const auth=window.google.accounts.oauth2;
 const client=auth.initTokenClient({client_id:clientId,scope,include_granted_scopes:false,
  callback:r=>callback(!r.error&&auth.hasGrantedAllScopes(r,scope)?r.access_token:null),
  error_callback:()=>callback(null)});
 client.requestAccessToken({prompt:'select_account'});
}
export async function openCalendar({uid,role,valid,clientId,lessons,move,reviewMissing=()=>false}){
 const modal=document.getElementById('connect-now');
 if(modal.open)return;
 modal.replaceChildren();modal.setAttribute('aria-label','Google 行事曆同步');
 const make=(parent,tag,text)=>{
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
 };
 const close=make(modal,'button','關閉');close.className='connect-close';close.onclick=()=>modal.close();
 make(modal,'h2','Google 行事曆同步');
 make(modal,'p','每次手動同步未來 60 天的'+({teacher:'授課',student:'學習',parent:'孩子'})[role]+'課表。首次連線會建立專用行事曆，只寫入時間和「好好上課 · 課程」。請用同一瀏覽器和 Google 帳號，換裝置可能另建行事曆。');
 const status=make(modal,'p','正在載入 Google 授權…');status.setAttribute('role','status');
 const button=make(modal,'button','連線並比對');button.disabled=true;
 const list=make(modal,'div','');list.className='slot-list';
 const alive=()=>valid()&&modal.open&&modal.contains(status);
 modal.showModal();
 if(!window.google?.accounts?.oauth2){
  try{
   await new Promise((resolve,reject)=>{
    const tag=document.createElement('script');
    tag.src='https://accounts.google.com/gsi/client';tag.onload=resolve;tag.onerror=reject;
    document.head.append(tag);
   });
  }catch{status.textContent='Google 授權元件載入失敗，請重新開啟。';return}
 }
 button.disabled=false;status.textContent='請確認 Google 帳號，連線後可預覽變更。';
 button.onclick=()=>{
  button.disabled=true;list.replaceChildren();
  connectCalendar(clientId,async token=>{
   if(!alive())return;
   if(!token){button.disabled=false;status.textContent='尚未取得授權。';return}
   try{
    status.textContent='正在比對課表…';
    const session=await calendarSession({token,uid,role,valid:alive});
    if(!alive())return;
    const day=local(new Date().toISOString()).slice(0,10);
    const items=await eventsFor(lessons(),role,uid,day);
    const changes=compareEvents(items,session.remote,session.marker,role,reviewMissing()?day:null);
    const ordinary=changes.filter(c=>['add','update','cancel'].includes(c.kind));
    const missing=changes.filter(c=>c.kind==='missing');
    const conflicts=changes.filter(c=>c.kind==='conflict');
    status.textContent='新增 '+changes.filter(c=>c.kind==='add').length+' 堂，更新 '+changes.filter(c=>c.kind==='update').length+' 堂，移除請假或停課 '+changes.filter(c=>c.kind==='cancel').length+' 堂，差異 '+conflicts.length+' 堂。';
    const run=async fn=>{
     if(!alive()||list.inert)return;
     list.inert=true;button.disabled=true;
     try{await fn();status.textContent='已更新。請再次比對確認剩餘變更。'}
     catch{status.textContent='部分變更可能尚未完成。請確認課表與帳號後重新比對。'}
     finally{list.replaceChildren();list.inert=false;button.disabled=false}
    };
    if(ordinary.length)make(list,'button','套用以上變更到 Google（不含差異）').onclick=()=>run(async()=>{
     for(const c of ordinary)await session.apply(c);
    });
    for(const c of changes.filter(c=>c.kind==='preserve'))make(list,'p',c.item.start.replace('T',' ')+' 已請假，但 Google 行程有額外內容或時間異動，請到 Google 行事曆確認，系統會保留這筆行程。');
    if(missing.length)make(list,'p','另有 '+missing.length+' 筆 Google 行程在目前課表找不到，可能已停課或解除連結。請逐筆確認，批次同步會保留這些行程。');
    else if(!reviewMissing())make(list,'p','目前課表可能不完整。請清除篩選並確認載入完成，再比對舊行程。');
    for(const change of missing){
     const box=make(list,'article','');
     const when=local(change.event.start.dateTime).replace('T',' ')+' 至 '+local(change.event.end.dateTime).replace('T',' ');
     make(box,'strong',when);
     make(box,'button','僅移除此筆 Google 行程').onclick=()=>{
      if(confirm('確認從 Google 移除 '+when+'？網站課表將保留。'))run(async()=>{
       if(!reviewMissing()||(await eventsFor(lessons(),role,uid,day)).has(change.event.id))throw Error('changed');
       await session.apply(change);
      });
     };
    }
    for(const change of conflicts){
     const box=make(list,'article','');
     make(box,'strong',change.item.row.subject||'課程');
     make(box,'p','網站 '+change.item.start+' 至 '+change.item.finish);
     make(box,'p','Google '+change.google);
     make(box,'button','保留網站時間並更新 Google').onclick=()=>run(()=>session.apply(change));
     if(change.move)make(box,'button','以 Google 時間改期').onclick=()=>{
      if(confirm('這會改變學生與家長看到的課表，確認改期？'))run(()=>move(change.move));
     };
    }
   }catch{status.textContent='無法比對，請確認使用原本連線的 Google 帳號。'}
   finally{button.disabled=false}
  });
 };
}
