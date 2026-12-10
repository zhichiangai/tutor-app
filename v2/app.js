Warning: truncated output (original token count: 61304)
Total output lines: 3666


/* 好好上課 V3 · GitHub Pages/Vercel + Supabase (live) / browser-only (preview).
 * Only the public Supabase URL/publishable key appear here. Never store service_role keys.
 */
import { expandSchedules, isVirtualOccurrence, findTimeConflicts, originalOccurrenceDate, matchesRecurrence } from "./scheduling.js";
import { monthAgendaMarkup, monthSummary } from "./calendar-view.js";
import { lessonAllocation, eligiblePeriodLessons, allocateOldestFirst, amount } from "./payment-ledger.js";
import { durationHours, actualDefaults, validateActual, isPaymentLocked } from "./lesson-actual.js";
import { createV4Connections } from "./v4-connections.js";
import { runSiteConfirmation } from "./site-confirm.js";
import { createV4AccountContacts } from "./v4-contacts.js";
import { exactCents, prepareCorrection } from "./payment-correction.js";
import { createV5PlanUI } from "./v5-plans.js";
import { createV5TeamUI } from "./v5-team.js";
import { createV5LearningUI } from "./v5-learning.js";
import { createV5BillingUI } from "./v5-billing.js";
import { createV56FamilyUI } from "./v56-family.js";
// Backend settings are resolved before the first Auth request. Production is
// delivered only by the hostname- and Vercel-environment-guarded config API.
const V4_PRODUCTION_HOST="tutor.rapid4grad.com";
const V4_PRODUCTION_REF="vctisuglfoxyuwlvyjee";
let V4_CONFIG=null,V4_CONFIG_VALID=false,SUPABASE_URL="",SUPABASE_PUBLISHABLE_KEY="";
let V4_CONFIG_INITIALIZED=false;
function validateV4Backend(config){
 const host=window.location?.hostname||"",protocol=window.location?.protocol||"";
 const publicKey=/^sb_publishable_[A-Za-z0-9_-]+$/.test(config?.publishableKey||"");
 if(protocol==="http:"&&["localhost","127.0.0.1"].includes(host))
  return (config?.environment==="production"&&config?.isolated===false&&config?.projectRef===V4_PRODUCTION_REF&&
   config?.url===`https://${V4_PRODUCTION_REF}.supabase.co`&&publicKey) ||
   config?.environment==="local"&&config?.isolated===true&&config?.projectRef==="local"&&
   /^http:\/\/(?:localhost|127\.0\.0\.1):54321$/.test(config?.url||"")&&
   (publicKey||/^eyJ[A-Za-z0-9._-]+$/.test(config?.publishableKey||""));
 if(protocol!=="https:"||!publicKey)return false;
 if(host===V4_PRODUCTION_HOST)return config?.environment==="production"&&config?.isolated===false&&
  config?.projectRef===V4_PRODUCTION_REF&&config?.url===`https://${V4_PRODUCTION_REF}.supabase.co`;
 return host.endsWith(".vercel.app")&&config?.environment==="preview"&&config?.isolated===true&&
  /^[a-z]{20}$/.test(config?.projectRef||"")&&config.projectRef!==V4_PRODUCTION_REF&&
  config?.url===`https://${config.projectRef}.supabase.co`;
}
async function initializeV4BackendConfig(){
 if(V4_CONFIG_INITIALIZED)return V4_CONFIG_VALID;
 const config=await window.V4_CONFIG_READY;
 if(!config||!validateV4Backend(config))throw Error(window.V4_CONFIG_ERROR||"此環境未通過資料庫隔離檢查，已停止登入。");
 V4_CONFIG=config;V4_CONFIG_VALID=true;SUPABASE_URL=config.url;SUPABASE_PUBLISHABLE_KEY=config.publishableKey;
 V4_CONFIG_INITIALIZED=true;
 return true;
}
// Keep OAuth callbacks on the maintained app without copying stale error or
// arbitrary query parameters into a new Google sign-in. The one explicitly
// supported deep link is the 64-character V4 invitation token.
function oauthRedirectUrl(){
 const target=new URL("/v2/index.html",window.location.origin);
 const invite=new URLSearchParams(window.location.search||"").get("v4invite");
 if(/^[a-f0-9]{64}$/.test(invite||""))target.searchParams.set("v4invite",invite);
 return target.href;
}
let oauthCallbackIssue="";
function captureOAuthCallbackError(){
 const current=typeof window==="undefined"?null:window.location;
 if(!current)return "";
 const query=new URLSearchParams(current.search||"");
 const fragment=String(current.hash||"").replace(/^#/,"");
 const fromFragment=/^(?:error|error_code|error_description)=/.test(fragment)
  ?new URLSearchParams(fragment):null;
 const params=query.has("error")||query.has("error_code")?query:fromFragment;
 if(!params||(!params.has("error")&&!params.has("error_code")))return "";
 const code=params.get("error_code")||"";
 const detail=params.get("error_description")||"";
 const expired=code==="bad_oauth_state"||/oauth state.*expir/i.test(detail);
 const issue=expired?
  "這次 Google 登入已逾時。請重新點選 Google 登入，並在帳號選擇畫面完成驗證。":
  "Google 登入沒有完成，請重新點選 Google 登入。";
 // A successful callback may contain a code/fragment required by supabase-js.
 // Never delete those fields; only scrub a known error callback.
 for(const key of ["error","error_code","error_description"])query.delete(key);
 const remaining=query.toString();
 const safePath=(current.pathname||"/v2/index.html")+(remaining?"?"+remaining:"")+
  (fromFragment?"":current.hash||"");
 window.history?.replaceState?.(null,"",safePath);
 return issue;
}

const STORAGE = "tutor_v2_preview_data_20261019";
const ROLE_STORAGE = "tutor_v2_role";
const ROLE_PENDING_STORAGE = "tutor_v2_role_pending";
const MODE_STORAGE = "tutor_v2_mode";
const WORKSPACE_MODE_STORAGE = "tutor_v5_workspace_mode";
const CALENDAR_MODE_STORAGE = "tutor_v22_calendar_mode";
const NAMES = ["日","一","二","三","四","五","六"];
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const asText = (s) => String(s??"");
const esc = (s) => asText(s).replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
const money = (n) => {const value=Number(n||0);return "NT$ "+value.toLocaleString("zh-TW",{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2})};
const num = (n) => Number(n||0);
const dateKey = (d) => {const x=new Date(d);return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0")};
const parseDate = (s) => new Date(asText(s).slice(0,10)+"T12:00:00");
const sameMonth = (s,d) => asText(s).slice(0,7)===dateKey(d).slice(0,7);
const prettyDate = (s) => {const d=parseDate(s);return (d.getMonth()+1)+"月"+d.getDate()+"日 週"+NAMES[d.getDay()]};
const timeLabel = (s) => asText(s).slice(0,5);
const tick = ()=>new Date();
const uid = ()=>crypto.randomUUID();
let client=null, activeUser=null, loading=false, teacherPreferences={};
let adminShortcutUser="",adminShortcutEnabled=false;
const state={mode:"live",workspaceMode:"personal",teamSection:"settings",enabledRoles:["teacher"],lessonRatings:{focus:null,mood:null},role:["teacher","parent","student"].includes(localStorage.getItem(ROLE_STORAGE))?localStorage.getItem(ROLE_STORAGE):"teacher",view:"home",month:new Date(new Date().getFullYear(),new Date().getMonth(),1),selected:dateKey(tick()),students:[],lessons:[],invites:[],guardians:[],requests:[],schedules:[],exceptions:[],editing:null,editingSchedule:null,changingLesson:null,calendarMode:"month",calendarRoleFilter:"all",studentCalendarMode:"month",recentChangesOpen:false,historyReadFailed:false,paymentBatches:[],paymentBatchItems:[],paymentCorrections:[],paymentCorrectionItems:[],profiles:[],workspaces:[],workspaceMembers:[],parentTeacherFilter:"all",studentInvites:[],studentLinks:[],studentLegacyInvites:[],managedStudentId:null,studentSearch:"",studentAccountFilter:"all",showArchivedStudents:false,studentPortal:{students:[],lessons:[],schedules:[]},sharedCourseDraft:null,sharedCourseHistory:{},receiptBatch:null,activeLesson:null,actualHoursManual:false,showQaAccounting:false,qaTags:{qaBatchIds:[],qaLessonIds:[],qaLegacyReceiptLessonIds:[]},qaClassificationReady:false};

// Older Node harnesses evaluate app.js with imports stripped. Keep the V4 adapter optional there.
const v4ConnectionUI=typeof createV4Connections==="function"?createV4Connections({getClient:()=>client,getUser:()=>activeUser,
 getRole:()=>state.role,getStudents:()=>state.students,getLinks:()=>state.guardians,getProfiles:()=>state.profiles,
 onChanged:async()=>{await refreshLive({withHistory:false});render()},notify:message=>toast(message)}):
 {render(){},clear(){},refresh(){},handleClick(){return false},handleSubmit(){return false}};
const v4ContactsUI=typeof createV4AccountContacts==="function"?createV4AccountContacts({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,notify:message=>toast(message)
}):{render(){},refresh(){},clear(){},handleClick(){return false},handleSubmit(){return false}};
// Older Node harnesses strip imports when evaluating app.js; keep optional.
const v5PlanUI=typeof createV5PlanUI==="function"?createV5PlanUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live"
}):{render(){},refresh(){},clear(){},canAddStudent(){return true}};
const v5TeamUI=typeof createV5TeamUI==="function"?createV5TeamUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 getOwnWorkspace:()=>myWorkspace(),notify:message=>toast(message)
}):{render(){},refresh(){},clear(){},handleSubmit(){return false},handleClick(){return false}};
const v5LearningUI=typeof createV5LearningUI==="function"?createV5LearningUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 notify:message=>toast(message)
}):{render(){},refresh(){},clear(){},handleSubmit(){return false},handleClick(){return false}};
const v5BillingUI=typeof createV5BillingUI==="function"?createV5BillingUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 notify:message=>toast(message)
 }):{render(){},refresh(){},clear(){},handleClick(){return false}};
const v56FamilyUI=typeof createV56FamilyUI==="function"?createV56FamilyUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 notify:message=>toast(message)
}):{render(){},refresh(){},clear(){},handleClick(){return false}};
function seed(){
 const today=tick(), base=new Date(today.getFullYear(),today.getMonth(),1);
 const demoStudents=[
  {id:"demo-s1",name:"小明",subject:"數學",hourly_rate:500,teacher_id:"demo-teacher"},
  {id:"demo-s2",name:"小安",subject:"英文",hourly_rate:600,teacher_id:"demo-teacher"},
  {id:"demo-s3",name:"小語",subject:"理化",hourly_rate:550,teacher_id:"demo-teacher"}
 ];
 const lessons=[]; let counter=1;
 for(let i=0;i<27;i+=3){const d=new Date(base.getFullYear(),base.getMonth(),i+2);if(d.getMonth()!==base.getMonth())break;
  const st=demoStudents[(i/3)%3],passed=dateKey(d)<dateKey(today);
  lessons.push({id:"demo-l"+counter++,owner_id:"demo-teacher",student_id:st.id,student:st.name,subject:st.subject,lesson_date:dateKey(d),start_time:((i%2)?"18:00":"19:00"),end_time:((i%2)?"19:30":"20:30"),hours:1.5,hourly_rate:st.hourly_rate,total_amount:st.hourly_rate*1.5,type:passed?"lesson":"planned",status:passed?(i%4===0?"老師已收到":"未付款"):"未付款",remarks:passed?"今日複習重點觀念，進度很穩定。":"",focus_rating:4,attitude_rating:5});
 }
 const upcoming=[1,3,6].map((offset,i)=>{const d=new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset),st=demoStudents[i];return {id:"demo-f"+i,owner_id:"demo-teacher",student_id:st.id,student:st.name,subject:st.subject,lesson_date:dateKey(d),start_time:i===0?"19:00":"18:00",end_time:i===0?"20:30":"19:30",hours:1.5,hourly_rate:st.hourly_rate,total_amount:st.hourly_rate*1.5,type:"planned",status:"未付款",remarks:""}});
 const prev=new Date(today.getFullYear(),today.getMonth()-1,23);
 const previousLesson={id:"demo-prev-unpaid",owner_id:"demo-teacher",student_id:"demo-s1",student:"小明",subject:"數學",lesson_date:dateKey(prev),start_time:"19:00",end_time:"20:30",hours:1.5,hourly_rate:500,total_amount:750,type:"lesson",status:"未付款",remarks:"跨月付款測試課程"};
 return {students:demoStudents,lessons:[...lessons,...upcoming,previousLesson],invites:[],guardians:demoStudents.map(s=>({student_id:s.id,guardian_id:"demo-parent",teacher_id:"demo-teacher"})),requests:[],
  schedules:[{id:"demo-rule-1",teacher_id:"demo-teacher",student_id:"demo-s3",subject:"理化",weekdays:[3,6],every_weeks:1,starts_on:dateKey(today),ends_on:dateKey(new Date(today.getFullYear(),today.getMonth()+3,today.getDate())),start_time:"16:00",end_time:"17:30",hourly_rate:550}],
  exceptions:[],paymentBatches:[],paymentBatchItems:[],paymentCorrections:[],paymentCorrectionItems:[]};
}
function saveDemo(){if(state.mode==="demo")localStorage.setItem(STORAGE,JSON.stringify({students:state.students,lessons:state.lessons,invites:state.invites,guardians:state.guardians,requests:state.requests,schedules:state.schedules,exceptions:state.exceptions,paymentBatches:state.paymentBatches,paymentBatchItems:state.paymentBatchItems}))}
function loadDemo(){try{const o=JSON.parse(localStorage.getItem(STORAGE)||"null")||seed();for(const k of ["students","lessons","invites","guardians","requests","schedules","exceptions","paymentBatches","paymentBatchItems"])state[k]=Array.isArray(o[k])?o[k]:(k==="schedules"?seed().schedules:[]);}catch{Object.assign(state,seed());}saveDemo();}
function visibleStudents(){
 if(state.role==="teacher")return state.students.filter(s=>state.mode==="demo"||s.teacher_id===activeUser?.id);
 const allowed=new Set(state.guardians.filter(g=>(state.mode==="demo"||g.guardian_id===activeUser?.id)
 &&(state.mode==="demo"||state.parentTeacherFilter==="all"||g.teacher_id===state.parentTeacherFilter)).map(g=>g.student_id));
 return state.students.filter(s=>allowed.has(s.id));
}
function calendarLessons(){
 const roles=state.calendarRoleFilter==="all"?enabledRoles():[state.calendarRoleFilter];
 const merged=new Map();
 for(const role of roles){
  if(!enabledRoles().includes(role))continue;
  const prior=state.role;
  state.role=role;
  let items=[];
  try{items=role==="student"?studentCalendarLessons():visibleLessons()}finally{state.role=prior}
  for(const item of items){
   const key=item.id||[item.lesson_date,item.student_id,item.start_time,item.type].join("|");
   const existing=merged.get(key);
   if(existing){existing.calendarRoles=[...new Set([...(existing.calendarRoles||[]),role])];continue}
   merged.set(key,{...item,calendarRoles:[role]});
  }
 }
 return [...merged.values()];
}
function visibleLessons(){
 const allowed=new Set(visibleStudents().map(s=>s.id));
 const stopped=new Map(state.schedules.filter(r=>r.cancelled_from).map(r=>[r.id,r.cancelled_from]));
 // A stopped recurring calendar shows no unfinished future sessions. Keep every original row in storage for audit.
 const real=state.lessons.filter(l=>allowed.has(l.student_id)
  && (state.role==="parent"||state.mode==="demo"||l.owner_id===activeUser?.id)
  && !(l.schedule_id&&l.type!=="lesson"&&l.scheduled_date&&stopped.has(l.schedule_id)
    && l.scheduled_date>=stopped.get(l.schedule_id)));
 const virtual=expandSchedules({schedules:state.schedules,exceptions:state.exceptions,lessons:real,allowedStudents:[...allowed],month:state.month,today:dateKey(tick())});
 return [...real,...virtual];
}
// Saved history is separate from this month's expanded future calendar.
function studentCourseCounts(studentId){
 const history=state.lessons.filter(l=>l.student_id===studentId&&
  (state.mode==="demo"||state.role==="parent"||l.owner_id===activeUser?.id));
 const today=dateKey(tick()),monthKey=String(state.month.getFullYear())+"-"+String(state.month.getMonth()+1).padStart(2,"0");
 const future=visibleLessons().filter(l=>l.student_id===studentId&&l.type==="planned"&&
   l.lesson_date>=today&&l.lesson_date.slice(0,7)===monthKey);
 return {completed:history.filter(l=>l.type==="lesson").length,
  leave:history.filter(l=>l.type==="leave").length,future:future.length};
}
function studentCourseSummary(studentId){
 const n=studentCourseCounts(studentId);
 return "已完成 "+n.completed+" 堂 · 本月未來預排 "+n.future+" 堂 · 已請假／取消 "+n.leave+" 堂";
}
function resolveLesson(id){return visibleLessons().find(l=>l.id===id)}
function studentFor(lesson){return state.students.find(s=>s.id===lesson.student_id)}
function isPast(s){return s<dateKey(tick())}
function typeLabel(l){return l.type==="leave"?"已請假":l.type==="planned"?"預排課程":"已上課"}
function statusLabel(l){if(l.type==="lesson"){
 if(officialQaTags().qaLessonIds.includes(l.id))return "QA 模擬課程（不列正式帳務）";
 if(officialQaTags().qaLegacyReceiptLessonIds.includes(l.id))return "QA 模擬收款（非銀行入帳）";
 const balance=lessonBalance(l);if(balance.pending>0&&balance.confirmed>0)return "部分已收／待確認";if(balance.pending>0)return balance.pending>=balance.total-0.005?"家長已付款":"部分付款待確認";if(balance.confirmed>0)return balance.confirmed>=balance.total-0.005?"老師已收到":"部分已收款"}return l.type==="moved"?"已改期":l.type==="leave"?(l.leave_source==="teacher"?"老師停課":"學生請假"):l.type==="planned"?"預計上課":l.status||"未付款"}
function pillClass(l){if(l.type==="lesson"){if(officialQaTags().qaLessonIds.includes(l.id)||
 officialQaTags().qaLegacyReceiptLessonIds.includes(l.id))return "";const b=lessonBalance(l);if(b.pending>0)return "pending";if(b.confirmed>=b.total-0.005&&b.total>0)return "paid"}return l.type==="moved"?"pending":l.type==="leave"?"leave":l.type==="planned"?"":l.status==="老師已收到"?"paid":l.status==="家長已付款"?"pending":""}
function officialQaTags(){
 const tagged=new Set(state.qaTags?.qaLessonIds||[]);
 const simulatedStudents=new Set(state.students.filter(s=>s.is_qa===true).map(s=>s.id));
 for(const lesson of state.lessons)if(simulatedStudents.has(lesson.student_id))tagged.add(lesson.id);
 return {qaBatchIds:state.qaTags?.qaBatchIds||[],
  qaLessonIds:[...tagged],
  qaLegacyReceiptLessonIds:state.qaTags?.qaLegacyReceiptLessonIds||[]};
}
function isQaBatch(batch){
 return Boolean(state.qaTags?.qaBatchIds?.includes(batch.id)||
  state.students.some(s=>s.id===batch.student_id&&s.is_qa===true)||
  batchLessons(batch).some(({lesson})=>lesson&&officialQaTags().qaLessonIds.includes(lesson.id)));
}
function lessonBalance(l){return lessonAllocation(l,state.paymentBatches,state.paymentBatchItems,state.requests,state.paymentCorrections,state.paymentCorrectionItems,officialQaTags())}
function inOfficialAccounting(l){return !studentFor(l)?.is_qa && !(state.qaTags?.qaLessonIds||[]).includes(l.id)}
function lessonSum(list){return list.filter(l=>l.type==="lesson").reduce((v,l)=>v+lessonBalance(l).total,0)}
function monthLessons(){return visibleLessons().filter(l=>sameMonth(l.lesson_date,state.month))}
function hourTotal(list){return list.filter(l=>l.type==="lesson").reduce((v,l)=>v+num(l.hours),0)}
function toast(message,duration=3500){
 const box=$("#toast");box.textContent=message;box.hidden=false;
 clearTimeout(toast.timer);toast.timer=setTimeout(()=>box.hidden=true,duration);
}
async function confirmSiteAction(options){
 const confirm=typeof window!=="undefined"&&window.__tutorSiteConfirm;
 if(typeof confirm!=="function"){
  toast("確認視窗尚未載入，為保護資料本次未執行操作");
  return false;
 }
 return confirm(options);
}
function readableWriteError(err){
 const message=typeof err==="string"?err:
  [err?.message,err?.details,err?.hint].find(v=>typeof v==="string"&&v.trim())||"伺服器未提供錯誤原因，請稍後再試";
 if(/時間衝突|撞期|重疊/.test(message))return "時間撞期："+message+"。請改選其他時段。";
 if(/版本已變更|剛被其他人修改|缺少版本/.test(message))return "課程已被其他人更新。請重新整理後再修改，避免覆蓋最新安排。";
 return message;
}
function sharedCourseError(message=""){
 const alert=$("#shared-course-error");
 if(alert){alert.textContent=message;alert.hidden=!message}
}
function setBusy(yes){
 loading=yes;
 $$("button[type=submit]").forEach(el=>{
  if(yes){el.dataset.wasDisabled=el.disabled?"1":"0";el.disabled=true;}
  else{el.disabled=el.dataset.wasDisabled==="1";delete el.dataset.wasDisabled;}
 });
}
function showModal(id){const dialog=$("#"+id);if(dialog&&!dialog.open)dialog.showModal()}
function closeModal(id){const dialog=$("#"+id);if(dialog?.open)dialog.close()}
(function enableScheduleSheetSwipeClose(){
 const head=$("#schedule-modal .modal-head");
 if(!head||typeof head.addEventListener!=="function")return;
 let startY=null;
 head.addEventListener("touchstart",event=>{startY=event.touches[0]?.clientY??null},{passive:true});
 head.addEventListener("touchend",event=>{
  const endY=event.changedTouches[0]?.clientY;
  if(startY!==null&&Number.isFinite(endY)&&endY-startY>90)closeModal("schedule-modal");
  startY=null;
 },{passive:true});
})();
const STUDENT_VIEWS=["student-today","student-calendar","student-learning"];
const TEAM_SECTIONS=new Set(["projects","learning","billing","settings"]);
let teamAccessLoadedFor="";
function isTeamWorkspace(){
 return state.role==="teacher"&&state.workspaceMode==="team"&&!!activeUser;
}
function restoreWorkspaceMode(){
 const id=activeUser?.id;
 state.workspaceMode=id&&localStorage.getItem(WORKSPACE_MODE_STORAGE+"_"+id)==="team"?"team":"personal";
 state.teamSection=state.workspaceMode==="team"?"projects":"settings";
}
function refreshWorkspacePanels(){
 if(state.role!=="teacher"||!activeUser||state.view!=="settings")return;
 const userId=activeUser.id;
 if(teamAccessLoadedFor!==userId){
  teamAccessLoadedFor=userId;
  void Promise.resolve(v5TeamUI.refresh()).then(()=>{
   if(activeUser?.id!==userId||state.view!=="settings")return;
   if(v5TeamUI.hasAccess?.()!==true&&state.workspaceMode==="team")setWorkspaceMode("personal");
   renderWorkspaceModeSettings();
  });
 }
 if(isTeamWorkspace()){
  if(state.teamSection==="learning")void v5LearningUI.refresh();
  if(state.teamSection==="billing")void v5BillingUI.refresh();
 }else void v5PlanUI.refresh();
}
function setWorkspaceMode(next){
 if(!["personal","team"].includes(next)||state.role!=="teacher"||
    !activeUser||authPhase!=="ready"||state.workspaceMode===next)return;
 if(next==="team"&&v5TeamUI.hasAccess?.()!==true){toast("尚未確認 Team 權限");return;}
 state.workspaceMode=next;
 state.teamSection=next==="team"?"projects":"settings";
 localStorage.setItem(WORKSPACE_MODE_STORAGE+"_"+activeUser.id,next);
 // A UI preference is not an entitlement. Clear earlier Team finance/roster
 // state before showing another workspace, even for the same Google user.
 v5TeamUI.clear();v5LearningUI.clear();v5BillingUI.clear();v56FamilyUI.clear();
 state.receiptBatch=null;state.activeLesson=null;
 // Switching workspace clears the cached Team entitlement/data. Force the
 // settings refresh to verify access again before exposing Team navigation.
 teamAccessLoadedFor="";
 setView("settings");
 toast(next==="team"?"已切換至 Team 團隊工作空間":"已切換至個人家教工作空間");
}
function setTeamSection(section){
 if(!isTeamWorkspace()||!TEAM_SECTIONS.has(section)||authPhase!=="ready")return;
 if(state.teamSection!==section){
  v5TeamUI.clear();v5LearningUI.clear();v5BillingUI.clear();
  state.teamSection=section;
  // Clearing the Team model invalidates the entitlement cache too. Otherwise
  // returning to Projects/Settings can leave the role scope empty and hide
  // authorised Team panels until a full page reload.
  teamAccessLoadedFor="";
 }
 setView("settings");
}
function renderWorkspaceModeSettings(){
 const eligible=state.role==="teacher"&&!!activeUser&&authPhase==="ready";
 const teamAllowed=eligible&&v5TeamUI.hasAccess?.()===true;
 $("#workspace-mode-card").classList.toggle("hidden",!eligible);
 document.querySelectorAll("[data-workspace-mode]").forEach(button=>{
  const allowed=button.dataset.workspaceMode==="team"?teamAllowed:eligible;
  button.classList.toggle("hidden",!allowed);
  button.setAttribute("aria-pressed",String(allowed&&button.dataset.workspaceMode===state.workspaceMode));
 });
 $("#team-workspace-intro").classList.toggle("hidden",!teamAllowed);
 document.querySelectorAll("[data-team-section]").forEach(button=>button.classList.toggle("hidden",!teamAllowed));
 const team=eligible&&state.workspaceMode==="team";
 $("#workspace-mode-message").textContent=team?
  "目前使用 Team；進入專案、課表或帳務仍須通過資料庫權限驗證。":
  "目前使用個人家教；原有 V4 課程、家長、學生與收付款功能不變。";
 const section=team?state.teamSection:"settings";
 const titles={projects:"Team 團隊與專案",learning:"Team 學生與課表",
  billing:"Team 帳務",settings:"設定"};
 $("#settings-page-eyebrow").textContent=team?"TEAM · 團隊工作空間":"SETTINGS · 個人偏好";
 $("#settings-page-title").textContent=titles[section];
 $("#settings-page-description").textContent=team&&section!=="settings"?
  "資料與個人家教分開；沒有被指派的專案或帳務不會開放。":
  "在設定管理帳號及使用模式，切換不會刪除課程或變更權限。";
 document.querySelectorAll("[data-team-section]").forEach(button=>{
  const selected=team&&button.dataset.teamSection===section;
  button.classList.toggle("active",selected);
  button.setAttribute("aria-current",selected?"page":"false");
 });
}
function normalizeView(view){
 if(isTeamWorkspace())return "settings";
 if(state.role==="student"){
  if(view==="settings")return "settings";
  if(view==="student")return "student-learning"; // previous internal route
  return STUDENT_VIEWS.includes(view)?view:"student-today";
 }
 return ["home","calendar","billing","students","settings"].includes(view)?view:"home";
}
function syncCurrentView(){
 state.view=normalizeView(state.view);
 const page=state.role==="student"&&state.view!=="settings"?"student":state.view;
 $$(".page-view").forEach(x=>x.classList.toggle("hidden",x.id!=="view-"+page));
 $$(".side-nav [data-view], .mobile-nav [data-view]").forEach(button=>{
  const selected=button.dataset.view===state.view;
  button.classList.toggle("active",selected);
  button.setAttribute("aria-current",selected?"page":"false");
 });
 $("#breadcrumb-name").textContent=({
  home:"今天",calendar:"課程月曆",billing:"收付款",students:"學生管理",settings:"設定",
  "student-today":"今天","student-calendar":"我的課表","student-learning":"學習紀錄"
 })[state.view]||"今天";
 if(state.role==="student"){
  for(const [panel,route] of [
   ["student-today-panel","student-today"],["student-calendar-panel","student-calendar"],
   ["student-learning-panel","student-learning"]]){
   $("#"+panel).classList.toggle("hidden",state.view!==route);
  }
 }
}
async function refreshSystemAdminShortcut(){
 const link=$("#system-admin-shortcut");
 if(!link||!activeUser||authPhase!=="ready"||state.role!=="teacher"||state.mode!=="live"){
  adminShortcutUser="";adminShortcutEnabled=false;link?.classList.add("hidden");return;
 }
 const userId=activeUser.id;
 link.classList.add("hidden");
 try{
  const {data,error}=await client.auth.getSession();
  const token=data?.session?.access_token;
  if(error||!token)throw Error("session_unavailable");
  const response=await fetch("/api/v5-admin?access=1",{cache:"no-store",credentials:"same-origin",
   headers:{authorization:"Bearer "+token},redirect:"error"});
  const answer=response.ok?await response.json():null;
  if(activeUser?.id!==userId||authPhase!=="ready")return;
  adminShortcutUser=userId;
  adminShortcutEnabled=answer?.authorized===true;
  link.classList.toggle("hidden",!adminShortcutEnabled);
 }catch{
  if(activeUser?.id===userId){adminShortcutUser=userId;adminShortcutEnabled=false;link.classList.add("hidden");}
 }
}
function setView(view){
 state.view=normalizeView(view);
 render();
 applyPreviewReadOnlyControls();
 // V4 personal views do not request Team records, and Team mode refreshes
 // only the currently selected, database-authorised section.
 refreshWorkspacePanels();
 if(state.view==="billing"&&state.role==="parent")void v56FamilyUI.refresh();
}
const VALID_ROLES=["teacher","parent","student"];
const ROLE_SUFFIX={teacher:"老師",parent:"家長",student:"同學"};
const ROLE_TITLE={teacher:"老師模式",parent:"家長模式",student:"學生模式"};
function normalizedRoles(list){
 const roles=Array.isArray(list)?list.filter(x=>VALID_ROLES.includes(x)):[];
 return VALID_ROLES.filter(x=>roles.includes(x));
}
function enabledRoles(){
 const selected=normalizedRoles(state.enabledRoles);
 return selected.length?selected:["teacher"];
}
// The role shown after login is a preference, not a permission grant. A pending
// local choice wins only when its cross-device save was interrupted.
function resolveLoginRole({remote,cached,pending,isStudent,guardian,invited}){
 if(pending&&state.enabledRoles.includes(cached))return cached;
 if(state.enabledRoles.includes(remote))return remote;
 if(state.enabledRoles.includes(cached))return cached;
 const discovered=[isStudent?"student":null,(guardian||invited)?"parent":null,"teacher",...state.enabledRoles];
 return discovered.find(role=>state.enabledRoles.includes(role))||"teacher";
}
function renderRoleSettings(){
 const modes=enabledRoles();
 $$('[data-role-choice]').forEach(item=>item.classList.toggle("hidden",!modes.includes(item.dataset.roleChoice)));
 $$('input[name="enabled-role"]').forEach(input=>input.checked=modes.includes(input.value));
 $("#role-indicator").setAttribute("aria-haspopup",String(modes.length>1));
 $("#settings-back-student").classList.toggle("hidden",state.role!=="student");
 const select=$("#default-login-role");
 if(select){
  select.innerHTML=modes.map(role=>'<option value="'+role+'">'+ROLE_TITLE[role]+'</option>').join("");
  select.value=modes.includes(state.preferredLoginRole)?state.preferredLoginRole:state.role;
 }
}
async function saveEnabledRoles(event){
 event.preventDefault();
 if(!activeUser||state.mode!=="live")return;
 const selected=normalizedRoles($$('input[name="enabled-role"]:checked').map(x=>x.value));
 if(!selected.length){toast("至少需要開啟一個使用模式");return}
 const ok=await persist(async()=>{
  assertResult(await client.from("profiles").update({enabled_roles:selected,roles_configured:true})
    .eq("id",activeUser.id).select("id").single());
 });
 if(!ok)return;
 state.enabledRoles=selected;
 if(!selected.includes(state.role)){
  state.role=selected[0];
  state.view=state.role==="student"?"student-today":"settings";
 }
 if(!selected.includes(state.preferredLoginRole)){
  const selectedRole=state.role,id=activeUser.id;
  state.preferredLoginRole=selectedRole;
  localStorage.setItem(ROLE_STORAGE+"_"+id,selectedRole);
  localStorage.setItem(ROLE_PENDING_STORAGE+"_"+id,"1");
  try{
   const saved=await queueLastRoleSave(selectedRole);
   if(saved&&activeUser?.id===id&&localStorage.getItem(ROLE_STORAGE+"_"+id)===selectedRole)
    localStorage.setItem(ROLE_PENDING_STORAGE+"_"+id,"0");
  }catch(error){console.error(error);toast("角色已儲存，但登入預設模式尚未完成同步");}
 }
 render();
 toast("已儲存模式設定；上方只顯示勾選的模式");
}
function userDisplayName(){
 const p=state.profiles.find(p=>p.id===activeUser?.id);
 return String(p?.display_name||activeUser?.user_metadata?.full_name||activeUser?.user_metadata?.name||"使用者")
  .trim().slice(0,80)||"使用者";
}
function roleFullName(){return userDisplayName()+ROLE_SUFFIX[state.role]}
async function saveLastRole(role){
 if(state.mode!=="live"||!activeUser)return;
 const id=activeUser.id;
 const {error}=await client.from("profiles").update({last_role:role}).eq("id",id).select("id").single();
 if(error)throw error;
 const mine=state.profiles.find(p=>p.id===id);if(mine)mine.last_role=role;
}
// Serialize preference updates so rapid mode switches cannot save out of order.
let lastRoleSaveQueue=Promise.resolve();
function queueLastRoleSave(role){
 const id=activeUser?.id;
 const pending=lastRoleSaveQueue.catch(()=>{}).then(async()=>{
  if(!id||signOutRequested||activeUser?.id!==id)return false;
  await saveLastRole(role);
  return true;
 });
 lastRoleSaveQueue=pending;
 return pending;
}
function setRole(role){
 if(!VALID_ROLES.includes(role)||!enabledRoles().includes(role))return;
 teamAccessLoadedFor="";
 const roleChanged=state.role!==role;
 state.role=role;
 restoreCalendarMode();
 if(roleChanged){
  state.recentChangesOpen=false;
  state.sharedCourseHistory={};
  // An invitation QR/link or an outgoing contact draft belongs to the
  // previous role, even when this Google account supports several roles.
  // Do not show it after switching teacher/parent/student views.
  v4ConnectionUI.clear();
  v4ContactsUI.clear();
  v5TeamUI.clear();v5LearningUI.clear();v5BillingUI.clear();
 }
 state.preferredLoginRole=role;
 const menu=$("#role-menu");menu.classList.add("hidden");$("#role-indicator").setAttribute("aria-expanded","false");
 const id=state.mode==="live"&&activeUser?activeUser.id:null;
 const storageKey=id?ROLE_STORAGE+"_"+id:ROLE_STORAGE;
 localStorage.setItem(storageKey,role);
 setView(role==="student"?"student-today":role==="teacher"&&state.workspaceMode==="team"?"settings":"home");
 if(roleChanged&&id&&(role==="teacher"||role==="parent")){
  // Refetch only the now-current role's server-owned connection history.
  void v4ConnectionUI.refresh();
  void v4ContactsUI.refresh();
 }
 if(roleChanged&&id){
  void loadSharedCourseHistory().then(()=>{
   if(activeUser?.id===id&&state.role===role)renderRecentChanges();
  }).catch(err=>console.warn("無法讀取最近變更",err));
 }
 if(id){
  localStorage.setItem(ROLE_PENDING_STORAGE+"_"+id,"1");
  queueLastRoleSave(role).then(saved=>{
   if(saved&&localStorage.getItem(storageKey)===role)
    localStorage.setItem(ROLE_PENDING_STORAGE+"_"+id,"0");
  }).catch(err=>{
   console.error(err);
   if(activeUser?.id===id)toast("模式已切換，但跨裝置同步失敗："+err.message);
  });
 }
 toast("已切換到"+ROLE_TITLE[role]);
}
async function changeDefaultLoginRole(){
 if(!activeUser||state.mode!=="live")return;
 const role=$("#default-login-role").value;
 if(!enabledRoles().includes(role))return;
 const id=activeUser.id;
 state.preferredLoginRole=role;
 localStorage.setItem(ROLE_STORAGE+"_"+id,role);
 localStorage.setItem(ROLE_PENDING_STORAGE+"_"+id,"1");
 try{
  const saved=await queueLastRoleSave(role);
  if(!saved||activeUser?.id!==id)return;
  if(localStorage.getItem(ROLE_STORAGE+"_"+id)===role)
   localStorage.setItem(ROLE_PENDING_STORAGE+"_"+id,"0");
  toast("已設定下次登入優先進入"+ROLE_TITLE[role]);
 }catch(err){
  console.error(err);
  if(activeUser?.id===id)toast("已儲存於這台裝置，跨裝置同步尚未完成");
 }
}
async function saveDisplayName(ev){
 ev.preventDefault();if(state.mode!=="live"||!activeUser){toast("請先 Google 登入以儲存姓名");return}
 const name=$("#profile-display-name").value.trim();
 if(!name||name.length>80){toast("請填寫 1 至 80 字的姓名");return}
 const ok=await persist(async()=>{
  const {error}=await client.from("profiles").update({display_name:name}).eq("id",activeUser.id).select("id").single();
  if(error)throw error;
 });
 if(ok)toast("已儲存姓名，三種模式將自動使用對應稱呼");
}
function myWorkspace(){return state.mode==="live"&&activeUser?state.workspaces.find(w=>w.owner_id===activeUser.id):null}
function requireTeacherWorkspace(){
 if(state.mode==="live"&&(!activeUser||!myWorkspace())){
  toast("請先建立自己的家教空間，再新增學生或課程");
  setView("settings");return false;
 }
 return true;
}
function workspaceTitle(id){return state.workspaces.find(w=>w.owner_id===id)?.name||"家教老師"}
function renderWorkspaceUI(){
 const live=state.mode==="live"&&!!activeUser, teacher=state.role==="teacher", ws=myWorkspace();
 $("#workspace-setup").classList.toggle("hidden",!(live&&teacher&&!ws));
 $("#workspace-account").classList.toggle("hidden",!live||!teacher);
 $("#workspace-create").classList.toggle("hidden",!!ws);
 $("#workspace-rename").classList.toggle("hidden",!ws);
 $("#workspace-description").textContent=ws?
  "更新家教空間名稱不會修改現有課程或家長權限。":
  "建立專屬空間後即可新增學生和課程；家長不需要建立空間。";
 if(ws&&document.activeElement!==$("#workspace-name"))$("#workspace-name").value=ws.name;
 const teachers=[...new Set(state.guardians.filter(g=>live&&g.guardian_id===activeUser.id).map(g=>g.teacher_id))];
 if(!teachers.includes(state.parentTeacherFilter))state.parentTeacherFilter="all";
 $("#parent-teacher-bar").classList.toggle("hidden",!live||teacher||teachers.length<2);
 $("#parent-teacher-select").innerHTML='<option value="all">全部老師</option>'+
  teachers.map(id=>'<option value="'+esc(id)+'">'+esc(workspaceTitle(id))+'</option>').join("");
 $("#parent-teacher-select").value=state.parentTeacherFilter;
}
async function ensureMyProfile(){
 if(!activeUser)return;
 const {data,error}=await client.from("profiles").select("id").eq("id",activeUser.id).maybeSingle();
 if(error)throw error;
 if(!data){
  const displayName=String(activeUser.user_metadata?.full_name||activeUser.user_metadata?.name||"使用者").trim().slice(0,80)||"使用者";
  const r=await client.from("profiles").insert({id:activeUser.id,display_name:displayName});
  if(r.error&&r.error.code!=="23505")throw r.error;
 }
}
async function saveMyWorkspace(rename=false){
 if(state.mode!=="live"||!activeUser||state.role!=="teacher"){toast("請先使用 Google 帳號登入老師身分");return}
 const ws=myWorkspace();
 if((rename&&!ws)||(!rename&&ws))return;
 const name=$("#workspace-name").value.trim();
 if(!name||name.length>80){toast("請輸入 1～80 字的家教空間名稱");return}
 const ok=await persist(async()=>{
  if(rename)assertResult(await client.from("workspaces").update({name}).eq("id",ws.id).select("id").single());
  else assertResult(await client.from("workspaces").insert({owner_id:activeUser.id,kind:"individual",name}).select("id").single());
 });
 if(ok){await loadTeacherPreferences();render();toast(rename?"空間名稱已更新":"家教空間已建立，現在可以新增學生")}
}
function previewBackendUnavailable(){
 return authPhase==="error"&&(window.location?.hostname||"").endsWith(".vercel.app")&&
  /Preview 尚未|預覽環境/.test(window.V4_CONFIG_ERROR||"");
}
// Read-only Preview enables navigation for visual QA, never simulated authorization.
// All data operations stay blocked by the missing validated backend.
const PREVIEW_SAFE_BUTTONS='[data-view], [data-team-section], #prev-month, #next-month, #billing-prev, #billing-next, #jump-today, #show-full-month, [data-calendar-mode]';
function isPreviewSafeControl(el){
 return Boolean(el?.matches?.(PREVIEW_SAFE_BUTTONS));
}
function applyPreviewReadOnlyControls(){
 if(!document.body?.classList?.contains?.("preview-readonly"))return;
 for(const el of document.querySelectorAll(".app-shell button, .app-shell input, .app-shell select, .app-shell textarea")){
  const allowed=el.tagName==="BUTTON"&&isPreviewSafeControl(el);
  el.disabled=!allowed;
  if(!allowed){
   el.title="預覽模式：未連接測試資料庫，不能操作";
   el.setAttribute("aria-disabled","true");
  }else{
   el.removeAttribute("aria-disabled");
   el.removeAttribute("title");
  }
 }
 for(const el of document.querySelectorAll('.app-shell [data-day][role="button"]')){
  el.tabIndex=-1;
  el.setAttribute("aria-disabled","true");
 }
}
let previewShellMode="personal";
function renderPreviewReadOnlyShell(){
 if(!previewBackendUnavailable()||!document.body.classList.contains("preview-readonly"))return;
 const team=previewShellMode==="team";
 document.body.classList.toggle("preview-team-shell",team);
 $("#preview-personal-shell").setAttribute("aria-pressed",String(!team));
 $("#preview-team-shell").setAttribute("aria-pressed",String(team));
 $("#connection-status").textContent="無資料唯讀預覽";
 $("#greeting-title").textContent=team?"Team 介面預覽":"個人家教介面預覽";
 $("#greeting-copy").textContent="未登入，沒有讀取學生、課程或帳務資料；禁止所有資料寫入。";
 const showPlan=!team&&state.view==="settings";
 $("#preview-plan-panel").classList.toggle("hidden",!showPlan);
 // Subscription prices belong to the explicitly selected no-data Preview only.
 // Never ship plan amounts as static markup in the signed-out/student DOM.
 const planRoot=$("#preview-plans");
 planRoot.replaceChildren();
 if(showPlan){
  const previewPlans=[
   ["Free","免費","累計學生 3 人 · 老師 1 位"],
   ["Plus","NT$99／月","累計學生 30 人 · 老師 1 位"],
   ["Team","NT$399／月","累計學生 100 人 · 老師 10 位"]
  ];
  for(const [name,price,seats] of previewPlans){
   const card=document.createElement("div");
   for(const [tag,value] of [["strong",name],["span",price],["small",seats]]){
    const label=document.createElement(tag);
    label.textContent=value;
    card.append(label);
   }
   planRoot.append(card);
  }
 }
 $("#preview-team-panel").classList.toggle("hidden",!team);
 if(team){
  const section=TEAM_SECTIONS.has(state.teamSection)?state.teamSection:"projects";
  const titles={projects:"Team 團隊與專案",learning:"Team 學生與課表",billing:"Team 帳務",settings:"Team 設定與切換"};
  $("#settings-page-title").textContent=titles[section];
  $("#settings-page-eyebrow").textContent="TEAM · 無資料預覽";
  $("#settings-page-description").textContent="只展示導航與結構，並未取得任何 Team 權限或資料。";
  $("#preview-team-title").textContent=titles[section];
  document.querySelectorAll("[data-team-section]").forEach(button=>{
   const selected=button.dataset.teamSection===section;
   button.classList.toggle("active",selected);
   button.setAttribute("aria-current",selected?"page":"false");
  });
 }else{
  $("#home-focus").textContent="尚無課程資料，僅供檢查版面與導覽。";
  $("#next-lesson").textContent="尚未連接隔離測試資料庫";
  $("#recent-lessons").textContent="沒有可預覽的課程";
  $("#mini-month").textContent="無資料預覽";
  $("#mini-calendar").textContent="請至課程月曆查看月份切換";
  $("#metrics").textContent="課程時數與金額需要登入驗證才能顯示。";
  $("#money-reminder").textContent="未讀取帳務資料";
  const year=state.month.getFullYear(),month=state.month.getMonth();
  const label=new Intl.DateTimeFormat("zh-TW",{year:"numeric",month:"long"}).format(state.month);
  $("#calendar-month").textContent=label;
  $("#billing-month").textContent=label;
  $("#month-overview").textContent="無資料預覽 · 未讀取任何課程";
  $("#agenda-list").textContent="尚未載入課程";
  $("#month-lesson-preview").textContent="沒有可預覽的課程";
  const offset=(new Date(year,month,1).getDay()+6)%7;
  const days=new Date(year,month+1,0).getDate();
  $("#calendar-grid").innerHTML=Array.from({length:offset+days},(_,i)=>
   i<offset?'<div class="calendar-cell outside" aria-hidden="true"></div>':
   '<div class="calendar-cell"><span class="day-number">'+(i-offset+1)+'</span></div>').join("");
  $("#billing-summary").textContent="尚未讀取任何金額，此處並非零元帳務。";
  $("#billing-student-summary").textContent="未登入，無學生帳務";
  $("#payment-batch-history").textContent="未登入，無付款紀錄";
  $("#billing-list").textContent="未登入，無課程及付款明細";
  $("#requests-list").textContent="尚無可預覽的申請";
  $("#student-grid").textContent="未登入，無學生資料";
 }
 applyPreviewReadOnlyControls();
}
function selectPreviewShellMode(mode){
 if(!previewBackendUnavailable()||!document.body.classList.contains("preview-readonly")||
   !["personal","team"].includes(mode))return;
 previewShellMode=mode;
 state.view=mode==="team"?"settings":"home";
 state.teamSection="projects";
 render();
}
function enterPreviewReadOnly(){
 if(!previewBackendUnavailable())return;
 // No simulated identity: clear cached rows and DOM before showing the preview.
 clearUserSessionState();
 activeUser=null;
 previewShellMode="personal";
 document.body.classList.add("preview-readonly");
 $("#preview-readonly-banner").hidden=false;
 render();
}
function canDismissAccountModal(){
 return (authPhase==="ready"&&!!activeUser)||
  (previewBackendUnavailable()&&document.body.classList.contains("preview-readonly"));
}
function renderAuthUI(){
 const waiting=authPhase==="checking";
 const failed=authPhase==="error";
 const previewUnavailable=previewBackendUnavailable();
 const oauthFailed=!waiting&&!failed&&!!oauthCallbackIssue;
 const identified=authPhase==="ready"&&!!activeUser;
 $("#login-heading").textContent=waiting?"正在為你準備好好上課":previewUnavailable?
  "預覽環境尚未開放登入":failed?"剛剛沒有成功開啟課程":
  oauthFailed?"Google 登入尚未完成":"歡迎來到好好上課";
 $("#login-description").textContent=waiting?
  "稍等一下，我們正在整理你的課程和學習紀錄。":
  previewUnavailable?"此預覽尚未連接獨立測試資料庫，不能登入或修改課程與帳務。":
  failed?"你的課程暫時無法顯示，請再試一次。":
  oauthFailed?oauthCallbackIssue:
  "老師安排課程、家長了解孩子的學習、學生回顧每次進步。從這裡開始就好。";
 $("#login-progress").hidden=!waiting;
 $("#google-login").hidden=waiting||failed||previewUnavailable;
 $("#email-login-form").hidden=waiting||failed||previewUnavailable;
 $("#login-retry").hidden=!failed||previewUnavailable;
 $("#login-preview-dismiss").hidden=!previewUnavailable;
 $("#login-help").hidden=waiting||failed;
 // OAuth and profile data are not resolved yet. Never label a previous or
 // cached role as the current account while authentication is still pending.
 const indicator=$("#role-indicator");
 indicator.disabled=!identified;
 if(!identified){
  const message=waiting?"正在確認登入身分":"尚未登入";
  $("#role-indicator-text").textContent=message;
  $("#role-indicator-icon").textContent="◌";
  indicator.setAttribute("aria-label",message);
  indicator.setAttribute("aria-expanded","false");
  $("#role-menu").classList.add("hidden");
 }
}
function render(){
 const role=state.role,teacher=role==="teacher",student=role==="student";
 const identified=authPhase==="ready"&&!!activeUser;
 const teamMode=identified&&teacher&&state.workspaceMode==="team";
 const adminLink=$("#system-admin-shortcut");
 const isAuthorizedAdmin=adminShortcutUser===activeUser?.id&&adminShortcutEnabled;
 adminLink?.classList.toggle("hidden",!(identified&&teacher&&isAuthorizedAdmin));
 document.body?.classList?.toggle("teacher-personal-workspace",identified&&teacher&&!teamMode);
 document.body?.classList?.toggle("teacher-team-workspace",teamMode);
 for(const section of TEAM_SECTIONS){
  document.body?.classList?.toggle("team-section-"+section,teamMode&&state.teamSection===section);
 }
 document.body?.classList?.toggle("auth-pending",authPhase==="checking");
 document.body?.classList?.toggle("student-mode",identified&&student);
 // Login initialization sets state.view directly; always sync the visible page
 // and highlighted tabs, not only when someone manually clicks navigation.
 syncCurrentView();
 const identity=authPhase==="checking"?"正在確認登入身分":identified?roleFullName():"尚未登入";
 $("#role-indicator-text").textContent=identified?identity+" · "+ROLE_TITLE[role]:identity;
 $("#role-indicator-icon").textContent=identified?(teacher?"◈":student?"✎":"♧"):"◌";
 $("#role-indicator").setAttribute("aria-label",identified?
  "目前使用："+identity+"，"+ROLE_TITLE[role]+"，點擊切換":identity);
 $$("[data-role-choice]").forEach(el=>el.setAttribute("aria-pressed",String(el.dataset.roleChoice===role)));
 $("#greeting-title").innerHTML=teamMode?"Team 協作，<em>一起把課上好。</em>":teacher?"今天的課程，<em>從這裡開始。</em>":student?"我的學習，<em>一步一步進步。</em>":"孩子的每堂課，<em>都在這裡。</em>";
 $("#greeting-copy").textContent=teamMode?"從側邊團隊選單管理專案、跨老師課表與應收；個人家教紀錄不會被變更。":teacher?"先看看今天的課程、需要補寫的紀錄，以及等你確認的收款。":student?"在這裡查看你的課表和老師的課後回饋。":"下一堂課、最新學習紀錄和付款狀態，不用再四處尋找。";
 $("#top-add").style.display=teacher&&!teamMode?"":"none";
 document.body?.classList?.toggle("login-required",authPhase!=="ready"||!activeUser);
 $("#connection-status").classList.toggle("live",authPhase==="ready"&&!!activeUser);
 $("#connection-status").innerHTML=authPhase==="checking"?"<i></i> 正在準備課程":
  authPhase==="error"?"<i></i> 課程暫時無法顯示":
  activeUser?"<i></i> 已登入":"<i></i> 尚未登入";
 renderAuthUI();
 $("#account-label").textContent=identity;
 $("#account-subtitle").textContent=authPhase==="checking"?"正在確認登入身分":identified?ROLE_TITLE[role]:"尚未登入";
 $("#avatar").textContent=identity.slice(0,1);
 $("#account-current").textContent=identified?activeUser.email:"尚未登入";
 if(document.activeElement!==$("#profile-display-name"))$("#profile-display-name").value=state.mode==="live"&&identified?userDisplayName():"";
 $("#profile-display-form").classList.toggle("hidden",!activeUser);
 renderRoleSettings();
 renderWorkspaceModeSettings();
 $("#settings-role-card").classList.toggle("hidden",!activeUser);
 v5PlanUI.render();
 v5TeamUI.render();
 v5LearningUI.render();
 v5BillingUI.render();
 v56FamilyUI.render();
 // The login gate is not a dashboard mode. Never rebuild payment summaries,
 // student records or lesson content when there is no verified active account.
 if(!identified){renderPreviewReadOnlyShell();return}
 // Role preference checkboxes are on the separate settings page.
 if(student){
  if(state.view==="settings"){
   renderWorkspaceUI();
   return;
  }
  renderStudentPortal();
  renderSharedPlanner();
  renderStudentCalendar();
  renderRecentChanges();
  renderStudentToday();
  return;
 }
 $("#view-student").classList.add("hidden");
 renderWorkspaceUI();
 const ls=monthLessons(),done=ls.filter(l=>l.type==="lesson"),pending=done.filter(l=>lessonBalance(l).confirmed < lessonBalance(l).total-0.005);
 const completed=done.filter(l=>lessonBalance(l).confirmed>=lessonBalance(l).total-0.005);
 const officialDone=done.filter(inOfficialAccounting);
 const unreceived=officialDone.reduce((sum,l)=>sum+lessonBalance(l).total-lessonBalance(l).confirmed,0);
 const received=officialDone.reduce((sum,l)=>sum+lessonBalance(l).confirmed,0);
 const metrics=teacher?[
 ["本月已完成","◷",String(done.length),"<small>堂課</small>","繼續累積每一份努力"],
 ["本月上課時數","☷",hourTotal(ls).toFixed(1),"<small>小時</small>","依已完成課程計算"],
 ["尚待收款","◈",money(unreceived),"","未完成收款的課程"]]:[
 ["本月已完成","◷",String(done.length),"<small>堂課</small>","查看孩子的學習足跡"],
 ["本月上課時數","☷",hourTotal(ls).toFixed(1),"<small>小時</small>","依已完成課程計算"],
 ["待確認費用","◈",money(lessonSum(pending)),"","依課程付款狀態計算"]];
 $("#metrics").innerHTML=metrics.map(([label,icon,value,unit,foot])=>'<article class="metric-card"><div class="metric-label">'+label+'</div><div class="metric-icon">'+icon+'</div><div class="metric-value">'+esc(value)+(unit||"")+'</div><div class="metric-footer">'+foot+'</div></article>').join("");
 $("#money-reminder").textContent=teacher?"本月已確認收到 "+money(received)+"。":"目前有 "+pending.length+" 筆課程等待付款或收款確認。";
 renderNext();renderRecent();renderMiniCalendar();renderFullCalendar();renderBilling();renderStudents();refreshDaySheet();renderSharedPlanner();renderRecentChanges();renderHomeFocus();
}
/* V3.5.4: answer a person's immediate questions before displaying the full dashboard.
   Figures use the same linked lessons / payment ledger already shown elsewhere. */
function renderHomeFocus(){
 const root=$("#home-focus"),parent=state.role==="parent",teacher=state.role==="teacher";
 $("#metrics").classList.toggle("hidden",parent);
 $("#home-grid").classList.toggle("hidden",parent);
 if(!activeUser||state.mode!=="live"||(!teacher&&!parent)){root.innerHTML="";return}
 const today=dateKey(tick());
 if(teacher){
  const lessons=visibleLessons().filter(l=>l.type!=="leave"&&l.type!=="moved");
  const todayLessons=lessons.filter(l=>l.lesson_date===today).sort((a,b)=>asText(a.start_time).localeCompare(asText(b.start_time)));
  const unfinished=state.lessons.filter(l=>l.owner_id===activeUser.id&&l.type==="lesson"
    &&sameMonth(l.lesson_date,tick())&&(!String(l.lesson_content||"").trim()
      ||l.focus_rating==null||l.mood_rating==null))
   .sort((a,b)=>String(b.lesson_date).localeCompare(String(a.lesson_date)));
  const unconfirmedBatches=state.paymentBatches.filter(b=>b.teacher_id===activeUser.id&&b.status==="pending"&&!isQaBatch(b));
  const unconfirmedRequests=state.requests.filter(r=>r.teacher_id===activeUser.id&&r.kind==="payment"&&r.status==="pending");
  const unconfirmed=unconfirmedBatches.length+unconfirmedRequests.length;
  const classDetail=todayLessons.length
   ?esc((studentFor(todayLessons[0])?.name||todayLessons[0].student||"學生")+" · "+(todayLessons[0].subject||"課程"))
    +" · "+esc(timeLabel(todayLessons[0].start_time))
   :"今天沒有安排課程";
  const notesAction=unfinished.length?
   '<button type="button" class="home-focus-link" data-action="open-lesson" data-id="'+esc(unfinished[0].id)+'">補寫課後紀錄 ↗</button>':
   '<button type="button" class="home-focus-link" data-view="calendar">查看課程月曆 ↗</button>';
  root.innerHTML='<div class="home-focus-heading"><div><p class="mini-label">今天先看看</p>'+
   '<h2>今天有什麼要處理？</h2><p>上課、課後紀錄與收款，從這裡就能開始。</p></div></div>'+
   '<div class="home-focus-grid">'+
   '<article class="home-focus-tile"><span class="home-focus-kicker">今天的課程</span><strong>'+
    todayLessons.length+' 堂</strong><p>'+classDetail+'</p>'+
    '<button type="button" class="home-focus-link" data-view="calendar" data-date="'+today+'">查看今天課程 ↗</button></article>'+
   '<article class="home-focus-tile"><span class="home-focus-kicker">待補寫的上課紀錄</span><strong>'+
    unfinished.length+' 堂</strong><p>'+(unfinished.length?"本月還有課後內容或評分尚未填寫。":"本月的課後紀錄都整理好了。")+
    '</p>'+notesAction+'</article>'+
   '<article class="home-focus-tile"><span class="home-focus-kicker">等你確認的收款</span><strong>'+
    unconfirmed+' 筆</strong><p>'+(unconfirmed?"有家長回報付款，等你核對。":"目前沒有待確認的付款回報。")+
    '</p><button type="button" class="home-focus-link" data-view="billing">查看收付款 ↗</button></article>'+
   '</div>';
  return;
 }
 const children=visibleStudents();
 const allowed=new Set(children.map(s=>s.id));
 const visible=visibleLessons().filter(l=>l.type!=="leave"&&l.type!=="moved");
 const next=visible.filter(l=>l.type==="planned"&&l.lesson_date>=today)
  .sort((a,b)=>(a.lesson_date+" "+asText(a.start_time)).localeCompare(b.lesson_date+" "+asText(b.start_time)))[0];
 const completed=state.lessons.filter(l=>allowed.has(l.student_id)&&l.type==="lesson")
  .sort((a,b)=>(b.lesson_date+" "+asText(b.start_time)).localeCompare(a.lesson_date+" "+asText(a.start_time)));
 const latest=completed[0];
 const monthRecords=completed.filter(l=>asText(l.lesson_date).slice(0,7)===today.slice(0,7));
 const balance=monthRecords.reduce((a,l)=>{const b=lessonBalance(l);a.available+=b.available;a.pending+=b.pending;a.confirmed+=b.confirmed;return a},
  {available:0,pending:0,confirmed:0});
 const nextName=next?esc((studentFor(next)?.name||next.student||"孩子")+" · "+(next.subject||"課程")):"還沒有下一堂課的安排";
 const nextTime=next?esc(prettyDate(next.lesson_date)+" · "+timeLabel(next.start_time)+"–"+timeLabel(next.end_time)):
  "有新的課程安排時，會顯示在這裡。";
 const content=latest?esc(latest.lesson_content||latest.remarks||"老師尚未填寫這堂課的學習內容。"):
  "完成上課後，老師寫下的學習重點就會出現在這裡。";
 const stars=latest?'<div class="home-focus-rating">專注度：'+compactStars(latest.focus_rating)+
  '　學生心情：'+compactStars(latest.mood_rating)+'</div>':"";
 const name=latest?esc((studentFor(latest)?.name||latest.student||"孩子")+" · "+(latest.subject||"課程")):"尚無學習紀錄";
 const childrenLine=children.length?'<p>已連結：'+children.map(s=>esc(s.name)).join("、")+'</p>':
  '<p>還沒有連結孩子的課程，請先接受老師的邀請。</p>';
 root.innerHTML='<div class="home-focus-heading"><div><p class="mini-label">孩子的學習，一目了然</p>'+
  '<h2>孩子最近的課程安排</h2><p>下一堂什麼時候上課、最近學了什麼、費用處理到哪裡。</p>'+childrenLine+
  '</div><button type="button" class="home-focus-heading-link" data-view="students">查看孩子的學習 ↗</button></div>'+
  '<div class="home-parent-grid"><article class="home-focus-tile home-parent-next"><span class="home-focus-kicker">下一堂課</span>'+
   '<strong class="home-focus-lesson-name">'+nextName+'</strong><p>'+nextTime+'</p>'+
   '<button type="button" class="home-focus-link" data-view="calendar"'+(next?' data-date="'+esc(next.lesson_date)+'"':'')+
   '>查看課程安排 ↗</button></article>'+
  '<article class="home-focus-tile home-parent-learning"><span class="home-focus-kicker">最近一次學習</span>'+
   '<strong class="home-focus-lesson-name">'+name+'</strong><p>'+content+'</p>'+stars+
   '<button type="button" class="home-focus-link" data-view="students">查看完整學習紀錄 ↗</button></article>'+
  '<article class="home-focus-tile home-parent-payment"><span class="home-focus-kicker">本月費用</span>'+
   '<div class="home-payment-lines"><div><span>尚待回報付款</span><strong>'+money(balance.available)+
   '</strong></div><div><span>已回報，等老師確認</span><strong>'+money(balance.pending)+
   '</strong></div><div><span>老師已確認收到</span><strong>'+money(balance.confirmed)+
   '</strong></div></div><button type="button" class="home-focus-link" data-view="billing">查看付款紀錄 ↗</button></article></div>';
}
function rowHTML(l,full=false,readOnly=false){
 const s=studentFor(l),name=s?.name||l.student||"學生",p=pillClass(l);
 const actions=readOnly?"":state.role==="teacher"?(
  (l.type==="planned"?'<button class="mini-action" data-action="complete" data-id="'+esc(l.id)+'">完成上課</button>':"")+
  (l.type==="lesson"&&l.status==="家長已付款"&&!state.paymentBatchItems.some(i=>i.lesson_id===l.id)?'<button class="mini-action" data-action="received" data-id="'+esc(l.id)+'">確認單堂收款</button>':"")+
  (full && l.type!=="moved"?'<button class="mini-action" data-action="edit" data-id="'+esc(l.id)+'">編輯</button><button class="mini-action" data-action="change-lesson" data-id="'+esc(l.id)+'">改期／請假</button>'+(l.type==="planned"&&!lessonLocked(l)?'<button class="mini-action" data-action="cancel-lesson" data-id="'+esc(l.id)+'">取消課程</button>':"")+((l.type==="leave"||l.moved_from||(l.schedule_id&&l.scheduled_date&&l.lesson_date!==l.scheduled_date))?'<button class="mini-action" data-action="restore-lesson" data-id="'+esc(l.id)+'">恢復原安排</button>':""):(full&&l.type==="moved"?'<button class="mini-action" data-action="restore-lesson" data-id="'+esc(l.id)+'">還原原日期</button>':""))+
  (full&&l.type==="lesson"&&!isVirtualOccurrence(l)?'<button class="mini-action" data-action="toggle-estimated" data-id="'+esc(l.id)+'">'+(l.time_accur…31304 tokens truncated…?"teacher_leave":"student_leave",null,"課後補登 "+label)});
 }else{
  ok=await updateLesson(lesson.id,{type:"leave",leave_source:source,actual_start_time:null,actual_end_time:null,actual_hours:null,hours:0,total_amount:0},"已記錄"+label);
 }
 if(ok!==false)closeModal("lesson-modal");
}
async function submitParentLessonRequest(kind){
 const lesson=resolveLesson(state.activeLesson);
 if(!lesson||state.role!=="parent"||lessonLocked(lesson))return;
 if(kind==="time_correction"&&(isVirtualOccurrence(lesson)||lesson.type!=="lesson")){toast("此課程尚未有實際上課紀錄");return}
 let fields={};
 if(kind==="time_correction"){
  try{
   const v=lessonFormValues();
   fields={requested_actual_start_time:v.actual_start_time,requested_actual_end_time:v.actual_end_time,requested_actual_hours:v.actual_hours};
  }catch(e){toast(e.message);return}
 }
 if(state.requests.some(r=>r.status==="pending"&&r.kind===kind
   &&(r.lesson_id===lesson.id||(isVirtualOccurrence(lesson)&&r.schedule_id===lesson.schedule_id&&r.scheduled_date===lesson.scheduled_date)))){
  toast("這堂課已有待老師確認的相同申請");return;
 }
 const data={kind,status:"pending",note:$("#lesson-parent-note").value.trim(),lesson_id:isVirtualOccurrence(lesson)?null:lesson.id,
  schedule_id:isVirtualOccurrence(lesson)?lesson.schedule_id:null,scheduled_date:isVirtualOccurrence(lesson)?lesson.scheduled_date:null,
  parent_id:activeUser?.id||"demo-parent",teacher_id:lesson.owner_id,student_id:lesson.student_id,...fields};
 const ok=await persist(async()=>{
  if(state.mode==="demo")state.requests.push({id:uid(),created_at:new Date().toISOString(),...data});
  else assertResult(await client.from("family_requests").insert(data));
 });
 if(ok){closeModal("lesson-modal");toast("已提交"+(kind==="leave"?"請假":"時間更正")+"申請，等待老師確認")}
}

function refreshDaySheet(){
 if(!$("#day-modal").open)return;
 const date=state.selected,items=visibleLessons().filter(l=>l.lesson_date===date).sort((a,b)=>asText(a.start_time).localeCompare(asText(b.start_time)));
 $("#day-modal-title").textContent=prettyDate(date);
 $("#day-modal-subtitle").textContent=items.length?"這一天有 "+items.filter(l=>l.type!=="moved").length+" 堂課，點選下方按鈕直接管理。":"目前沒有排課，可以新增單次課程或設定固定時段。";
 $("#day-modal-lessons").innerHTML=items.length?items.map(l=>rowHTML(l,true)).join(""):'<div class="empty">今天沒有安排課程，不需要額外標記不上課。</div>';
 $("#day-add-lesson").classList.toggle("hidden",state.role!=="teacher");
 $("#day-add-rule").classList.toggle("hidden",state.role!=="teacher");
}
function openDay(day){
 state.selected=day;state.month=new Date(parseDate(day).getFullYear(),parseDate(day).getMonth(),1);
 render();
 // On phones the complete, wrapping daily agenda is the detail view.
 // Do not cover it with the desktop single-lesson or day modal.
 if(window.matchMedia("(max-width:650px)").matches){
  $("#view-calendar>.agenda-card")?.scrollIntoView({behavior:"smooth",block:"nearest"});
  return;
 }
 const options=visibleLessons().filter(l=>l.lesson_date===day&&l.type!=="moved");
 if(options.length===1){openLessonPopup(options[0].id);return}
 refreshDaySheet();showModal("day-modal");refreshDaySheet();
}
function scheduleRuleLabel(rule){
 const days=(rule.weekdays||[]).map(d=>"週"+["","一","二","三","四","五","六","日"][d]).join("、");
 const name=state.students.find(s=>s.id===rule.student_id)?.name||"學生";
 return name+" · "+rule.subject+"｜"+(rule.every_weeks===2?"雙週":"每週")+" "+days+" "+timeLabel(rule.start_time)+"–"+timeLabel(rule.end_time);
}
function renderScheduleRules(){
 const st=state.schedules.filter(r=>state.mode==="demo"||r.teacher_id===activeUser?.id);
 $("#schedule-rules-list").innerHTML=st.length?'<div class="schedule-rules-title">目前固定課表（'+st.length+' 組）</div>'+st.map(r=>
  '<div class="schedule-rule-row"><div><strong>'+esc(scheduleRuleLabel(r))+'</strong><small>'+esc(r.starts_on)+' 起'+(r.ends_on?' · 至 '+esc(r.ends_on):' · 長期')+(r.cancelled_from?' · '+esc(r.cancelled_from)+' 起已停止':'')+'</small></div><button type="button" class="mini-action" data-action="edit-rule" data-id="'+esc(r.id)+'">編輯</button><button type="button" class="mini-action" data-action="stop-rule" data-id="'+esc(r.id)+'">'+(r.cancelled_from?'已停止':'停止')+'</button></div>').join(""):'<div class="helper-note">目前沒有固定課表。選擇學生與日期，設定一次即可。</div>';
}
function openSchedule(rule=null,showList=false){
 if(state.role!=="teacher"){toast("請先切換老師模式");return}
 const st=visibleStudents();if(!st.length){toast("請先建立學生資料");showModal("student-modal");return}
 closeModal("day-modal");
 const managing=showList===true&&!rule;
 state.editingSchedule=rule?.id||null;
 $("#schedule-form-title").textContent=managing?"管理固定課表":rule?"調整固定課表":"新增固定課表";
 $("#schedule-dialog-description").textContent=managing?"先選擇一組課表進行調整，或新增一組固定時段。":rule?"選擇要變更的時段與生效範圍；歷史課程與已付款紀錄會保留。":"只設定一次，就能自動出現在未來月曆。";
 $("#schedule-manage-view").classList.toggle("hidden",!managing);
 $("#schedule-editor-fields").classList.toggle("hidden",managing);
 $("#schedule-scope").classList.toggle("hidden",!rule);
 $("#schedule-student").innerHTML=st.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.name)+'</option>').join("");
 $("#schedule-student").value=rule?.student_id||
  (st.some(x=>x.id===teacherPreferences.lastStudentId)?teacherPreferences.lastStudentId:st[0].id);
 const d=teacherStudentDefaults($("#schedule-student").value);
 $("#schedule-subject").value=rule?.subject||d.subject;
 refreshFormOptions($("#schedule-student").value);
 $("#schedule-frequency").value=String(rule?.every_weeks||Number(teacherPreferences.lastRepeat==="biweekly"?2:1));
 $("#schedule-start").value=rule? (rule.starts_on>dateKey(tick())?rule.starts_on:dateKey(tick())):state.selected;
 $("#schedule-time-start").value=timeLabel(rule?.start_time||d.start);
 $("#schedule-time-end").value=timeLabel(rule?.end_time||d.end);
 $("#schedule-rate").value=rule?.hourly_rate??d.rate;
 $("#schedule-end-date").value=rule?.ends_on||"";
 const initWeekday=rule?.weekdays?.map(Number)||
  (Array.isArray(teacherPreferences.lastWeekdays)&&teacherPreferences.lastWeekdays.length
   ?teacherPreferences.lastWeekdays:[((parseDate(state.selected).getDay()+6)%7)+1]);
 Array.from(document.querySelectorAll("#schedule-weekdays input")).forEach(i=>i.checked=initWeekday.includes(Number(i.value)));
 syncRecurringWeekdays("schedule-start","schedule-weekdays","schedule-weekday-hint");
 $$('input[name="schedule-scope"]').forEach(r=>r.checked=r.value==="future");
 renderScheduleRules();showModal("schedule-modal");
}
function getScheduleForm(){
 const student_id=$("#schedule-student").value,subject=$("#schedule-subject").value.trim();
 const weekdays=$$("#schedule-weekdays input:checked").map(x=>Number(x.value)).sort((a,b)=>a-b);
 const every_weeks=Number($("#schedule-frequency").value),starts_on=$("#schedule-start").value;
 const ends_on=$("#schedule-end-date").value||null;
 const start_time=$("#schedule-time-start").value,end_time=$("#schedule-time-end").value;
 const hourly_rate=Number($("#schedule-rate").value);
 if(!student_id||!subject||!weekdays.length)throw Error("請選擇學生、科目及至少一個上課日");
 if(!starts_on||ends_on&&ends_on<starts_on)throw Error("請確認固定課表的開始與結束日期");
 if(!start_time||!end_time||start_time>=end_time)throw Error("結束時間必須晚於開始時間");
 if(!Number.isFinite(hourly_rate)||hourly_rate<0)throw Error("請輸入有效的鐘點費");
 if(![1,2].includes(every_weeks))throw Error("排課頻率不正確");
 return {student_id,subject,weekdays,every_weeks,starts_on,ends_on,start_time,end_time,hourly_rate};
}
function scheduleConflicts(candidate,editedRule=null){
 const preview=expandSchedules({schedules:[{...candidate,id:"preview-rule",teacher_id:activeUser?.id||"demo-teacher"}],lessons:[],exceptions:[],allowedStudents:[candidate.student_id],month:parseDate(candidate.starts_on),today:candidate.starts_on});
 return preview.filter(x=>x.type==="planned"&&x.lesson_date>=candidate.starts_on&&x.lesson_date<=dateKey(new Date(parseDate(candidate.starts_on).getFullYear(),parseDate(candidate.starts_on).getMonth()+2,parseDate(candidate.starts_on).getDate())))
  .flatMap(v=>findTimeConflicts(visibleLessons().filter(l=>l.schedule_id!==editedRule?.id),v).map(existing=>({day:v.lesson_date,lesson:existing}))).slice(0,6);
}
async function submitSchedule(event){
 event.preventDefault();if(state.role!=="teacher")return;
 let data;try{data=getScheduleForm()}catch(err){toast(err.message);return}
 const old=state.schedules.find(s=>s.id===state.editingSchedule);
 const choice=$('input[name="schedule-scope"]:checked')?.value||"future";
 const effective=data.starts_on;
 if(old&&choice==="all")data.starts_on=old.starts_on;
 if(old&&choice==="future"&&effective<dateKey(tick())&&effective!==old.starts_on){toast("從這堂以後修改只能選今天或未來的日期");return}
 if(data.ends_on&&data.ends_on<data.starts_on){toast("結束日期不可早於開始日期");return}
 const conflict=scheduleConflicts(data,old);
 if(conflict.length&&!confirm("這組固定課表有 "+conflict.length+" 個可能重疊的時段（例如 "+prettyDate(conflict[0].day)+"）。仍要建立嗎？"))return;
 if(old&&choice==="future"&&effective<old.starts_on){toast("生效日期不能早於原課表的開始日期");return}
 if(old&&choice==="future"&&old.ends_on&&effective>old.ends_on){toast("生效日期超過原課表的結束日期");return}
 const ok=await persist(async()=>{
  if(old){
   if(choice==="future"&&effective>old.starts_on){
    if(state.mode==="demo"){
      const until=new Date(parseDate(effective));until.setDate(until.getDate()-1);
      old.ends_on=dateKey(until);
      state.schedules.push({...data,id:uid(),teacher_id:old.teacher_id});
    }else assertResult(await client.rpc("split_recurring_schedule",{
      p_id:old.id,p_effective:effective,p_student_id:data.student_id,p_subject:data.subject,
      p_weekdays:data.weekdays,p_every_weeks:data.every_weeks,p_end_date:data.ends_on,
      p_start_time:data.start_time,p_end_time:data.end_time,p_hourly_rate:data.hourly_rate
    }));
   }else {
    // Editing the whole rule changes only projected dates. Stored lesson payments are not overwritten.
    if(state.mode==="demo")Object.assign(old,data);
    else assertResult(await client.from("recurring_schedules").update(data).eq("id",old.id).select("id").single());
   }
  }else{
   const row={...data,teacher_id:activeUser?.id||"demo-teacher"};
   if(state.mode==="demo")state.schedules.push({id:uid(),...row});
   else assertResult(await client.from("recurring_schedules").insert(row));
  }
 });
 if(ok){await rememberTeacherForm({studentId:data.student_id,subject:data.subject,rate:data.hourly_rate,
   start:data.start_time,end:data.end_time,repeat:data.every_weeks===2?"biweekly":"weekly",weekdays:data.weekdays});
  closeModal("schedule-modal");toast("固定課表已儲存；未來日期會自動顯示")}
}
async function cancelFutureSchedule(rule,from){
 const effective=from>rule.starts_on?from:rule.starts_on;
 if(state.lessons.some(l=>l.schedule_id===rule.id&&l.scheduled_date>=effective&&l.type==="planned"&&lessonLocked(l))){
  toast("未來排課已有待確認的付款或帳務，請先完成對帳");return false;
 }
 return persist(async()=>{
  if(state.mode==="demo"){
   rule.cancelled_from=!rule.cancelled_from||effective<rule.cancelled_from?effective:rule.cancelled_from;
   for(const l of state.lessons.filter(l=>l.schedule_id===rule.id&&l.scheduled_date>=rule.cancelled_from&&l.type==="planned")){
    Object.assign(l,{type:"leave",leave_source:"teacher",hours:0,total_amount:0,
     actual_start_time:null,actual_end_time:null,actual_hours:null,remarks:l.remarks||"已取消後續排課"});
   }
  }else assertResult(await client.rpc("cancel_recurring_schedule",{p_schedule_id:rule.id,p_from:effective}));
 });
}
async function stopSchedule(id){
 const rule=state.schedules.find(r=>r.id===id);
 if(!rule||state.role!=="teacher")return;
 const from=dateKey(tick())>rule.starts_on?dateKey(tick()):rule.starts_on;
 if(rule.ends_on&&from>rule.ends_on){toast("這組固定課表已經結束");return}
 if(rule.cancelled_from&&from>=rule.cancelled_from){toast("這組課表已停止排課");return}
 if(!confirm("確定停止「"+scheduleRuleLabel(rule)+"」從 "+from+" 起的未來排課？已完成及付款紀錄保留。"))return;
 const ok=await cancelFutureSchedule(rule,from);
 if(ok){renderScheduleRules();toast("已停止未來排課，歷史紀錄完整保留")}
}
function updateCancelImpact(){
 const lesson=resolveLesson(state.cancelLessonId);if(!lesson)return;
 const scope=$('input[name="cancel-scope"]:checked')?.value||"one";
 const rule=state.schedules.find(r=>r.id===lesson.schedule_id);
 const day=originalOccurrenceDate(lesson);
 const descriptions={one:"只取消這一堂，其餘日期照常；月曆保留已取消紀錄。",
  future:"從 "+day+" 起停止這組課程的後續排課，已完成和已付款的歷史不受影響。",
  all:"停止「"+(rule?scheduleRuleLabel(rule):"這組固定課表")+"」全部未完成的排課，歷史紀錄保留。",
  delete:"只刪除這筆尚未完成、尚未進入帳務的誤建單次課程。"};
 $("#cancel-impact").textContent=descriptions[scope];
 $("#cancel-submit").textContent=scope==="delete"?"確認刪除誤建課程":scope==="one"?"確認取消這一堂":"確認停止固定課表";
}
function openCancel(lesson){
 if(!lesson||state.role!=="teacher")return;
 const rule=state.schedules.find(r=>r.id===lesson.schedule_id);
 const completed=lesson.type==="lesson";
 if(lessonLocked(lesson)){toast("這堂課已進入付款流程，請先完成對帳");return}
 if(completed&&!rule){toast("已完成的單次課程不能直接刪除，請保留帳務歷史");return}
 if(lesson.type==="leave"||lesson.type==="moved"){toast("已經取消或改期的課程，請使用還原功能");return}
 state.cancelLessonId=lesson.id;
 $("#cancel-lesson-description").textContent=(studentFor(lesson)?.name||"學生")+" · "+(lesson.subject||"課程")+" · "+prettyDate(lesson.lesson_date);
 $$("[data-repeat-scope]").forEach(el=>el.classList.toggle("hidden",!rule));
 $("#cancel-delete-option").classList.toggle("hidden",!!rule||isVirtualOccurrence(lesson)||completed);
 const one=$('input[name="cancel-scope"][value="one"]');
 one.disabled=completed;
 if(completed&&rule)$('input[name="cancel-scope"][value="future"]').checked=true;
 else one.checked=true;
 closeModal("lesson-modal");closeModal("day-modal");updateCancelImpact();showModal("cancel-modal");
}
async function submitCancel(ev){
 ev.preventDefault();
 const lesson=resolveLesson(state.cancelLessonId);if(!lesson||state.role!=="teacher")return;
 const scope=$('input[name="cancel-scope"]:checked')?.value||"one";
 const rule=state.schedules.find(r=>r.id===lesson.schedule_id);
 if(lessonLocked(lesson)){toast("這堂課已進入付款流程，不能直接取消");return}
 if(["future","all"].includes(scope)&&!rule){toast("找不到固定課表，請重新整理");return}
 if(lesson.type==="lesson"&&["one","delete"].includes(scope)){toast("已完成課程不能直接取消或刪除");return}
 if(scope==="delete"&&(lesson.schedule_id||isVirtualOccurrence(lesson)||lesson.type!=="planned")){toast("只可刪除誤建的未完成單次課程");return}
 if(["future","all"].includes(scope)&&!confirm("確定停止「"+scheduleRuleLabel(rule)+"」的"+(scope==="all"?"整組":"所選日期以後")+"課程？已完成及付款紀錄會保留。"))return;
 let ok=false;
 if(["future","all"].includes(scope)){
  ok=await cancelFutureSchedule(rule,scope==="all"?rule.starts_on:originalOccurrenceDate(lesson));
 }else if(scope==="delete"){
  if(state.requests.some(r=>r.lesson_id===lesson.id)){toast("此課程已有家長申請紀錄，請改成取消");return}
  ok=await persist(async()=>{
   if(state.mode==="demo")state.lessons=state.lessons.filter(l=>l.id!==lesson.id);
   else assertResult(await client.from("lesson_records").delete().eq("id",lesson.id).eq("owner_id",activeUser.id).select("id").single());
  });
 }else if(scope==="one"){
  if(lesson.type!=="planned"){toast("只可取消尚未完成的課程");return}
  ok=await persist(async()=>{
   if(isVirtualOccurrence(lesson))await upsertException(lesson,"teacher_leave",null,"已取消本堂課");
   else{
    const patch={type:"leave",leave_source:"teacher",hours:0,total_amount:0,
     actual_start_time:null,actual_end_time:null,actual_hours:null,remarks:lesson.remarks||"已取消本堂課"};
    if(state.mode==="demo")Object.assign(lesson,patch);
    else assertResult(await client.from("lesson_records").update(patch).eq("id",lesson.id).eq("owner_id",activeUser.id).select("id").single());
   }
  });
 }
 if(ok){closeModal("cancel-modal");state.cancelLessonId=null;
  toast(scope==="one"?"已取消這一堂，其餘課程照常":scope==="delete"?"誤建課程已刪除":"後續固定排課已停止，歷史保留")}
}
function openChange(lesson){
 if(!lesson||lesson.type==="moved"||state.role!=="teacher")return;
 if(lessonLocked(lesson)){toast("已進入付款或收款程序，請先處理帳務");return}
 state.changingLesson=lesson.id;
 $("#change-title").textContent=(studentFor(lesson)?.name||"學生")+" · "+prettyDate(lesson.lesson_date);
 $("#change-description").textContent=lesson.schedule_id?"此操作只影響這一堂固定課，不會改掉其他週。":"這次調整只會影響選定的課程。";
 $("#change-action").value="reschedule";$("#change-new-date").value=lesson.lesson_date;
 $("#change-date-area").classList.remove("hidden");$("#change-note").value="";
 showModal("change-modal");
}
async function upsertException(lesson,action,moved_to,remarks){
 const row={teacher_id:lesson.owner_id,schedule_id:lesson.schedule_id,original_date:originalOccurrenceDate(lesson),action,moved_to,remarks};
 if(state.mode==="demo"){
  const existing=state.exceptions.find(e=>e.schedule_id===row.schedule_id&&e.original_date===row.original_date);
  if(existing)Object.assign(existing,row);else state.exceptions.push({id:uid(),...row});
 }else assertResult(await client.from("schedule_exceptions").upsert(row,{onConflict:"schedule_id,original_date"}));
}
async function submitChange(ev){
 ev.preventDefault();
 const lesson=resolveLesson(state.changingLesson);if(!lesson||state.role!=="teacher")return;
 const action=$("#change-action").value,day=$("#change-new-date").value,remarks=$("#change-note").value.trim();
 if(!isVirtualOccurrence(lesson)&&lesson.type==="lesson"){toast("已完成課程請使用「編輯」修正紀錄，不應直接標記停課");return}
 if(action==="reschedule"&&(!day||day===lesson.lesson_date)){toast("請選擇不同的補課日期");return}
 if(action==="reschedule"){
  const overlap=findTimeConflicts(visibleLessons(),{...lesson,lesson_date:day},lesson.id);
  if(overlap.length&&!confirm("新日期已有其他課程時間重疊，確定仍要改期嗎？"))return;
 }
 const ok=await persist(async()=>{
  if(isVirtualOccurrence(lesson)){
   await upsertException(lesson,action,action==="reschedule"?day:null,remarks);
  }else{
   const patch=action==="reschedule"?{lesson_date:day,remarks:remarks||lesson.remarks,type:"planned"}:
     {type:"leave",leave_source:action==="teacher_leave"?"teacher":"student",remarks:remarks||lesson.remarks,actual_hours:null,actual_start_time:null,actual_end_time:null,hours:0,total_amount:0};
   if(state.mode==="demo")Object.assign(lesson,patch);
   else assertResult(await client.from("lesson_records").update(patch).eq("id",lesson.id).select("id").single());
  }
 });
 if(ok){closeModal("change-modal");closeModal("day-modal");toast(action==="reschedule"?"已改期，其他固定課程不受影響":"已記錄請假／停課")}
}
async function restoreLesson(id){
 const lesson=resolveLesson(id);if(!lesson||state.role!=="teacher")return;
 if(lessonLocked(lesson)){toast("課程已進入收付款程序，請先處理帳務");return}
 const ok=await persist(async()=>{
  if(isVirtualOccurrence(lesson)&&lesson.schedule_id){
   if(state.mode==="demo")state.exceptions=state.exceptions.filter(e=>!(e.schedule_id===lesson.schedule_id&&e.original_date===lesson.scheduled_date));
   else assertResult(await client.from("schedule_exceptions").delete().eq("schedule_id",lesson.schedule_id).eq("original_date",lesson.scheduled_date).select("id").single());
  }else{
   const plannedHours=durationHours(timeLabel(lesson.start_time),timeLabel(lesson.end_time))||Number(lesson.hours)||1;
   const patch={type:"planned",leave_source:null,lesson_date:lesson.scheduled_date||lesson.lesson_date,
     actual_start_time:null,actual_end_time:null,actual_hours:null,hours:plannedHours,
     total_amount:Math.round(plannedHours*Number(lesson.hourly_rate)*100)/100};
   if(state.mode==="demo")Object.assign(lesson,patch);
   else assertResult(await client.from("lesson_records").update(patch).eq("id",lesson.id).select("id").single());
  }
 });
 if(ok){toast("已恢復原本的課程安排");refreshDaySheet()}
}


const LOGOUT_LOCK_KEY="tutor_v4_explicit_logout";
let logoutLockMemory=false;
function logoutLocked(){try{return logoutLockMemory||localStorage.getItem(LOGOUT_LOCK_KEY)==="1"}catch{return logoutLockMemory}}
function markLogout(){logoutLockMemory=true;try{localStorage.setItem(LOGOUT_LOCK_KEY,"1")}catch{}}
function allowGoogleLogin(){logoutLockMemory=false;try{localStorage.setItem(LOGOUT_LOCK_KEY,"0")}catch{}}
function forgetCachedAuth(){
 const ref=V4_CONFIG?.projectRef;
 if(ref)try{localStorage.removeItem?.("sb-"+ref+"-auth-token")}catch{}
}
function scrubOAuthCallback(){
 const loc=typeof window==='undefined'?null:window.location;if(!loc||!window.history?.replaceState)return;
 const p=new URLSearchParams(loc.search||"");let changed=false;
 for(const k of ["code","access_token","refresh_token","token_type","expires_in",
  "expires_at","provider_token","provider_refresh_token"]){
  if(p.has(k)){p.delete(k);changed=true}
 }
 const hash=String(loc.hash||"");
 let safeHash=hash;
 // The previous implicit flow could put bearer credentials in any hash position.
 // Preserve unrelated non-OAuth fragments, never preserve known credential keys.
 if(hash.startsWith("#")&&hash.includes("=")){
  const fragment=new URLSearchParams(hash.slice(1));
  let hashChanged=false;
  for(const k of ["code","access_token","refresh_token","token_type","expires_in",
   "expires_at","provider_token","provider_refresh_token"]){
   if(fragment.has(k)){fragment.delete(k);hashChanged=true;changed=true}
  }
  if(hashChanged)safeHash=fragment.toString()?"#"+fragment.toString():"";
 }
 if(changed)window.history.replaceState(null,"",(loc.pathname||"/v2/index.html")+
  (p.toString()?"?"+p.toString():"")+safeHash);
}
function showLogoutGate(){
 authPhase="signedOut";activeUser=null;signOutRequested=false;
 clearUserSessionState();state.mode="live";render();showModal("account-modal");
}
function registerHistoryGuards(){
 window.addEventListener?.("pagehide",()=>{
  document.body?.classList?.add?.("auth-pending");
  authPhase="checking";activeUser=null;clearUserSessionState();
  render();showModal("account-modal");
 });
 window.addEventListener?.("pageshow",event=>{
  if(!event.persisted)return;
  if(logoutLocked()){scrubOAuthCallback();showLogoutGate();return}
  authPhase="checking";activeUser=null;clearUserSessionState();
  render();showModal("account-modal");void initializeLive();
 });
 window.addEventListener?.("storage",event=>{
  if(event.key===LOGOUT_LOCK_KEY&&event.newValue==="1")showLogoutGate();
 });
}

const LIVE_TABLES=["student_invites","student_links","student_invitations","students","lesson_records","guardian_invites","student_guardians","family_requests","recurring_schedules","schedule_exceptions","payment_batches","payment_batch_items","payment_batch_corrections","payment_batch_correction_items","profiles","workspaces","workspace_members"];
const LIVE_FIELDS=["studentInvites","studentLinks","studentLegacyInvites","students","lessons","invites","guardians","requests","schedules","exceptions","paymentBatches","paymentBatchItems","paymentCorrections","paymentCorrectionItems","profiles","workspaces","workspaceMembers"];
let authDataGeneration=0;
// Ignore token refresh while a user-initiated logout is pending.
let signOutRequested=false;
// People should never see "not signed in" while we are still checking their account.
let authPhase="checking";
const SESSION_PRIVATE_DOM_IDS=[
 "student-portal-content","student-invites","student-today-content","shared-student-content","shared-parent-content",
 "parent-learning","parent-learning-home","billing-list","period-lesson-list",
 "billing-student-summary","billing-summary","payment-batch-history",
 "student-billing-summary","student-billing-list","shared-course-error",
 "agenda-list","calendar-grid","day-modal-lessons","invite-content","mini-calendar",
 "month-lesson-list","month-lesson-preview","next-lesson","period-overview",
 "period-student","receipt-details","recent-lessons","requests-list",
 "home-focus","metrics","money-reminder","student-calendar-grid",
 "student-calendar-list-view","student-day-lessons","student-calendar-overview",
 "student-recent-changes","calendar-recent-changes",
 "schedule-rules-list","student-grid","student-invite-teacher-content",
 "teacher-student-summary","teacher-student-list","managed-student-accounts","managed-guardian-accounts",
 "lesson-content","lesson-feedback","lesson-focus-stars","lesson-mood-stars",
 "profile-display-name","workspace-name","invite-edit-email"
];
function clearUserSessionState(){
 authDataGeneration++;
 billingExportSelection.clear();
 correctionBatchId=null;correctionRequest=null;closeModal("correction-modal");
 v4ConnectionUI.clear();
 v4ContactsUI.clear();
 v5PlanUI.clear();
 v5TeamUI.clear();v5LearningUI.clear();v5BillingUI.clear();v56FamilyUI.clear();
 for(const field of LIVE_FIELDS)state[field]=[];
 state.qaTags={qaBatchIds:[],qaLessonIds:[],qaLegacyReceiptLessonIds:[]};
 state.qaClassificationReady=false;
 state.studentPortal={students:[],lessons:[],schedules:[],exceptions:[]};
 state.sharedCourseHistory={};
 state.recentChangesOpen=false;
 state.studentCalendarMode="month";
 state.historyReadFailed=false;
 state.sharedCourseDraft=null;
 state.activeLesson=null;
 state.receiptBatch=null;
 state.editing=null;
 state.editingSchedule=null;
 state.changingLesson=null;
 state.actualHoursManual=false;
 state.lessonRatings={focus:null,mood:null};
 state.enabledRoles=["teacher"];
 state.workspaceMode="personal";state.teamSection="settings";
 state.preferredLoginRole=null;
 state.role="teacher";
 state.calendarMode="month";
 state.view="home";
 state.parentTeacherFilter="all";
 state.managedStudentId=null;
 state.studentSearch="";
 state.studentAccountFilter="all";
 state.showArchivedStudents=false;
 adminShortcutUser="";adminShortcutEnabled=false;
 state.showQaAccounting=false;
 teacherPreferences={};
 for(const id of SESSION_PRIVATE_DOM_IDS){
  const el=document.querySelector?.("#"+id);
  if(!el)continue;
  if("value" in el)el.value="";
  el.innerHTML="";
  if("textContent" in el)el.textContent="";
 }
 // Reset every visible/hidden form, including dynamically created invitation
 // forms, so switching Google accounts cannot inherit A's draft values.
 document.querySelectorAll?.("form")?.forEach(form=>form.reset?.());
 for(const id of ["lesson-form","shared-course-form","record-form","request-form","period-form",
  "profile-display-form","mode-settings-form","receipt-form","invite-edit-form",
  "schedule-form","cancel-form","change-form","student-form",
  "student-management-basics-form","managed-student-invite-form","managed-guardian-invite-form"]){
  document.querySelector?.("#"+id)?.reset?.();
 }
 document.querySelectorAll?.(".modal")?.forEach(dialog=>{
  if(dialog.id!=="account-modal"&&dialog.open)dialog.close?.();
 });
}
const PAGE_SIZE=500;
async function fetchAllRows(table){
 const rows=[];
 const orderColumns=table==="payment_batch_items"?["batch_id","lesson_id"]:table==="payment_batch_correction_items"?["correction_id","lesson_id"]:table==="workspace_members"?["workspace_id","user_id"]:table==="teacher_preferences"?["owner_id"]:["id"];
 for(let offset=0;offset<50000;offset+=PAGE_SIZE){
  let query=client.from(table).select("*");
  for(const column of orderColumns)query=query.order(column,{ascending:true});
  const {data,error}=await query.range(offset,offset+PAGE_SIZE-1);
  if(error)throw Error("資料同步失敗（"+table+"）："+error.message);
  const page=data||[];
  rows.push(...page);
  if(page.length<PAGE_SIZE)return rows;
 }
 throw Error(table+" 的資料超過單次安全載入上限，請改用日期範圍查詢");
}
async function refreshLive({withHistory=true}={}){
 if(!client||!activeUser)return;
 const userId=activeUser.id,generation=authDataGeneration;
 const belongsToThisSession=()=>state.mode==="live"&&
  activeUser?.id===userId&&generation===authDataGeneration;
 const results=await Promise.all(LIVE_TABLES.map(fetchAllRows));
 if(!belongsToThisSession())return;
 // A missing or unauthorized QA snapshot must never be mistaken for zero QA money.
 // The auth gate remains closed rather than rendering unverified "confirmed" totals.
 const {data:qaData,error:qaError}=await client.rpc("v4_accounting_qa_snapshot");
 if(!belongsToThisSession())return;
 if(qaError)throw Error("帳務 QA 分類資料無法驗證："+qaError.message);
 if(!qaData||!["qaBatchIds","qaLessonIds","qaLegacyReceiptLessonIds"].every(
   key=>Array.isArray(qaData[key])&&qaData[key].every(id=>typeof id==="string")))
  throw Error("帳務 QA 分類資料格式不完整，已停止正式帳務載入");
 LIVE_FIELDS.forEach((key,i)=>{state[key]=results[i]});
 state.qaTags={qaBatchIds:qaData.qaBatchIds,qaLessonIds:qaData.qaLessonIds,
  qaLegacyReceiptLessonIds:qaData.qaLegacyReceiptLessonIds};
 state.qaClassificationReady=true;
 const portal=await client.rpc("student_portal_data");
 if(!belongsToThisSession())return;
 if(portal.error)throw Error("學生資料讀取失敗："+portal.error.message);
 state.studentPortal=portal.data||{students:[],lessons:[],schedules:[]};
 if(withHistory&&typeof loadSharedCourseHistory==="function")await loadSharedCourseHistory();
}
async function ensureClient(){
 if(client)return client;
 await initializeV4BackendConfig();
 const createClient=window.supabase?.createClient;
 if(!V4_CONFIG_VALID||!SUPABASE_URL)throw Error(window.V4_CONFIG_ERROR||"資料庫環境尚未通過驗證，已停止登入。");
 if(!createClient)throw Error("登入元件載入失敗，請重新整理頁面後再試");
 // PKCE keeps reusable Supabase access/refresh tokens out of OAuth return URLs.
 // Auth code still appears briefly in the query; never collect raw callback URLs in QA tools.
 client=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}});
 client.auth.onAuthStateChange((event,session)=>{
  if(logoutLocked()){showLogoutGate();return}
  if(signOutRequested&&event!=="SIGNED_OUT")return;
  if(event==="SIGNED_OUT")signOutRequested=false;
  const previousId=activeUser?.id||null;
  const nextUser=session?.user||null;
  const switchedAccounts=previousId&&nextUser&&previousId!==nextUser.id;
  const lostSession=previousId&&!nextUser;
  if(event==="SIGNED_OUT"||switchedAccounts||lostSession){
   authPhase=nextUser?"checking":"signedOut";
   clearUserSessionState();
   activeUser=nextUser;
   state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
   render();
   if(nextUser){void initializeLive();}
   else showModal("account-modal");
   return;
  }
  activeUser=nextUser;
 });
 return client;
}
async function initializeLive(){
 if(signOutRequested)return;
 if(logoutLocked()){scrubOAuthCallback();showLogoutGate();return}
 const callbackIssue=captureOAuthCallbackError();
 if(callbackIssue)oauthCallbackIssue=callbackIssue;
 const bootGeneration=authDataGeneration;
 let verifiedSessionUserId=null;
 authPhase="checking";
 // Close the first-paint race: show a neutral gate even before getSession resolves.
 document.body?.classList?.toggle("auth-pending",true);
 renderAuthUI();
 showModal("account-modal");
 try{
  await ensureClient();
  const {data,error}=await client.auth.getSession();
  // Supabase has now processed the PKCE code. Remove callback credentials before
  // any profile/lesson RPC or retry path can delay URL sanitization.
  scrubOAuthCallback();
  if(signOutRequested||bootGeneration!==authDataGeneration)return;
  if(logoutLocked()){showLogoutGate();return}
  if(error)throw error;
  activeUser=data.session?.user||null;
  if(activeUser){
   verifiedSessionUserId=activeUser.id;
   const initializingUserId=activeUser.id,initializingGeneration=authDataGeneration;
   await ensureMyProfile();
   if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   await refreshLive({withHistory:false});
   if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   const profile=state.profiles.find(p=>p.id===activeUser.id);
   const guardian=state.guardians.some(g=>g.guardian_id===activeUser.id);
   const invited=state.invites.some(i=>i.email===activeUser.email?.toLowerCase());
   const isStudent=state.studentLinks.some(l=>l.user_id===activeUser.id)||
     state.studentInvites.some(i=>i.email===activeUser.email?.toLowerCase());
   const roleKey=ROLE_STORAGE+"_"+activeUser.id;
   const pendingKey=ROLE_PENDING_STORAGE+"_"+activeUser.id;
   const cached=localStorage.getItem(roleKey);
   const pending=localStorage.getItem(pendingKey)==="1";
   const remote=profile?.last_role;
   if(!profile?.roles_configured){
    const initial=normalizedRoles([
      ...(myWorkspace()?["teacher"]:[]),
      ...(guardian||invited?["parent"]:[]),
      ...(isStudent?["student"]:[])]);
    state.enabledRoles=initial.length?initial:["teacher"];
    const {error}=await client.from("profiles")
      .update({enabled_roles:state.enabledRoles,roles_configured:true})
      .eq("id",activeUser.id).select("id").single();
    if(error)throw error;
    if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   }else state.enabledRoles=normalizedRoles(profile.enabled_roles);
   if(!state.enabledRoles.length)state.enabledRoles=["teacher"];
   state.role=resolveLoginRole({remote,cached,pending,isStudent,guardian,invited});
   restoreWorkspaceMode();
   restoreCalendarMode();
   state.preferredLoginRole=state.role;
   localStorage.setItem(roleKey,state.role);
   // A previously interrupted user choice may need retrying. Do not write
   // inferred defaults as if the user had explicitly selected them.
   if(pending){
    if(remote!==state.role)await queueLastRoleSave(state.role);
    if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
    if(localStorage.getItem(roleKey)===state.role)localStorage.setItem(pendingKey,"0");
   }
   if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   state.view=state.role==="student"?"student-today":"home";
   // Preserve the original V4 first-login route; Team stays inside settings.
   if(isTeamWorkspace())state.view="settings";
   await loadSharedCourseHistory();
   if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   await loadTeacherPreferences();
   if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   oauthCallbackIssue="";
   if(logoutLocked()){showLogoutGate();return}
   scrubOAuthCallback();
   authPhase="ready";
   closeModal("account-modal");
   toast("歡迎回來，課程都準備好了");
  }else{
   clearUserSessionState();
   authPhase="signedOut";
  }
  render();
  if(activeUser){
   void refreshSystemAdminShortcut();
   void v4ConnectionUI.refresh();void v4ContactsUI.refresh();
   if(state.role==="teacher")refreshWorkspacePanels();
  }
  if(!activeUser)showModal("account-modal");
 }catch(err){
  if(bootGeneration!==authDataGeneration)return;
  console.error(err);
  // A verified Google session is not the same as a successful data refresh.
  // Keep the identity for a safe retry, but erase all partially loaded private
  // UI state. Never ask for a second OAuth login just because an RPC failed.
  const verifiedUser=verifiedSessionUserId&&activeUser?.id===verifiedSessionUserId?
   activeUser:null;
  clearUserSessionState();
  activeUser=verifiedUser;
  const configError=window.V4_CONFIG_ERROR||"";
  // Supabase can report an OAuth callback error through getSession. A known
  // expired/cancelled OAuth attempt must leave the Google button available,
  // not strand the person on a generic RPC retry screen.
  if(!verifiedUser&&oauthCallbackIssue&&!configError){
   authPhase="signedOut";
   render();
   toast(oauthCallbackIssue);
   showModal("account-modal");
   return;
  }
  authPhase="error";
  render();
  const description=$("#login-description");
  if(description){
   if(configError)description.textContent=configError;
   else if(verifiedUser)description.textContent=
    "Google 登入已完成，但課程資料暫時無法載入。請按「再試一次」，不需要重新選擇帳號。";
  }
  toast(configError||(verifiedUser?
   "Google 登入成功，課程載入未完成；請按「再試一次」。":
   "剛剛沒能開啟課程，請按「再試一次」。"));
  showModal("account-modal");
 }
}
// Existing-account Email/password sign-in. Supabase Auth verifies passwords.
let emailLoginBusy=false;
async function emailPasswordLogin(event){
 event.preventDefault();
 if(emailLoginBusy||authPhase==="checking"||authPhase==="ready")return;
 const emailInput=$("#email-login-email"),passwordInput=$("#email-login-password");
 const status=$("#email-login-error"),button=$("#email-login-submit");
 const email=emailInput.value.trim().toLowerCase(),password=passwordInput.value;
 status.hidden=true;status.textContent="";
 if(!email||!password){status.textContent="請輸入 Email 和密碼。";status.hidden=false;return}
 emailLoginBusy=true;button.disabled=true;
 try{
  const db=await ensureClient();
  // A deliberate login unlocks the explicit-logout gate for either provider.
  allowGoogleLogin();signOutRequested=false;oauthCallbackIssue="";
  authPhase="checking";renderAuthUI();
  const {data,error}=await db.auth.signInWithPassword({email,password});
  if(error||!data?.session?.user)throw new Error("invalid_credentials");
  passwordInput.value="";
  state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
  // Password login obtains a session without OAuth redirect: reuse role/RLS bootstrap.
  await initializeLive();
 }catch{
  passwordInput.value="";
  markLogout();activeUser=null;clearUserSessionState();
  authPhase="signedOut";render();
  status.textContent="登入未完成，請確認 Email、密碼與帳號驗證狀態。";
  status.hidden=false;
  showModal("account-modal");
 }finally{
  passwordInput.value="";
  emailLoginBusy=false;button.disabled=false;
 }
}
async function googleLogin(){
 try{
  allowGoogleLogin();
  signOutRequested=false;
  oauthCallbackIssue="";
  authPhase="checking";
  document.body?.classList?.toggle("auth-pending",true);
  renderAuthUI();
  const db=await ensureClient();state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
  const {error}=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:oauthRedirectUrl()}});
  if(error)throw error;
 }catch(err){
  markLogout();activeUser=null;clearUserSessionState();
  console.error(err);
  authPhase="signedOut";
  render();
  toast("這次沒有完成 Google 登入，請再試一次。");
  showModal("account-modal");
 }
}
async function signOut(){
 // Persist logout intent before asynchronous Supabase requests.
 markLogout();
 oauthCallbackIssue="";
 signOutRequested=true;
 authPhase="signedOut";
 const db=client;
 activeUser=null;
 clearUserSessionState();
 state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
 render();
 showModal("account-modal");
 try{
  if(db){
   const {error}=await db.auth.signOut();
   if(error)throw error;
  }
  toast("已登出帳號");
 }catch(err){
  if(err?.name==="AuthSessionMissingError"){
   toast("此裝置已清除登入狀態，請重新使用 Google 登入");
  }else{
   console.warn("Google 遠端登出未完成",err);
   toast("此裝置已鎖定私人資料，但遠端登出未完成確認；請稍後重新登入",8000);
  }
 }finally{
  forgetCachedAuth();signOutRequested=false;
 }
}
function bindEvents(){
 const fontSize=localStorage.getItem("tutor-font-size")==="large"?"large":"standard";
 document.documentElement.dataset.fontSize=fontSize;
 const syncFontButtons=()=>$$("[data-font-size]").forEach(button=>{
  button.setAttribute("aria-pressed",String(button.dataset.fontSize===document.documentElement.dataset.fontSize));
 });
 syncFontButtons();
 $$("[data-font-size]").forEach(button=>button.addEventListener("click",()=>{
  document.documentElement.dataset.fontSize=button.dataset.fontSize==="large"?"large":"standard";
  localStorage.setItem("tutor-font-size",document.documentElement.dataset.fontSize);
  syncFontButtons();
 }));
 // Capture-phase safety gate: even dynamically inserted controls cannot bypass
 // the Preview lock by looking enabled, submitting forms, or calling handlers.
 document.addEventListener("click",ev=>{
  if(!document.body.classList.contains("preview-readonly"))return;
  const target=ev.target.closest?.(".app-shell");
  if(!target)return;
  const control=ev.target.closest?.("button");
  if(control&&isPreviewSafeControl(control))return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
 },true);
 document.addEventListener("submit",ev=>{
  if(!document.body.classList.contains("preview-readonly"))return;
  ev.preventDefault();ev.stopImmediatePropagation();
 },true);
 document.addEventListener("keydown",ev=>{
  if(!document.body.classList.contains("preview-readonly"))return;
  if(ev.target.closest?.(".app-shell [data-day][role='button']")){
   ev.preventDefault();ev.stopImmediatePropagation();
  }
 },true);
 $("#calendar-role-filter")?.addEventListener("change",event=>{
  state.calendarRoleFilter=event.currentTarget.value;
  render();
 });
 ["billing-export-start","billing-export-end"].forEach(id=>$("#"+id)?.addEventListener("change",()=>renderPaymentHistory()));
 document.addEventListener("change",event=>{
  const checkbox=event.target.closest?.("[data-billing-export-id]");
  if(!checkbox)return;
  if(checkbox.checked)billingExportSelection.add(checkbox.dataset.billingExportId);
  else billingExportSelection.delete(checkbox.dataset.billingExportId);
 });
 document.addEventListener("click",async ev=>{
  const exportButton=ev.target.closest("[data-billing-export-format]");
  if(exportButton){exportSelectedBilling(exportButton.dataset.billingExportFormat);return}
  if(ev.target.closest("[data-v4-action]")){await v4ConnectionUI.handleClick(ev.target);return}
  if(ev.target.closest("[data-v5-team-action]")){await v5TeamUI.handleClick(ev.target);return}
  if(ev.target.closest("[data-v5-learning-action]")){await v5LearningUI.handleClick(ev.target);return}
  if(ev.target.closest("[data-v56-family-action]")){await v56FamilyUI.handleClick(ev.target);return}
  if(ev.target.closest("[data-v5-billing-action], [data-v56-action]")){await v5BillingUI.handleClick(ev.target);return}
  if(ev.target.closest("[data-contact-action]")){await v4ContactsUI.handleClick(ev.target);return}
  const correctionPreview=ev.target.closest('[data-action="preview-correction"]');
  if(correctionPreview){await previewConfirmedBatchCorrection(correctionPreview.dataset.id);return}
  // Keep the parent billing disclosure local and read-only; never re-render or write payments.
  const recordToggle=ev.target.closest("[data-learning-payment-toggle]");
  if(recordToggle){
   const content=recordToggle.nextElementSibling;
   if(!content?.classList.contains("learning-payment-body"))return;
   const expanded=recordToggle.getAttribute("aria-expanded")!=="true";
   recordToggle.setAttribute("aria-expanded",String(expanded));
   recordToggle.textContent=expanded?"收合完整課後紀錄":"查看完整課後紀錄";
   content.hidden=!expanded;
   return;
  }
  const star=ev.target.closest("[data-lesson-star]");
  if(star){
   const key=star.dataset.lessonStar,score=Number(star.dataset.starValue);
   if(["focus","mood"].includes(key)&&score>=1&&score<=5){
    state.lessonRatings[key]=state.lessonRatings[key]===score?null:score;
    renderLessonStars();
   }
   return;
  }
  const choice=ev.target.closest("[data-role-choice]");
  if(choice){setRole(choice.dataset.roleChoice);return}
  const trigger=ev.target.closest("#role-indicator");
  if(trigger){if(enabledRoles().length<2)return;const menu=$("#role-menu");const open=!menu.classList.toggle("hidden");trigger.setAttribute("aria-expanded",String(open));return}
  if(!ev.target.closest("#role-menu")){$("#role-menu").classList.add("hidden");$("#role-indicator").setAttribute("aria-expanded","false")}
  const modeChoice=ev.target.closest("[data-workspace-mode]");
  if(modeChoice){setWorkspaceMode(modeChoice.dataset.workspaceMode);return}
  const teamNav=ev.target.closest("[data-team-section]");
  if(teamNav){
   if(document.body.classList.contains("preview-readonly")&&previewBackendUnavailable()){
    if(TEAM_SECTIONS.has(teamNav.dataset.teamSection)){
     previewShellMode="team";state.teamSection=teamNav.dataset.teamSection;state.view="settings";render();
    }
   }else setTeamSection(teamNav.dataset.teamSection);
   return;
  }
  const nav=ev.target.closest("[data-view]");if(nav){setView(nav.dataset.view);if(nav.dataset.date){state.selected=nav.dataset.date;state.month=parseDate(state.selected);render()}return}
  const close=ev.target.closest("[data-close]");if(close){closeModal(close.dataset.close);return}
  const recentToggle=ev.target.closest("[data-recent-changes-toggle]");
  if(recentToggle){state.recentChangesOpen=!state.recentChangesOpen;renderRecentChanges();return}
  const studentMode=ev.target.closest("[data-student-calendar-mode]");
  if(studentMode){
   state.studentCalendarMode=studentMode.dataset.studentCalendarMode==="list"?"list":"month";
   renderStudentCalendar();return;
  }
  const studentNav=ev.target.closest("[data-student-month-nav]");
  if(studentNav){moveStudentMonth(studentNav.dataset.studentMonthNav);return}
  const studentDay=ev.target.closest("[data-student-day]");
  if(studentDay){selectStudentDay(studentDay.dataset.studentDay);return}
  const switcher=ev.target.closest("[data-calendar-mode]");if(switcher){changeCalendarMode(switcher.dataset.calendarMode);return}
  const action=ev.target.closest("[data-action]");if(action){
   const id=action.dataset.id,kind=action.dataset.action;
   if(kind==="manage-student"){openStudentManager(id);return}
  if(kind==="toggle-archived-students"){state.showArchivedStudents=!state.showArchivedStudents;renderTeacherStudentList();return}
  if(kind==="managed-student-archive"){const student=visibleStudents().find(s=>s.id===state.managedStudentId);if(student)await setManagedStudentArchived(student.id,!Boolean(student.is_archived));return}
  if(kind==="managed-student-delete"){await permanentlyDeleteManagedStudent(state.managedStudentId);return}
   if(kind==="revoke-managed-student"){
    await revokeManagedStudentAccount(action.dataset.student,action.dataset.email);
    return;
   }
   if(kind==="shared-new-lesson"){openSharedCourseForm("new-lesson");return}
   if(kind==="shared-new-schedule"){openSharedCourseForm("new-schedule");return}
   if(kind==="shared-edit-lesson"){openSharedCourseForm("edit-lesson",id);return}
   if(kind==="shared-edit-schedule"){openSharedCourseForm("edit-schedule",id);return}
   if(kind==="shared-cancel-lesson"){await cancelSharedCourse("lesson",id);return}
   if(kind==="shared-cancel-future"){await cancelSharedCourse("future",id);return}
   if(kind==="shared-cancel-all"){await cancelSharedCourse("all",id);return}
   if(kind==="open-lesson"||kind==="complete"||kind==="edit"||kind==="leave-request"){openLessonPopup(id);return}
   if(kind==="toggle-estimated"){
    const lesson=resolveLesson(id);
    if(lesson?.type==="lesson")await updateLesson(id,{time_accuracy:lesson.time_accuracy==="estimated"?"recorded":"estimated"},"已更新時間準確度標記；時數與費用未變更");
    return;
   }
   if(kind==="received")await updateLesson(id,{status:"老師已收到",received_date:dateKey(tick())},"已確認收款");
   
   if(kind==="cancel-lesson")openCancel(resolveLesson(id));
   if(kind==="change-lesson")openChange(resolveLesson(id));
   if(kind==="restore-lesson")await restoreLesson(id);
   if(kind==="edit-rule")openSchedule(state.schedules.find(r=>r.id===id));
   if(kind==="stop-rule")await stopSchedule(id);
   
   if(kind==="payment-period-single"){const l=resolveLesson(id);if(l)openPeriodModal(l.student_id,l.lesson_date,l.lesson_date)}
   if(kind==="accept-invite")await acceptInvite(id);
   if(kind==="accept-student-invite")await acceptStudentInvite(id);
   if(kind==="remove-student-invite")await removeStudentInvite(id);
   if(kind==="edit-invite")editInvite(id);
   if(kind==="revoke-invite")await revokeInvite(id);
   if(kind==="approve-request")await reviewRequest(id,true);
   if(kind==="decline-request")await reviewRequest(id,false);
   if(kind==="confirm-batch")openReceiptModal(id);
   if(kind==="decline-batch")if(confirm("確定退回這筆期間付款？這不會刪除紀錄，但可付款餘額會重新開放。"))await reviewPeriodBatch(id,false,null);
  }
  const day=ev.target.closest("[data-day]");if(day){openDay(day.dataset.day);return}
 });
 document.addEventListener("keydown",ev=>{
  const studentDay=ev.target.closest("[data-student-day]");
  if(studentDay&&!ev.target.closest("button")&&(ev.key==="Enter"||ev.key===" ")){
   ev.preventDefault();selectStudentDay(studentDay.dataset.studentDay);return;
  }
  const el=ev.target.closest("[data-day]");
  if(el&&!ev.target.closest("[data-action]")&&(ev.key==="Enter"||ev.key===" ")){
   ev.preventDefault();openDay(el.dataset.day);
  }
 });
 $("#account-modal").addEventListener("cancel",ev=>{
  // Preserve the existing, explicitly locked Preview no-data fallback.
  if(previewBackendUnavailable()){enterPreviewReadOnly();return}
  // Keep legacy signed-out protection and additionally guard loading/error phases.
  if(!activeUser)ev.preventDefault();
  else if(!canDismissAccountModal())ev.preventDefault();
 });
 // Defensive recovery if an unexpected close() bypasses backdrop/cancel guards.
 $("#account-modal").addEventListener("close",()=>{
  if(!canDismissAccountModal())showModal("account-modal");
 });
 $("#lesson-form").addEventListener("submit",saveLessonOutcome);
 $("#correction-form").addEventListener("submit",submitCorrection);
 $("#correction-form").addEventListener("input",()=>{
  correctionRequest=null;$("#correction-submit").textContent="檢查更正內容";
  $("#correction-confirmation").textContent="";
 });
 $("#lesson-learning-save").addEventListener("click",saveOnlyLessonLearning);
 $("#lesson-open-editor").addEventListener("click",()=>setLessonEditorMode(true));
 ["lesson-content","lesson-feedback"].forEach(id=>
  $("#"+id).addEventListener("input",refreshLessonLearningCopyWarning));
 $("#shared-course-form").addEventListener("submit",submitSharedCourse);
 ["lesson-actual-start","lesson-actual-end"].forEach(id=>$("#"+id).addEventListener("change",syncActualHoursFromTime));
 $("#lesson-actual-hours").addEventListener("input",()=>{state.actualHoursManual=true});
 $("#lesson-student-leave").onclick=()=>markLessonLeave("student");
 $("#lesson-teacher-leave").onclick=()=>markLessonLeave("teacher");
 $("#lesson-edit-plan").onclick=()=>{
  const lesson=resolveLesson(state.activeLesson);
  if(!lesson||state.role!=="teacher"||lesson.type!=="planned"||lessonLocked(lesson)||isVirtualOccurrence(lesson))return;
  closeModal("lesson-modal");openRecord(lesson);
 };
 $("#lesson-cancel").onclick=()=>openCancel(resolveLesson(state.activeLesson));
 $("#lesson-move").onclick=()=>{const lesson=resolveLesson(state.activeLesson);closeModal("lesson-modal");openChange(lesson)};
 $("#lesson-parent-correct").onclick=()=>submitParentLessonRequest("time_correction");
 $("#lesson-parent-leave").onclick=()=>submitParentLessonRequest("leave");
 $("#top-add").onclick=()=>openRecord();
 $("#agenda-add").onclick=()=>openRecord();
 $("#show-full-month").onclick=()=>changeCalendarMode("list");
 $("#manage-schedules").onclick=()=>openSchedule(null,true);
 $("#day-add-lesson").onclick=()=>{closeModal("day-modal");openRecord()};
 $("#day-add-rule").onclick=()=>openSchedule();
 $("#schedule-create-new").onclick=()=>openSchedule();
 $("#schedule-back-to-list").onclick=()=>openSchedule(null,true);
 $("#schedule-form").addEventListener("submit",submitSchedule);
 $("#change-form").addEventListener("submit",submitChange);
 $("#cancel-form").addEventListener("submit",submitCancel);
 $$("input[name=\"cancel-scope\"]").forEach(el=>el.addEventListener("change",updateCancelImpact));
 $("#change-action").onchange=()=>$("#change-date-area").classList.toggle("hidden",$("#change-action").value!=="reschedule");
 $("#schedule-student").onchange=()=>{if(!state.editingSchedule)selectStudentDefaults("schedule",$("#schedule-student").value)};
 $("#add-student").onclick=()=>{
  if(!requireTeacherWorkspace())return;
  if(!v5PlanUI.canAddStudent()){
   toast("累計學生名額已滿，請到設定查看會員方案與名額");
   setView("settings");return;
  }
  refreshFormOptions(teacherPreferences.lastStudentId||"");
  const form=$("#student-form");
  const subject=form.querySelector('[name="subject"]'),rate=form.querySelector('[name="hourly_rate"]');
  subject.value=teacherPreferences.lastSubject||"數學";
  rate.value=teacherPreferences.lastRate??500;
  showModal("student-modal");
 };
 $("#record-student").onchange=()=>{if(!state.editing)selectStudentDefaults("record",$("#record-student").value)};
 $("#prev-month").onclick=()=>moveMonth(-1);$("#next-month").onclick=()=>moveMonth(1);
 $("#billing-prev").onclick=()=>moveMonth(-1);$("#billing-next").onclick=()=>moveMonth(1);
 $("#qa-accounting-toggle").addEventListener("change",ev=>{state.showQaAccounting=ev.target.checked;render()});
 $("#batch-action").onclick=()=>openPeriodModal();
 $("#period-form").addEventListener("submit",submitPeriod);
 $("#receipt-form").addEventListener("submit",submitReceipt);
 for(const id of ["period-student","period-start","period-end"]){
  $("#"+id).addEventListener("change",()=>renderPeriodPreview(true));
 }
 $("#period-paid-amount").addEventListener("input",()=>{
  const r=periodFormRows(),value=amount($("#period-paid-amount").value);
  $("#period-submit").disabled=!r.valid||r.total<=0||!Number.isFinite(value)||value<=0||value>r.total+0.005;
 });
 $("#jump-today").onclick=()=>{state.month=new Date(tick().getFullYear(),tick().getMonth(),1);state.selected=dateKey(tick());render();applyPreviewReadOnlyControls()};
 $("#record-form").addEventListener("submit",saveRecord);$("#student-form").addEventListener("submit",saveStudent);
 $("#student-management-basics-form").addEventListener("submit",saveManagedStudent);
 $("#managed-student-invite-form").addEventListener("submit",submitManagedStudentInvite);
 $("#managed-guardian-invite-form").addEventListener("submit",submitManagedGuardianInvite);
 $("#teacher-student-search").addEventListener("input",ev=>{
  state.studentSearch=ev.target.value;renderTeacherStudentList();
 });
 $("#teacher-student-filter").addEventListener("change",ev=>{
  state.studentAccountFilter=ev.target.value;renderTeacherStudentList();
 });
 $("#record-repeat").addEventListener("change",updateRecordRepeatUI);
 $("#record-date").addEventListener("change",()=>{
  if(!state.editing&&["weekly","biweekly"].includes($("#record-repeat").value))
   syncRecurringWeekdays("record-date","record-weekdays","record-weekday-hint",true);
 });
 $("#schedule-start").addEventListener("change",()=>syncRecurringWeekdays(
  "schedule-start","schedule-weekdays","schedule-weekday-hint",true));
 $("#shared-course-date").addEventListener("change",()=>{
  if(["create_schedule","update_schedule"].includes(state.sharedCourseDraft?.action))
   syncRecurringWeekdays("shared-course-date","shared-course-weekdays","shared-weekday-hint",true);
 });
 for(const [group,hint,date] of [
  ["schedule-weekdays","schedule-weekday-hint","schedule-start"],
  ["record-weekdays","record-weekday-hint","record-date"],
  ["shared-course-weekdays","shared-weekday-hint","shared-course-date"]
 ])$("#"+group).addEventListener("change",()=>syncRecurringWeekdays(date,group,hint));
 $("#request-form").addEventListener("submit",submitRequest);
 document.addEventListener("submit",e=>{if(e.target.id==="invite-form")saveInvite(e);if(e.target.id==="student-invite-form")saveStudentInvite(e);if(e.target.id==="v4-parent-request-form")void v4ConnectionUI.handleSubmit(e);if(e.target.id==="v4-account-contact-form")void v4ContactsUI.handleSubmit(e);if(["v5-team-project-form","v5-team-invite-form","v5-team-assign-form","v5-team-transfer-form"].includes(e.target.id))void v5TeamUI.handleSubmit(e);if(["v5-learning-student-form","v5-learning-enroll-form","v5-learning-lesson-form"].includes(e.target.id)||e.target?.dataset?.v5LearningEditStudent||e.target?.dataset?.v5LearningEditLesson)void v5LearningUI.handleSubmit(e);if(["v5-payment-report-form","v5-advance-report-form","v56-family-bridge-form"].includes(e.target.id))void v5BillingUI.handleSubmit(e)});
 $("#invite-edit-form").addEventListener("submit",submitInviteEdit);
 $("#workspace-start").onclick=()=>setView("settings");
 $("#workspace-create").onclick=()=>saveMyWorkspace(false);
 $("#workspace-rename").onclick=()=>saveMyWorkspace(true);
 $("#parent-teacher-select").onchange=()=>{state.parentTeacherFilter=$("#parent-teacher-select").value;render()};
 $("#profile-button").onclick=()=>activeUser?(isTeamWorkspace()?setTeamSection("settings"):setView("settings")):showModal("account-modal");
 $("#account-action").onclick=()=>activeUser?(isTeamWorkspace()?setTeamSection("settings"):setView("settings")):showModal("account-modal");
 $("#google-login").onclick=googleLogin;
 $("#email-login-form").addEventListener("submit",emailPasswordLogin);
 $("#login-retry").onclick=initializeLive;
 $("#login-preview-dismiss").onclick=()=>{if(!previewBackendUnavailable())return;enterPreviewReadOnly();closeModal("account-modal")};
 $("#preview-personal-shell").onclick=()=>selectPreviewShellMode("personal");
 $("#preview-team-shell").onclick=()=>selectPreviewShellMode("team");
 $("#sign-out").onclick=signOut;
 $("#mode-settings-form").addEventListener("submit",saveEnabledRoles);
 $("#default-login-role").addEventListener("change",changeDefaultLoginRole);
  $("#profile-display-form").addEventListener("submit",saveDisplayName);
 $$(".modal").forEach(d=>d.addEventListener("click",e=>{
  if(e.target!==d)return;
  // A signed-out login gate must never be dismissible by clicking its backdrop.
  if(d.id==="account-modal"&&!canDismissAccountModal())return;
  d.close();
 }));
}
function moveMonth(offset){state.month=new Date(state.month.getFullYear(),state.month.getMonth()+offset,1);render();applyPreviewReadOnlyControls()}
function main(){
 state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
 registerHistoryGuards();
 for(const k of LIVE_FIELDS)state[k]=[];
 bindEvents();render();
 showModal("account-modal");
 initializeLive();
}
main();
