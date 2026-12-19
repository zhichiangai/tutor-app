import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {eventsFor,compareEvents,calendarSession}=await import('data:text/javascript;base64,'+
 readFileSync('v2/calendar-sync.js').toString('base64'));
const day='2026-12-21';
const lesson={id:'a',lesson_date:day,start_time:'14:00',end_time:'15:30',type:'planned',updated_at:'rev',student:'private',subject:'private'};
test('固定課轉為實體課後沿用同一事件，而且不傳出帳務和姓名',async()=>{
 const rule={...lesson,schedule_id:'q',scheduled_date:day};
 const a=await eventsFor([rule,{...rule,id:'row',lesson_date:'2026-12-22'},{...rule,type:'moved'}],'teacher','u',day);
 assert.equal(a.size,1);
 const [c]=compareEvents(a,[],'m','teacher');
 assert.equal(c.item.start,'2026-12-22T14:00');
 const storage=new Map(),calls=[];
 let owner,active=true;
 const session=await calendarSession({uid:'u',role:'teacher',token:'fixture',valid:()=>active,
  storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  request:async (url,options)=>{
   const body=options.body?JSON.parse(options.body):null;
   calls.push({url,body,method:options.method,headers:options.headers});
   if(body?.description)owner=body.description;
   return {ok:true,json:async()=>({id:'cal',description:owner,items:[]})};
  }});
 await session.apply(c);
 const event=calls.at(-1).body;
 assert.equal(event.summary,'好好上課 · 課程');
 assert.equal(event.start.dateTime,'2026-12-22T14:00:00+08:00');
 assert.equal(event.student,undefined);assert.equal(event.subject,undefined);
 assert.equal(compareEvents(a,[{...event,etag:'ver'}],owner,'teacher').length,0);
 const remote={...event,etag:'ver'};
 const empty=new Map();
 const check=e=>compareEvents(empty,[e],owner,'teacher',day);
 assert.equal(compareEvents(empty,[remote],owner,'teacher').length,0);
 for(const more of [{description:'notes'},{summary:'edited'},{attendees:[{}]},{recurrence:['daily']},
   {location:'edited'},{status:'cancelled'},{etag:null},{start:{dateTime:'2026-12-22T15:00:00+08:00'}}]){
  assert.equal(check({...remote,...more}).length,0);
 }
 assert.equal(compareEvents(empty,[remote],owner,'teacher','2026-12-23').length,0);
 assert.equal(compareEvents(empty,[remote],owner,'teacher','2026-06-01').length,0);
 const [missing]=check(remote);
 assert.equal(missing.kind,'missing');
 await assert.rejects(session.apply({...missing,event:{...remote,description:'notes'}}),/protected/);
 await session.apply(missing);
 assert.equal(calls.at(-1).method,'DELETE');
 assert.equal(calls.at(-1).headers['If-Match'],'ver');
 assert.ok(calls.at(-1).url.endsWith('/events/'+event.id));
 active=false;await assert.rejects(session.apply(c),/session/);
});
test('Google 改期須由老師確認，學生及雙方同時改動都不能直接寫回',async()=>{
 const items=await eventsFor([lesson],'teacher','u',day);
 const [id]=items.keys();
 const event={id,etag:'v',start:{dateTime:day+'T07:00:00Z'},end:{dateTime:day+'T08:30:00Z'},
  extendedProperties:{private:{marker:'m',baseline:day+'T14:00/'+day+'T15:30'}}};
 const diff=role=>compareEvents(items,[event],'m',role)[0];
 assert.equal(diff('teacher').kind,'conflict');
 assert.deepEqual(diff('teacher').move,{lid:'a',revision:'rev',d:day,a:'15:00',b:'16:30'});
 assert.equal(diff('student').move,null);assert.equal(diff('parent').move,null);
 items.get(id).start=day+'T13:00';
 assert.equal(diff('teacher').move,null);
 items.get(id).row={...lesson,type:'leave'};
 assert.equal(diff('teacher').kind,'preserve');
 event.summary='好好上課 · 課程';
 event.start.dateTime=day+'T06:00:00Z';event.end.dateTime=day+'T07:30:00Z';
 assert.equal(diff('teacher').kind,'cancel');
 event.description='保留筆記';
 assert.equal(diff('teacher').kind,'preserve');
});
