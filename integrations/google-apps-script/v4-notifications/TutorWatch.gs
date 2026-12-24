function tutorDigest_(props){
  const key=props.getProperty('TUTOR_DIGEST_KEY');
  if(!key||!/^[A-Za-z0-9_-]{43,128}$/.test(key))return '營運統計尚未連接。';
  try{
    const r=UrlFetchApp.fetch('https://tutor.rapid4grad.com/api/ops-digest',{
      method:'post',payload:'{}',contentType:'application/json',headers:{'x-tutor-digest':key},
      followRedirects:false,muteHttpExceptions:true
    });
    if(r.getResponseCode()!==200)throw Error();
    const d=JSON.parse(r.getContentText());
    if(!['joined','completed','teachers','activePlans','support','review','savedTables','expectedTables','allReview','lateGrants','lateChecks','pendingCancel'].every(k=>Number.isSafeInteger(d[k])&&d[k]>=0)
      ||![d.fromDay,d.throughDay].every(v=>/^\d{4}-\d\d-\d\d$/.test(v))||typeof d.backupFresh!=='boolean')throw Error();
    return [
      d.fromDay+' 至 '+d.throughDay+'（台灣時間）',
      '新增帳號 '+d.joined+'，完成課程 '+d.completed+' 堂，授課老師 '+d.teachers+' 人。',
      '目前有效訂閱 '+d.activePlans+'，待回覆 '+d.support+'，待核對催繳通知 '+d.review+'。',
      '全站維護（含測試）｜寄件待查 '+d.allReview+'，逾期授權 '+d.lateGrants+'，待取消訂閱 '+d.pendingCancel+'，測試排程待查 '+d.lateChecks+'。',
      '36 小時內有非空備份：'+(d.backupFresh?'是':'否'),
      '備份表數 '+d.savedTables+' ／ 現有表數 '+d.expectedTables+'。'+
      (d.savedTables===d.expectedTables?'仍須還原驗證。':'表數不符，請檢查。')
    ].join('\n');
  }catch{return '營運統計暫時無法讀取，請檢查管理中心。'}
}
function tutorWatch1220() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL,['https://www.googleapis.com/auth/script.external_request']);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000))return;
  try {
    const props=PropertiesService.getScriptProperties();
    if(Session.getEffectiveUser().getEmail()!==PropertiesService.getScriptProperties().getProperty('TUTOR_OPERATOR'))throw Error('管理員設定不符');
    const now=new Date();
    const today=Utilities.formatDate(now,'Asia/Taipei','yyyy-MM-dd');
    const hour=Number(Utilities.formatDate(now,'Asia/Taipei','HH'));
    const day=Date.parse(today)/86400000;
    // Leave the earlier, unverified monitoring period intact for audit.
    const state=JSON.parse(props.getProperty('tutorWatchVerified')||'{}');
    const checks=['/v2/index.html','/api/center-health','/api/ecpay-checkout','/api/ecpay-notify'];
    const failed=checks.filter((path,i)=>{
      try {
        const r=UrlFetchApp.fetch('https://tutor.rapid4grad.com'+path,{followRedirects:false,muteHttpExceptions:true});
        const body=r.getContentText();
        return i===0 ? r.getResponseCode()!==200||!body.includes('好好上課') :
          i===1 ? r.getResponseCode()!==200||body!=='ready' :
          r.getResponseCode()!==503||!/(disabled|closed_beta)/i.test(body);
      } catch(e){if(String(e.message).includes('script.external_request'))throw Error('監控缺少外部連線授權');return true;}
    });
    state.total=(state.total||0)+1;
    state.bad=(state.bad||0)+Number(failed.length>0);
    // Do not let an ongoing incident hide a new failure in another service.
    state.services=state.services||{};
    const alerts=[];
    for(const path of checks){
      if(!failed.includes(path)){delete state.services[path];continue;}
      const incident=state.services[path]||(state.services[path]={count:0});
      incident.count++;
      if(incident.count>=2&&!incident.notified)alerts.push(path);
    }
    state.last=state.last??day;
    const urgent=alerts.length>0;
    if(state.pending){
      // The Gmail request may have succeeded even if the final write failed.
      state.unconfirmed=(state.unconfirmed||0)+1;
      state.lastUnconfirmed=state.pending;
      delete state.pending;
    }
    const due=day-state.last>=3&&hour>=8;
    const save=()=>props.setProperty('tutorWatchVerified',JSON.stringify(state));
    save();
    console.log(JSON.stringify({failed,total:state.total,bad:state.bad,unconfirmed:state.unconfirmed||0}));
    if(!urgent&&!due)return;
    const cfg=v4InspectSender_();
    if(!cfg.senderAvailable||!(cfg.remainingRecipients>=1)||cfg.sender!=='tutor-notify@rapid4grad.com')throw Error('寄件設定未就緒');
    const title=[urgent?'連續兩次檢查異常':'',alerts.includes('/api/center-health')?'請核對登入、資料庫與備份狀態':'',due?'三日營運摘要':''].filter(Boolean).join('與');
    const digest=due?'\n\n'+tutorDigest_(props):'';
    const message=today+'｜網站、登入服務、資料庫及金流停用狀態\n檢查 '+state.total+' 次，異常 '+state.bad+' 次。\n目前需檢查：'+(failed.join('、')||'無')+'\nhttps://tutor.rapid4grad.com/v2/index.html';
    const review=state.unconfirmed?'\n前次有 '+state.unconfirmed+' 封寄件結果不明，最近一次為 '+state.lastUnconfirmed+'。請核對寄件備份，系統未自動重寄。':'';
    for(const path of alerts)state.services[path].notified=true;
    if(due){state.last=day;state.total=0;state.bad=0;}
    state.pending=today;
    save();
    GmailApp.sendEmail(Session.getEffectiveUser().getEmail(),'好好上課｜'+title,message+digest+review,{from:cfg.sender,name:'好好上課'});
    delete state.pending;
    delete state.unconfirmed;
    delete state.lastUnconfirmed;
    save();
  } finally {lock.releaseLock();}
}
function installTutorWatch1220(){
  tutorWatch1220();
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='tutorWatch1220'))
    ScriptApp.newTrigger('tutorWatch1220').timeBased().everyHours(1).create();
}
