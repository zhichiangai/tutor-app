// Only explicit QA recipients. Schedule installation is separate.
function tutorRecipientsQA_(p){
 const raw=p.getProperty('TUTOR_QA_RECIPIENTS');
 const list=raw===null||raw===undefined?[p.getProperty('RENEWAL_QA_RECIPIENT')]:JSON.parse(raw);
 if(!Array.isArray(list)||!list.length||list.length>8||
   list.some(v=>typeof v!=='string'||v.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v)))
   throw Error('請核對測試收件人設定');
 return new Set(list);
}
function processRenewalQA(){return deliverTutorQA_('renewal')}
function processEventQA(){return deliverTutorQA_('event')}
function deliverTutorQA_(channel,scheduled=false){
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(1000))return;
 try{
  const p=PropertiesService.getScriptProperties();
  if(scheduled&&!tutorScheduleReady_(p))return;
  if(channel==='event'&&p.getProperty('EVENT_QA_ENABLED')!=='true')return;
  const secret=p.getProperty('RENEWAL_QA_KEY');
  if(p.getProperty('RENEWAL_QA_ENABLED')!=='true'||!secret||!/^[A-Za-z0-9_-]{43,128}$/.test(secret))return;
  const call=(action,ticket)=>{
   const r=UrlFetchApp.fetch('https://tutor.rapid4grad.com/api/renewal-qa',{
    method:'post',contentType:'application/json',headers:{'x-renewal-key':secret},
    payload:JSON.stringify({action,ticket,channel}),followRedirects:false,muteHttpExceptions:true
   });
   if(r.getResponseCode()!==200)throw Error('通知服務暫時無法使用');
   return JSON.parse(r.getContentText()).result;
  };
  const journal=channel==='event'?'EVENT_QA_PENDING':'RENEWAL_QA_PENDING';
  const pending=p.getProperty(journal);
  if(pending){
   const prev=JSON.parse(pending);
   const ack=call(prev.outcome,prev.ticket);
   if(typeof ack!=='boolean')throw Error('無法確認回報');
   if(!ack)console.warn('通知回報未被接受，請核對派送紀錄');
   p.deleteProperty(journal);
   return true;
  }
  const recipients=tutorRecipientsQA_(p);
  const cfg=v4InspectSender_();
  if(!cfg.senderAvailable||!(cfg.remainingRecipients>(scheduled?10:0))||cfg.sender!=='tutor-notify@rapid4grad.com')return;
  const today=scheduled?Utilities.formatDate(new Date(),'Asia/Taipei','yyyy-MM-dd'):null;
  const budget=scheduled?JSON.parse(p.getProperty('TUTOR_QA_BUDGET')||'{}'):{};
  const used=budget.day===today?budget.used:0;
  if(!Number.isSafeInteger(used)||used<0||used>=40)return;
  const item=call('claim');
  if(!item)return;
  const ticket=item.attempt;
  const save=outcome=>p.setProperty(journal,JSON.stringify({ticket,outcome}));
  save('not_started');
  if(!recipients.has(item.recipient)){
   if(call('not_started',ticket)===true)p.deleteProperty(journal);
   return true;
  }
  let subject,body;
  if(channel==='event'){
   const templates=new Map([['student','您有新的學生邀請'],['parent','您有新的家長邀請'],
    ['request','您有新的連結申請，請到老師首頁核對'],
    ['turn','候補名額已釋出，請到預約時段確認期限'],['change','課表有更新'],['hour','課程將於一小時內開始'],['day','明天有課程'],['month','上個月的學習月報已可查看']]);
   if(!templates.has(item.kind))return;
   subject='【測試】好好上課｜'+templates.get(item.kind);
   body=templates.get(item.kind)+'。請使用收到這封信的帳號登入網站查看最新內容。\nhttps://tutor.rapid4grad.com/v2/index.html';
  }else{
   if(![1,3,7,30,60].includes(item.day)||!/^\d{4}-\d\d-\d\d$/.test(item.free_on) )return;
   subject='【測試】好好上課｜'+(item.day===60?'明天恢復免費版':'方案續訂提醒');
   body='這是平台訂閱測試，無需付款。\n\n方案到期後第 '+item.day+' 天，付費功能仍可使用。若尚未續訂，將於 '+item.free_on+' 恢復免費版，原有資料會保留。\n\n請登入網站確認方案，請勿透過電子郵件提供信用卡資料。\nhttps://tutor.rapid4grad.com/v2/index.html';
  }
  const verified=call('check',ticket);
  if(verified?.recipient!==item.recipient)return;
  if(channel==='event'&&['student','parent'].includes(item.kind)){
   if(verified.role!==item.kind||typeof verified.invite!=='string'||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(verified.invite))return;
   const role=item.kind==='student'?'學生':'家長';
   body='請用收到這封信的帳號登入，確認「以'+role+'身分連結課程」後再決定是否接受。開啟連結不會自動同意。若不認識邀請人，請勿接受或轉寄。\n\n查看邀請\nhttps://tutor.rapid4grad.com/v2/index.html#join-'+item.kind+'-'+verified.invite;
  }
  if(scheduled){
   if(!tutorScheduleReady_(p)||!tutorRecipientsQA_(p).has(item.recipient))return;
   p.setProperty('TUTOR_QA_BUDGET',JSON.stringify({day:today,used:used+1}));
  }
  save('unknown');
  GmailApp.sendEmail(item.recipient,subject,body,{from:cfg.sender,name:'好好上課'});
  save('sent');
  if(call('sent',ticket)===true)p.deleteProperty(journal);
  return true;
 }finally{lock.releaseLock()}
}
