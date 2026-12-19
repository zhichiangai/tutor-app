// Opt-in installer. No mail on installation. Existing unrelated triggers stay intact.
function tutorScheduleReady_(p){
 const owner=p.getProperty('TUTOR_OPERATOR');
 return Boolean(owner&&owner===Session.getEffectiveUser().getEmail()&&
  p.getProperty('TUTOR_QA_SCHEDULE')==='true'&&p.getProperty('RENEWAL_QA_ENABLED')==='true'&&
  Date.parse(p.getProperty('TUTOR_QA_UNTIL'))>Date.now()&&
  /^[A-Za-z0-9_-]{43,128}$/.test(p.getProperty('RENEWAL_QA_KEY')||''));
}
function installTutorScheduleQA(){
 ScriptApp.requireScopes(ScriptApp.AuthMode.FULL,['https://www.googleapis.com/auth/script.external_request']);
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(5000))throw Error('請稍後再設定');
 try{
  const p=PropertiesService.getScriptProperties();
  if(!tutorScheduleReady_(p))throw Error('請確認操作者、測試期限與開關');
  tutorRecipientsQA_(p);
  const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='runTutorScheduleQA');
  if(existing.length>1)throw Error('有重複的通知排程，請核對');
  if(!existing.length)ScriptApp.newTrigger('runTutorScheduleQA').timeBased().everyMinutes(10).create();
 }finally{lock.releaseLock()}
}
function runTutorScheduleQA(){
 if(!tutorScheduleReady_(PropertiesService.getScriptProperties()))return;
 ScriptApp.requireScopes(ScriptApp.AuthMode.FULL,['https://www.googleapis.com/auth/script.external_request']);
 const deadline=Date.now()+90000;
 const done=new Set();
 let failed=false;
 for(let i=0;i<4&&Date.now()<deadline;i++){
  for(const channel of ['renewal','event']){
   if(done.has(channel)||Date.now()>=deadline)continue;
   try{
    if(!deliverTutorQA_(channel,true))done.add(channel);
   }catch{
    failed=true;
    done.add(channel);
   }
  }
 }
 if(failed)throw Error('部分通知未完成，請核對派送紀錄');
}
