import { dailyNavigation, dailyFamily, clearDaily, dailyHomework, courseChoices, firstLessonStep } from "./daily.js";
import { createTeamStudio } from "./team-studio.js";
import { renderLessonDesk } from "./lesson-desk.js";
import { openAfterClass } from "./after-class.js";
import { showPath } from "./learning-path.js";
import { beginJourney, asCourse, overlaps } from "./role-journey.js";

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
import { createV5TeamStudentAuthUI } from "./v5-team-student-auth.js";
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
function connectionPreview(available){
 const review=document.getElementById("connection-review");
 if(!review)return;
 review.hidden=!available||authPhase!=="ready"||!activeUser||isTeamWorkspace();
 review.onclick=review.hidden?null:()=>{
  if(authPhase!=="ready"||!activeUser||isTeamWorkspace()||!["teacher","parent"].includes(state.role))return;
  const destination=state.role==="parent"?"find-teacher":"students";
  if(state.view!==destination)setView(destination);
  const card=document.querySelector("#v4-connection-content .v4-link-preview");
  if(card){card.scrollIntoView({block:"center"});card.focus({preventScroll:true})}
 };
}
const v4ConnectionUI=typeof createV4Connections==="function"?createV4Connections({getClient:()=>client,getUser:()=>activeUser,
 onPreview:connectionPreview,
 getRole:()=>state.role,getStudents:()=>state.students,getLinks:()=>visibleFamilyRows(state.guardians),getProfiles:()=>state.profiles,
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
 createStudio:typeof createTeamStudio==="function"?createTeamStudio:null,
 goSection:setTeamSection,recheckAccess:refreshTeamAccess,onStudioSaved:()=>{void loadTeaching()},
 openBrand:async (teamId,isManager)=>{
  const user=activeUser?.id,stamp=authDataGeneration;
  try{
   const {teamBrand}=await import("./teacher-pages.js");
   if(user&&activeUser?.id===user&&stamp===authDataGeneration&&isTeamWorkspace()&&authPhase==="ready")
    await teamBrand(client,teamId,isManager);
  }catch{toast("無法開啟團隊介紹，請重新整理")}
 },
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 getOwnWorkspace:()=>myWorkspace(),notify:message=>toast(message)
}):{render(){},refresh(){},clear(){},handleSubmit(){return false},handleClick(){return false}};
const v5LearningUI=typeof createV5LearningUI==="function"?createV5LearningUI({
 onSaved:studentsChanged=>{
  void loadTeaching();
  if(studentsChanged)void v5TeamStudentAuthUI.refresh();
 },
 checkTime:(row,ignore)=>{
  if(row.teacher_user_id!==activeUser?.id)return true;
  const item=asCourse(row,"teacher");
  return !overlaps([...visibleLessons(),...teamTeaching,...teamStudy,...(typeof busyCourses==="function"?busyCourses():[])],item,ignore?"team:"+ignore:null).length||
    confirm("這段時間已有其他課程，仍要安排嗎？");
 },
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 notify:message=>toast(message)
}):{render(){},refresh(){},clear(){},handleSubmit(){return false},handleClick(){return false}};
const v5TeamStudentAuthUI=typeof createV5TeamStudentAuthUI==="function"?createV5TeamStudentAuthUI({
 getClient:()=>client,getUser:()=>activeUser,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 getContext:()=>({role:state.role,view:state.view,workspaceMode:state.workspaceMode,
  teamSection:state.teamSection}),
 notify:message=>toast(message),
 onCourses:(rows,loading=false,error="")=>{studyLoading=loading;studyError=error;teamStudy=rows.map(r=>asCourse(r,"student"));updateCombinedViews()},
 onAccepted:async()=>{
  if(!activeUser||authPhase!=="ready")return;
  const selected=normalizedRoles([...state.enabledRoles,"student"]);
  const id=activeUser.id;
  const {error}=await client.from("profiles").update({
   enabled_roles:selected,roles_configured:true
  }).eq("id",id).select("id").single();
  if(error)throw error;
  if(activeUser?.id!==id)return;
  state.enabledRoles=selected;
  setRole("student");
  void v5TeamStudentAuthUI.refresh();
 }
}):{clear(){},refresh(){},render(){},readMyLinks:async()=>[],
 handleSubmit:async()=>false,handleClick:async()=>false};
const v5BillingUI=typeof createV5BillingUI==="function"?createV5BillingUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 isReady:()=>authPhase==="ready"&&state.mode==="live",
 notify:message=>toast(message)
 }):{render(){},refresh(){},clear(){},handleClick(){return false}};
const v56FamilyUI=typeof createV56FamilyUI==="function"?createV56FamilyUI({
 getClient:()=>client,getUser:()=>activeUser,getRole:()=>state.role,
 // Team student IDs and personal student IDs are separate namespaces.
 // Never infer the relationship from a name when filtering personal accounts.
 isReady:()=>authPhase==="ready"&&state.mode==="live"&&!state.childFocus&&state.parentTeacherFilter==="all",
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
// Only the family switcher needs the entire roster. All day-to-day views
// and write paths must stay scoped, even when a selected link was revoked.
function visibleStudents(allChildren=false){
 if(state.role==="teacher")return state.students.filter(s=>state.mode==="demo"||s.teacher_id===activeUser?.id);
 if(state.role!=="parent"||state.mode!=="demo"&&!activeUser?.id)return [];
 const allowed=new Map(state.guardians.filter(g=>(state.mode==="demo"||g.guardian_id===activeUser.id)
  &&(state.parentTeacherFilter==="all"||g.teacher_id===state.parentTeacherFilter)).map(g=>[g.student_id,g.teacher_id]));
 return state.students.filter(s=>allowed.has(s.id)&&allowed.get(s.id)===s.teacher_id&&
  (allChildren||!state.childFocus||state.childFocus===s.id));
}
function visibleFamilyRows(rows){
 if(state.role!=="parent")return rows;
 const children=new Map(visibleStudents().map(s=>[s.id,s.teacher_id]));
 return rows.filter(r=>children.has(r.student_id)&&(!r.teacher_id||children.get(r.student_id)===r.teacher_id));
}
function visibleCourseRequests(rows){
 if(state.role==="teacher")return rows;
 const audience=state.role==="parent"?"guardian":"student";
 return visibleFamilyRows(rows).filter(q=>q.audience===audience);
}
let studyLoading=false,studyError="";
let teamTeaching=[],teamStudy=[],courseEpoch=0,journeyOwner="",resumeSchedule=false;
function resetJourney(){
 studyLoading=false;studyError="";state.childFocus="";document.getElementById?.("connect-now")?.close?.();document.getElementById?.("journey-actions")?.replaceChildren?.();
 teamTeaching=[];teamStudy=[];courseEpoch++;journeyOwner="";resumeSchedule=false;
 document.getElementById("student-next")?.replaceChildren();
 document.getElementById("first-journey")?.remove();
}
function updateCombinedViews(){
 if(!activeUser||authPhase!=="ready")return;
 courseStrip();
 if(state.role==="student"){
  if(state.view==="student-learning")renderStudentPortal();
  renderStudentCalendar();renderStudentToday();renderSharedPlanner();
 }
 else if(state.view==="calendar")renderFullCalendar();
 else if(state.view==="home"){renderHomeFocus();renderNext();renderMiniCalendar()}
}
async function loadTeaching(){
 const id=activeUser?.id, epoch=++courseEpoch;
 teamTeaching=[];
 if(!id||state.mode!=="live"||!enabledRoles().includes("teacher"))return;
 try{
  const query=client.from("v5_team_lessons").select("id,subject,lesson_start,lesson_end,status").eq("teacher_user_id",id);
  const {data,error}=await query;
  if(epoch!==courseEpoch||id!==activeUser?.id)return;
  if(error)throw error;
  teamTeaching=(data||[]).map(r=>asCourse(r,"teacher"));
  updateCombinedViews();
 }catch{if(epoch===courseEpoch)toast("團隊課表暫時無法載入，請重新整理")}
}
function launchJourney(id){
 if(!id||id!==activeUser?.id||journeyOwner===id)return;
 journeyOwner=id;
 const requested=pendingJoin(),pending=unlinkedInvites();
 const suggestion=requested?pending.find(i=>i.role===requested.role&&i.id===requested.id):
  pending.length===1?pending[0]:null;
 beginJourney({defaults:suggestion?[suggestion.role]:[],exit:()=>{document.getElementById("first-journey")?.close();void signOut()},save:async({roles,role,team})=>{
  if(activeUser?.id!==id||authPhase!=="ready")throw Error("session");
  const result=await client.from("profiles").update({enabled_roles:roles,roles_configured:true,last_role:role}).eq("id",id).select("id").single();
  assertResult(result);
  if(activeUser?.id!==id)return;
  state.enabledRoles=roles;
  localStorage.setItem(WORKSPACE_MODE_STORAGE+"_"+id,team?"team":"personal");
  restoreWorkspaceMode();
  setRole(role);
  if(role==="teacher"&&team)setView("settings");
  if(role!=="teacher")toast("在首頁接受邀請，連結後就能看到課程");
  if(!requested&&suggestion&&roles.includes(suggestion.role)&&!pendingJoin()){
   try{sessionStorage.setItem(joinKey,JSON.stringify({...suggestion,at:Date.now()}))}catch{}
  }
  void loadTeaching();
  setTimeout(nextInvite,0);
 }});
}
// A fragment identifies a row. Only a recipient's RLS-scoped inbox can resolve it.
const joinKey="hh.pendingInvitation.v1";
function captureJoin(){
 const match=/^#join-(student|parent)-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.exec(location.hash);
 if(!match)return;
 try{sessionStorage.setItem(joinKey,JSON.stringify({role:match[1].toLowerCase(),id:match[2].toLowerCase(),at:Date.now()}))}catch{return}
 history.replaceState(history.state,"",location.pathname+location.search);
}
function pendingJoin(){
 try{
  const x=JSON.parse(sessionStorage.getItem(joinKey));
  if(x&&["student","parent"].includes(x.role)&&Date.now()-x.at<3600000)return x;
 }catch{}
 return null;
}
function inviteRows(role){return role==="student"?state.studentInvites:state.invites}
function unlinkedInvites(){
 const email=activeUser?.email?.toLowerCase();
 if(!email)return [];
 const joined=new Set(state.studentLinks.filter(l=>l.user_id===activeUser.id).map(l=>l.student_id));
 return ["student","parent"].flatMap(role=>inviteRows(role)
  .filter(i=>i.email===email&&!(role==="student"?joined.has(i.student_id):linkedInvite(role,i)))
  .map(i=>({role,id:i.id})));
}
function linkedInvite(role,item){
 return role==="student"?state.studentLinks.some(x=>x.user_id===activeUser.id&&x.student_id===item.student_id):
 state.guardians.some(x=>x.guardian_id===activeUser.id&&x.invite_id===item.id);
}
function deliverInvite(role,invite){
 if(!invite||!activeUser||invite.teacher_id!==activeUser.id||state.role!=="teacher")return;
 const d=$("#invite-share"),url=new URL(location.pathname,location.origin);
 url.hash="join-"+role+"-"+invite.id;
 const box=$("#invite-link");box.value=url.href;
 $("#invite-recipient").textContent=(role==="student"?"學生":"家長")+" · "+invite.email;
 const qr=$("#invite-qr");qr.replaceChildren();
 try{new window.QRCode(qr,{text:url.href,width:196,height:196,correctLevel:window.QRCode.CorrectLevel.M})}
 catch{qr.textContent="目前無法產生 QR Code，請複製連結。"}
 $("#invite-copy").onclick=async()=>{
  try{await navigator.clipboard.writeText(url.href);$("#share-status").textContent="已複製，可貼到 LINE 傳給對方。"}
  catch{box.focus();box.select();$("#share-status").textContent="請手動複製選取的連結。"}
 };
 $("#share-status").textContent="對方須用受邀信箱登入，再親自確認。";
 const share=$("#invite-native");share.hidden=!navigator.share;
 share.onclick=async()=>{try{await navigator.share({title:"好好上課",text:"請用受邀帳號登入，確認課程連結。",url:url.href})}catch(e){if(e.name!=="AbortError")$("#share-status").textContent="請改用複製連結"}};
 d.onclose=()=>{box.value="";qr.replaceChildren();$("#invite-recipient").textContent="";share.onclick=null;$("#invite-copy").onclick=null};
 if(!d.open)d.showModal();
}
function captureAttendance(){
 const match=/^#attend-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?:\.[a-f0-9]{24})?)$/i.exec(location.hash);
 if(!match)return;
 sessionStorage.setItem("room-check",match[1]);
 history.replaceState(history.state,"",location.pathname+location.search);
}
async function openClassroom(code=null,focusId=null){
 const id=activeUser?.id,role=state.role;
 if(!id||authPhase!=="ready"||state.mode!=="live")return;
 try{
  const {classroom}=await import("./classroom.js");
  if(activeUser?.id===id&&state.role===role)await classroom(client,role==="teacher",code,focusId);
 }catch{toast("教室暫時無法開啟")}
}
async function openMaterials(studentId=null){
 const uid=activeUser?.id,mode=state.role,stamp=authDataGeneration,child=state.childFocus,teacher=state.parentTeacherFilter;
 const valid=()=>!!uid&&activeUser?.id===uid&&stamp===authDataGeneration&&mode===state.role&&
  (mode!=="parent"||child===state.childFocus&&teacher===state.parentTeacherFilter);
 try{
  const {materials}=await import('./materials.js');
  if(valid())await materials(client,mode,visibleStudents().filter(s=>!s.is_archived),valid,mode==='parent'?visibleFamilyRows:null,typeof studentId==='string'?studentId:null);
 }catch{if(valid())toast('暫時無法開啟教材')}
}
function nextInvite(){
 if(activeUser&&authPhase==="ready"&&!document.querySelector("#first-journey[open]")){
  const ticket=sessionStorage.getItem("room-check");
  if(ticket){void openClassroom(ticket);return}
 }
 const x=pendingJoin(),user=activeUser;
 if(!x||!user||authPhase!=="ready"||document.querySelector("#first-journey[open]"))return;
 const item=inviteRows(x.role).find(i=>i.id===x.id&&i.email===user.email?.toLowerCase());
 const d=$("#join-review"),accept=$("#join-confirm"),status=$("#join-result");
 const role=x.role==="student"?"學生":"家長";
 $("#join-title").textContent="以"+role+"身分連結課程";
 accept.hidden=true;accept.disabled=false;
 const done=()=>{sessionStorage.removeItem(joinKey);d.close()};
 d.oncancel=()=>sessionStorage.removeItem(joinKey);
 $("#join-dismiss").onclick=done;
 if(!item)status.textContent="這個帳號查不到邀請。請確認登入信箱，或請老師確認邀請是否已撤銷。";
 else if(linkedInvite(x.role,item))status.textContent="已完成連結，不需要重複接受。";
 else if(!enabledRoles().includes(x.role)){
  status.textContent="請先在設定開啟"+role+"模式，再回到首頁查看邀請。";
  accept.hidden=false;accept.textContent="前往角色設定";accept.onclick=()=>{done();setView("settings");const card=$("#settings-role-card");if(card){card.closest("details")?.setAttribute("open","");card.scrollIntoView({block:"center"})}};
 }else{
  status.textContent="受邀信箱 "+item.email+"。請只接受認識的老師傳來的邀請。"+(x.role==="parent"?"連結後可查看孩子的課程與付款。":"連結後可查看自己的課程與回饋。");
  const permissions=status.textContent;
  accept.hidden=false;accept.textContent="確認接受邀請";
  accept.disabled=true;
  status.textContent="正在核對邀請人與學生…";
  void client.rpc("invitation_context",{invite:item.id,audience:x.role}).then(({data,error})=>{
   if(activeUser?.id!==user.id||pendingJoin()?.id!==item.id||!d.open)return;
   if(error||!data){status.textContent="無法核對邀請，請先確認信箱並重新開啟邀請連結。";return}
   status.textContent="邀請老師："+data.teacher+"　學生："+data.child+"。"+permissions;
   accept.disabled=false;
  });
  accept.onclick=async()=>{
   if(user.id!==activeUser?.id||accept.disabled)return;
   accept.disabled=true;
   if(state.role!==x.role)setRole(x.role);
   if(x.role==="student")await acceptStudentInvite(item.id);else await acceptInvite(item.id);
   if(user.id!==activeUser?.id)return;
   if(linkedInvite(x.role,item)){done();setView(x.role==="student"?"student-today":"home");toast("課程已連結")}
   else{accept.disabled=false;status.textContent="暫時無法確認連結，請重新整理並查看邀請狀態。"}
  };
 }
 if(!d.open)d.showModal();
}
function openLastSlot(){
 const student=$("#record-student").value;
 const prior=visibleLessons().filter(l=>l.student_id===student&&l.lesson_date<=dateKey(tick())&&!["leave","moved"].includes(l.type)&&l.start_time&&l.end_time)
 .sort((a,b)=>b.lesson_date.localeCompare(a.lesson_date))[0];
 if(!prior){toast("這位學生還沒有可沿用的課程");return}
 $("#record-start").value=timeLabel(prior.start_time);$("#record-end").value=timeLabel(prior.end_time);
 $("#record-subject").value=prior.subject||$("#record-subject").value;
 $("#record-start").dispatchEvent(new Event("input",{bubbles:true}));
 toast("已帶入最近一筆課程的科目和時間，請確認日期");
}
function setMinutes(n){
 const start=$("#record-start").value;
 if(!start){toast("請先選擇開始時間");return}
 const [h,m]=start.split(":").map(Number),end=h*60+m+n;
 if(end>=1440){toast("結束時間超過當天，請調整開始時間");return}
 $("#record-end").value=String(Math.floor(end/60)).padStart(2,"0")+":"+String(end%60).padStart(2,"0");
 $("#record-end").dispatchEvent(new Event("input",{bubbles:true}));
}
async function sharedPageClient(){
 if(!logoutLocked())return ensureClient();
 // INITIAL_SESSION on the account client would reapply the logout gate and
 // close this dialog. Read shared pages without restoring any session.
 await initializeV4BackendConfig();
 if(!V4_CONFIG_VALID||!SUPABASE_URL||!window.supabase?.createClient)throw Error("無法連線至介紹頁");
 return window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{
  auth:{storageKey:"tutor-v2-public-brand",persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
 });
}
async function startPrivateTrials(initial){
 const uid=activeUser?.id,role=state.role,stamp=authDataGeneration,team=isTeamWorkspace();
 if(!uid||authPhase!=="ready"){
  if(initial)sessionStorage.setItem('trial-pending',initial);
  showModal("account-modal");return;
 }
 if(initial&&/^[ts]:/.test(initial)&&role==="teacher"){
  toast("請切換至家長或學生身分，再從名片詢問。");return;
 }
 const valid=()=>uid===activeUser?.id&&authPhase==="ready"&&role===state.role&&stamp===authDataGeneration&&team===isTeamWorkspace();
 try{
  const {openTrials}=await import("./private-trials.js");
  let recruitment;
  // The pilot has no hosted database endpoint. Never offer it on a shared server.
  if(!team&&["127.0.0.1","localhost"].includes(location.hostname)&&/^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(client?.supabaseUrl||"")){
   const pilot=await import("./recruitment-pilot.js").catch(()=>null);
   if(pilot?.canRecruitPilot(client,role,team))recruitment=pilot.openRecruitPilot;
  }
  if(valid())await openTrials({client,role,team,valid,initial,recruitment,refresh:async converted=>{
   if(converted&&valid()){
    try{await refreshLive();if(valid())render()}catch{if(valid())toast("已建檔，請重新整理學生名單。")}
   }else if(valid())courseStrip();
  }});
 }catch{if(valid())toast("暫時無法開啟試教，請稍後再試。")}
}
async function captureTrialLink(){
 const match=location.hash.match(/^#trial-([a-f0-9]{32})$/i);
 if(!match)return;
 history.replaceState(null,"",location.pathname+location.search);
 try{
  const {previewTrial}=await import("./private-trials.js");
  await previewTrial(await sharedPageClient(),match[1],()=>!!activeUser&&authPhase==="ready",code=>startPrivateTrials(code));
 }catch{toast("請稍後重新開啟邀請連結。")}
}
function resumePrivateTrial(){
 let key;
 try{
  key=sessionStorage.getItem('trial-pending');
  if(!key)return;
  sessionStorage.removeItem('trial-pending');
 }catch{return}
 if(/^(?:[a-f0-9]{32}|[ts]:[a-z][a-z0-9-]{2,39})$/i.test(key))queueMicrotask(()=>startPrivateTrials(key));
}
async function trialSummary(role,team){
 const {trialApi}=await import("./private-trials.js");
 if(!team)return trialApi(client,role,"list");
 const teams=await trialApi(client,role,"teams");
 const result=await Promise.all(teams.map(({id})=>trialApi(client,role,"list",{workspace:id})));
 return {rooms:result.flatMap(d=>d.rooms)};
}
function trialShortcut(slot,action,team){
 if(state.mode!=="live")return;
 const link=action("訊息與試教",()=>startPrivateTrials());
 link.className="pt-shortcut";slot.append(link);
 const inbox=document.getElementById("ops-trials"),icon=document.getElementById("ops-inbox");
 if(inbox)inbox.textContent="訊息與試教";
 if(icon)icon.removeAttribute("data-trial-alert");
 trialSummary(state.role,team).then(data=>{
  if(!link.isConnected)return;
  const count=data.rooms.reduce((sum,r)=>sum+r.unread,0);
  const reminder=data.rooms.filter(r=>r.reminder).sort((a,b)=>a.booked.localeCompare(b.booked))[0];
  const t=[...data.rooms,...(data.following||[])].map(r=>r.booked||r.when).filter(x=>Date.parse(x)>Date.now()).sort()[0];
  if(count)link.textContent+=" · "+count+" 則未讀";
  if(reminder)link.textContent+=" · "+reminder.reminder;
  if(t)link.textContent+=" · "+new Date(t).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
  if(inbox)inbox.textContent=link.textContent;
  if(icon&&(count||reminder))icon.setAttribute("data-trial-alert","true");
 }).catch(()=>{});
}
async function launchPages(edit=false,handle=null){
 const uid=activeUser?.id;
 try{
  const {teacherPages}=await import("./teacher-pages.js");
  const db=edit?await ensureClient():await sharedPageClient();
  if(uid!==activeUser?.id||edit&&(!uid||state.role!=="teacher"))return;
  const role=state.role;
  await teacherPages(db,edit,handle,{role:uid?role:null,email:activeUser?.email,
   valid:()=>uid===activeUser?.id&&role===state.role&&authPhase==="ready"});
 }catch{toast("暫時無法開啟老師介紹")}
}
function passStudents(){
 const focus=state.role==="parent"?state.childFocus:state.role==="student"?state.courseFocus:"";
 return sharedCourseStudents().filter(s=>!focus||s.id===focus);
}
async function openPasses(){
 const id=activeUser?.id,mode=state.role,stamp=authDataGeneration;
 const valid=()=>id&&id===activeUser?.id&&mode===state.role&&stamp===authDataGeneration&&authPhase==="ready";
 try{
  const {lessonPasses}=await import("./lesson-passes.js");
  if(!valid())return;
  const students=passStudents();
  await lessonPasses({client,mode,students,lessons:mode==="teacher"?state.lessons:[],
   refresh:async()=>{if(valid()){await refreshLive();if(valid())render()}}});
 }catch{toast("無法開啟套票")}
}
function courseInboxButton(add,teaching){
 const actor=activeUser.id,role=state.role;
 const valid=()=>actor===activeUser?.id&&role===state.role&&authPhase==="ready";
 const button=add(teaching?"改課審核與權限":"改課申請紀錄",async()=>{
  const d=$("#connect-now");
  if(!valid()||d.open)return;
  d.replaceChildren();
  const el=(tag,text,where=d)=>{const node=document.createElement(tag);node.textContent=text;where.append(node);return node};
  const title=teaching?"改課審核與權限":"改課申請紀錄";
  d.setAttribute("aria-label",title);
  const exit=el("button","關閉");exit.className="connect-close";exit.onclick=()=>d.close();
  el("h2",title);
  const note=el("p","正在讀取…");note.setAttribute("role","status");
  d.showModal();
  const current=()=>valid()&&d.open&&d.contains(note);
  try{
   const data=assertResult(await client.rpc("course_inbox",{teaching}));
   if(!current())return;
   note.textContent=teaching?"預設由老師確認後才會變更課表。":"送出後請等老師確認。老師若已開放直接編輯，變更會立即反映在課表。";
   const list=el("div","");list.className="slot-list";
   if(teaching){
    const access=el("details","",list);el("summary","設定每位學生的改課權限",access);
    for(const s of visibleStudents().filter(s=>!s.is_archived)){
     const saved=data.access.find(a=>a.student===s.id),card=el("article","",access);
     el("strong",s.name,card);
     const box=(label,checked)=>{
      const wrap=el("label","",el("p","",card)),field=el("input","",wrap);
      field.type="checkbox";field.checked=!!checked;wrap.append(label);return field;
     };
     const student=box(" 允許學生直接排課、改期與取消",saved?.student_direct);
     const guardian=box(" 允許家長直接排課、改期與取消",saved?.guardian_direct);
     const save=el("button","儲存權限",card);
     save.onclick=async()=>{
      if(!current())return;
      save.disabled=true;
      try{assertResult(await client.rpc("course_permission",{sid:s.id,student_direct:student.checked,guardian_direct:guardian.checked}));toast("已更新改課權限")}
      catch{toast("權限更新失敗，請重新確認")}finally{save.disabled=false}
     };
    }
   }
   const names={create_lesson:"新增單堂",update_lesson:"修改單堂",cancel_lesson:"取消單堂",change_occurrence:"單次改期",cancel_occurrence:"單次停課",create_schedule:"新增固定課",update_schedule:"更改固定課",cancel_schedule:"停止固定課"};
   const requests=visibleCourseRequests(data.requests);
   if(!requests.length)el("p","目前沒有改課申請。",list);
   for(const q of requests){
    const card=el("article","",list),p=q.payload;
    el("strong",q.name+" · "+(q.audience==="guardian"?"家長":"學生")+"申請"+names[q.action],card);
    const day=p.moved_to||p.lesson_date||p.effective_on||p.starts_on||p.from_date;
    el("p",[p.subject||q.subject,q.previous_day,day&&"→ "+day,p.start_time&&p.start_time+"–"+p.end_time,
     p.weekdays&&Array.isArray(p.weekdays)&&(Number(p.every_weeks)===2?"隔週":"每週")+p.weekdays.map(i=>"日一二三四五六日"[Number(i)]).join("、"),
     p.weekdays&&("至 "+(p.ends_on||"長期")),p.cancellation_reason].filter(Boolean).join(" "),card);
    const result=el("p",({pending:"等待老師確認",approved:"已同意",declined:"已退回"})[q.status],card);
    if(!teaching||q.status!=="pending")continue;
    for(const approve of [true,false]){
     const decide=el("button",approve?"同意並更新課表":"退回",card);
     decide.onclick=async()=>{
      if(!current())return;
      const buttons=card.querySelectorAll("button");buttons.forEach(b=>b.disabled=true);
      try{
       assertResult(await client.rpc("course_decision",{pid:q.id,approve}));
       if(!current())return;
       result.textContent=approve?"已更新課表":"已退回";buttons.forEach(b=>b.remove());
       await refreshLive();if(valid())render();
      }catch{result.textContent="操作未確認，請重新查閱申請與最新課表。";buttons.forEach(b=>b.disabled=false)}
     };
    }
   }
  }catch{if(current())note.textContent="讀取失敗，請關閉後再試。"}
 });
 if(teaching)void client.rpc("course_inbox",{teaching}).then(({data})=>{
  if(!valid()||!button.isConnected)return;
  const n=data?.requests?.filter(q=>q.status==="pending").length;
  if(n)button.textContent+=" · "+n+" 待處理";
 });
}
function practiceLesson(){
 const d=$("#connect-now");if(d.open)return;
 d.replaceChildren();d.setAttribute("aria-label","練習一堂課");
 const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;d.append(node);return node};
 const exit=el("button","關閉");exit.className="connect-close";exit.onclick=()=>d.close();
 el("h2","練習一堂課");
 el("p","範例學生 · 數學 · 每小時 NT$ 800。練習不占學生名額，不會寫入課表、記帳或發送通知。");
 const select=el("select","");select.setAttribute("aria-label","練習上課時數");
 for(const n of [1,1.5,2])select.add(new Option(n+" 小時",String(n)));
 const hint=el("p","");hint.setAttribute("role","status");
 const next=el("button","練習排課");
 let stage=0;
 function update(){
  const amount=money(800*Number(select.value));
  hint.textContent=["預估 "+amount,"已排課，尚未計費。","已完成，應收 "+amount,"已收 "+amount+"，餘額為零。"][stage];
  next.textContent=["練習排課","練習完成上課","練習記錄現金收款","結束練習"][stage];
  select.disabled=stage!==0;
 }
 select.onchange=update;next.onclick=()=>{if(stage===3)d.close();else{stage++;update()}};
 update();d.showModal();
}
function journeyActions(){
 checkVisits();
 const bar=document.getElementById("journey-actions");
 if(!bar)return;
 bar.classList.toggle("find-options",["student-teachers","find-teacher"].includes(state.view));
 bar.replaceChildren();bar.hidden=true;bar.classList.remove("has-learners");
 if(!activeUser||state.mode!=="live"||authPhase!=="ready")return;
 const team=isTeamWorkspace(),teacher=state.role==="teacher";
 const add=(label,run)=>{
  const b=document.createElement("button");b.type="button";b.textContent=label;
  b.onclick=async()=>{
   if(b.disabled)return;
   b.disabled=true;b.setAttribute("aria-busy","true");
   try{await run()}finally{b.disabled=false;b.removeAttribute("aria-busy")}
  };bar.append(b);bar.hidden=false;return b;
 };
 const focus=(view,id)=>{
  if(view!==state.view)setView(view);
  const el=document.getElementById(id);
  if(el&&!el.closest(".hidden")){
   el.scrollIntoView({block:"center"});
   if(!el.matches("input,select,button,a"))el.tabIndex=-1;
   el.focus({preventScroll:true});
  }else toast("連結功能暫時無法使用，請查看下方說明。");
 };
 // Keep the original controls and their permission checks when changing entry points.
 const choice=(label,description,run)=>{
  const button=add(label,run);
  button.setAttribute("aria-label",label);
  const hint=document.createElement("small");
  hint.textContent=description;
  button.append(hint);
 };
 if(teacher){
  if(team||!myWorkspace())return;
  if(state.view==="calendar"){
   courseInboxButton(add,true);
   add("上課約定",()=>visitDesk(false));
   add("課堂與簽到",()=>openClassroom());
  }
  if(state.view==="students"){
   if(visibleStudents().length){
    add("邀請學生或家長",openConnection);
    add("作業管理",()=>openWork());
    add("教材與檔案",openMaterials);
   }
   add("上課約定",()=>visitDesk(false));
  }
  if(state.view==="billing"){
   add("交通與時薪試算",travelPlanner);
   if(visibleStudents().length)add("課程套票",openPasses);
  }
  if(state.view==="admissions"){
   add("教學品牌頁",()=>launchPages(true));
   add("詢問與試教",()=>visitDesk(true));
   add("開放預約時段",openTimeSlots);
   add("連結申請",async()=>{
    const uid=activeUser?.id,stamp=authDataGeneration;
    const valid=()=>uid&&uid===activeUser?.id&&state.role==="teacher"&&authPhase==="ready"&&stamp===authDataGeneration;
    try{
     const {connectionInbox}=await import("./teacher-pages.js");
     if(valid())await connectionInbox(client,visibleStudents().filter(s=>!s.is_archived),valid,async()=>{
      await refreshLive();if(valid())render();
     });
    }catch{if(valid())toast("暫時無法讀取申請")}
   });
   add("訊息與試教",()=>startPrivateTrials());
   const zone=$("#admission-options");
   zone.replaceChildren();
   const descriptions=["編輯個人介紹、授課地區，預覽並分享連結","記錄詢問、安排試教，確認合作後轉為正式學生","讓已連結的學生選擇合適時段","確認認識的學生提出的連結要求","回覆站內訊息、約試教，自行決定是否分享聯絡方式"];
   [...bar.children].forEach((b,i)=>{
    const text=document.createElement("span");text.textContent=b.textContent;
    const desc=document.createElement("small");desc.textContent=descriptions[i];
    const n=document.createElement("b");n.textContent="0"+(i+1);
    b.replaceChildren(n,text,desc);zone.append(b);
   });
   bar.hidden=true;
  }
 }else if(state.role==="student"&&state.view==="student-today"){
  const pending=unlinkedInvites().filter(i=>i.role==="student");
  if(pending.length){
   const notice=document.createElement("section");
   notice.className="student-welcome";
   notice.innerHTML='<div><strong>你有 '+pending.length+' 份老師邀請</strong><p>先核對老師與學生姓名，再決定是否加入課程。</p></div>';
   pending.forEach((invite,index)=>{
    const open=add(pending.length===1?"查看並接受邀請 →":"查看邀請 "+(index+1)+" →",()=>{
     sessionStorage.setItem(joinKey,JSON.stringify({...invite,at:Date.now()}));
     nextInvite();
    });
    notice.append(open);
   });
   bar.append(notice);
  }
  if(!state.studentPortal?.students?.length&&!pending.length&&!teamStudy.length)
   add("＋ 連結老師",openConnection);
 }else if(state.role==="student"){
  const linked=state.studentPortal?.students?.length;
  if(state.view==="student-calendar"&&linked){
   add("預約課程",openTimeSlots);courseInboxButton(add,false);
   add("上課約定",()=>visitDesk(false));
   add("課堂與簽到",()=>openClassroom());
  }
  const invitations=unlinkedInvites().filter(i=>i.role==="student").length;
  if(state.view==="student-learning"){
   if(linked){
    add("我的教材",()=>openMaterials(currentCourse()?.id));
    add("課程套票",openPasses);
   }
   add(invitations?"課程邀請（"+invitations+"）":"課程邀請",()=>focus("student-learning","my-course-invites"));
   if(!linked)add("找老師",()=>setView("student-teachers"));
  }
  if(state.view==="student-teachers"){
   choice("訊息與試教","輸入老師 ID、回覆邀約或請家長確認",()=>startPrivateTrials());
   choice("連結認識的老師","複製邀請訊息，私下傳給老師",openConnection);
   choice("查看課程邀請",invitations?"有 "+invitations+" 份邀請待確認":"在「我的課」核對老師與課程",()=>focus("student-learning","my-course-invites"));
   choice("團隊邀請","加入已邀請你的教學團隊",()=>focus("settings","v5-student-auth-card"));
  }
 }else if(state.role==="parent"){
  const all=visibleStudents(true),some=visibleStudents().length;
  const pending=unlinkedInvites().filter(i=>i.role==="parent").length;
  if(state.view==="home"&&(!all.length||pending)){
   add(pending?"查看老師邀請（"+pending+"）":"連結孩子・接受邀請",()=>focus("students","guardian-invite-card"));
   if(!all.length)add("連結認識的老師",()=>setView("find-teacher"));
  }
  if(state.view==="students"){
   if(some){
    add("作業進度",()=>openWork());
    add("孩子的教材",()=>openMaterials());
    add("上課約定",()=>visitDesk(false));
   }
   add("連結認識的老師",()=>setView("find-teacher"));
   if(pending)add("課程邀請（"+pending+"）",()=>focus("students","guardian-invite-card"));
  }
  if(state.view==="find-teacher"){
   choice("訊息與試教","傳訊息給老師、申請聯絡方式或確認試教",()=>startPrivateTrials());
   choice("連結認識的老師","用老師信箱連結孩子的課程",()=>focus("find-teacher","v4-connection-card"));
   choice("使用邀請碼或連結","貼上邀請或掃描條碼",()=>focus("find-teacher","v4-manual-link"));
   choice("查看課程邀請",pending?"有 "+pending+" 份邀請待確認":"到「孩子」核對老師傳來的邀請",()=>focus("students","guardian-invite-card"));
   choice("先加聯絡人","先與老師聯繫，暫不分享孩子的課程",()=>focus("find-teacher","v4-account-contact-card"));
  }
  if(state.view==="calendar"&&some){
   courseInboxButton(add,false);add("上課約定",()=>visitDesk(false));
  }
  if(state.view==="billing"&&some)add("課程套票",openPasses);
 }
}
async function openWork(host=null){
 const id=activeUser?.id,mode=state.role,child=state.childFocus,teacher=state.parentTeacherFilter,view=state.view;
 const valid=()=>!!id&&id===activeUser?.id&&authPhase==="ready"&&state.mode==="live"&&
  mode===state.role&&!isTeamWorkspace()&&view===state.view&&(!host||host.isConnected)&&
  (mode!=="parent"||child===state.childFocus&&teacher===state.parentTeacherFilter);
 if(!valid())return;
 try{
  const {homework}=await import("./homework.js");
  if(valid())await homework(client,mode,mode==="teacher"?visibleStudents().filter(s=>!s.is_archived):[],valid,
   mode==="parent"?child:null,null,()=>openMaterials(),host,mode==="parent"?teacher:null,
   mode==="student"?{rows:state.studentPortal?.lessons||[],open:()=>{
    if(!valid())return;
    setView("student-learning");
    const path=document.getElementById("study-timeline");
    if(path&&!path.hidden)path.scrollIntoView({block:"center"});
   }}:null);
 }catch{if(valid()){
  if(host)host.textContent="作業暫時無法載入，請稍後再試。";
  else toast("作業暫時無法開啟");
 }}
}
function openTimeSlots(){
 const d=document.getElementById("connect-now"),owner=activeUser?.id,role=state.role;
 if(!owner||state.mode!=="live"||authPhase!=="ready"||!["teacher","student"].includes(role))return;
 const teacher=role==="teacher",stamp=authDataGeneration;
 const make=(tag,text,parent=d)=>{
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 };
 d.replaceChildren();
 d.setAttribute("aria-label",teacher?"開放預約時段":"預約課程");
 const close=make("button","關閉");close.className="connect-close";close.onclick=()=>d.close();
 make("h2",teacher?"開放預約時段":"預約課程");
 make("p",teacher?"已連結的學生都能預約。每個時段限一人，採用學生原有的費率。":"時間以台灣為準。額滿可候補，請按「更新時段」查看順位。名額釋出後依序保留，接近開課時會縮短期限。確認預約後才會加入課表。");
 const status=make("p","正在查詢時段…");status.setAttribute("role","status");
 const valid=()=>d.open&&d.contains(status)&&activeUser?.id===owner&&state.role===role&&stamp===authDataGeneration;
 let busy=false;
 const form=make("form","");form.hidden=true;
 const list=make("div","");list.className="slot-list";
 const reload=make("button","更新時段");
 async function run(name,args){
  if(!valid()||busy)return;
  busy=true;list.inert=true;form.inert=true;reload.disabled=true;
  let message="";
  try{
   if(name){
    status.textContent="正在確認課表…";
    const {data,error}=await client.rpc(name,args);
    if(!valid())return;
    if(error)throw error;
    message=name==="offer_time"?"已開放預約。":({booked:"預約成功，已加入課表。",closed:"已停止開放。已預約的課程仍保留。",withdrawn:"已退出候補。",waiting:"已加入候補，請回來查看名額。"})[data];
    if(data==="booked"){await refreshLive();if(valid())render()}
   }
   if(!valid())return;
   const {data,error}=await client.rpc("my_open_times",{as_teacher:teacher});
   if(!valid())return;
   if(error||!Array.isArray(data))throw error;
   form.hidden=!teacher;
   list.replaceChildren();
   status.textContent=message||(data.length?"以下為台灣時間":"目前沒有開放的時段。");
   for(const row of data){
    const card=make("article","",list);
    const title=row.subject+" · "+row.day+" "+row.starts.slice(0,5)+"–"+row.ends.slice(0,5);
    make("strong",title,card);
    const stateLabel={open:"可預約",taken:"已額滿",mine:"已預約",waiting:"候補中",reserved:"候補優先"}[row.availability];
    const turn=!teacher&&row.availability==="open"&&row.priority_until;
    const until=turn?new Date(row.priority_until).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}):"";
    make("p",(teacher?"":row.display_name+" · ")+(turn?"輪到你了，請在 "+until+" 前確認":row.availability==="waiting"&&row.queue_position?"候補第 "+row.queue_position+" 位":stateLabel),card);
    const action=teacher?"close":({open:"book",taken:"wait",waiting:"withdraw"})[row.availability];
    if(!action)continue;
    const label={book:"確認預約",wait:"加入候補",withdraw:"退出候補",close:"停止開放"}[action];
    const trigger=make("button",label,card);
    trigger.onclick=()=>{
     const submit=()=>run("choose_time",{sid:row.slot_id,student:row.student_id,action});
     if(action!=="close"){
      if(confirm(title+"\n"+label+"？"))submit();
      return;
     }
     const prompt=make("div","",card);
     prompt.setAttribute("role","group");
     const warning="停止開放會清空候補名單，已預約的課程會保留。";
     prompt.setAttribute("aria-label",title+"。"+warning);
     make("p",warning,prompt);
     const cancel=make("button","取消",prompt);
     cancel.onclick=()=>{prompt.remove();card.append(trigger);trigger.focus()};
     make("button","確認停止",prompt).onclick=submit;
     trigger.remove();
     cancel.focus();
    };
    if(turn)make("button","放棄優先名額",card).onclick=()=>{
     if(confirm(title+"\n確定讓出這個名額？"))run("choose_time",{sid:row.slot_id,student:row.student_id,action:"withdraw"});
    };
   }
  }catch(error){
   if(!valid())return;
   status.textContent=message?message+"請重新整理確認課表。":
    /conflict|unavailable|expired|reserved/.test(error?.message||"")?"時段衝突或已無名額，請更新後再選。":
    "暫時無法確認結果，請更新時段後再試。";
  }finally{busy=false;list.inert=false;form.inert=false;reload.disabled=false}
 }
 if(teacher){
  const field=(label,type,value)=>{
   const input=make("input","",make("label",label,form));
   input.type=type;input.required=true;input.value=value;return input;
  };
  const topic=field("科目","text","");topic.maxLength=60;
  const tomorrow=new Date(Date.now()+86400000).toLocaleDateString("sv-SE",{timeZone:"Asia/Taipei"});
  const day=field("日期（台灣時間）","date",tomorrow);
  const start=field("開始","time","14:00"),end=field("結束","time","15:30");
  make("button","開放此時段",form).type="submit";
  form.onsubmit=e=>{
   e.preventDefault();
   const mins=(end.valueAsNumber-start.valueAsNumber)/60000;
   if(!topic.value.trim()||mins<15||mins>240){status.textContent="請填科目並設定同一天 15 至 240 分鐘的時段。";return}
   run("offer_time",{d:day.value,a:start.value,b:end.value,topic:topic.value.trim()});
  };
 }
 reload.onclick=()=>run();
 d.showModal();run();
}
function openConnection(){
 const d=document.getElementById("connect-now"),teacher=state.role==="teacher";
 d.setAttribute("aria-label","師生連結");
 const owner=activeUser?.id;
 if(!owner||state.mode!=="live"||authPhase!=="ready")return;
 d.replaceChildren();
 const el=(tag,txt)=>{const x=document.createElement(tag);x.textContent=txt;d.append(x);return x};
 const close=el("button","關閉");close.className="connect-close";close.onclick=()=>d.close();
 el("h2",teacher?"邀請學生或家長":"連結我的老師");
 if(!teacher){
  el("p","把下方訊息傳給老師。請老師到「學生」按「邀請學生或家長」，選好學生並貼上這段訊息。");
  const box=el("textarea","");box.readOnly=true;box.rows=4;
  box.value="老師您好，請在好好上課邀請我加入課程。我的登入信箱是 "+activeUser.email;
  el("button","複製給老師的訊息").onclick=async e=>{
   try{await navigator.clipboard.writeText(box.value);e.target.textContent="已複製，請傳給老師"}catch{box.select();toast("請手動複製訊息")}
  };
  el("p","收到邀請後，到「今天」核對老師與課程再接受。請只傳給認識的老師。");
 }else{
  const pick=el("select","");pick.setAttribute("aria-label","選擇學生");pick.add(new Option("請選擇學生",""));
  for(const s of visibleStudents())pick.add(new Option(s.name+(s.subject?" · "+s.subject:""),s.id));
  const targets=el("div","");targets.className="invite-targets";
  targets.setAttribute("role","group");targets.setAttribute("aria-label","邀請對象");
  const hint=el("p","");
  const input=el("input","");input.placeholder="貼上學生信箱或訊息";input.type="text";input.maxLength=500;
  input.setAttribute("aria-label","學生信箱或訊息");
  const note=el("p","");note.setAttribute("role","status");
  const send=el("button","建立站內邀請");
  send.className="invite-primary";
  let parent=false;
  const targetButtons=["邀請學生","邀請家長"].map((label,i)=>{
   const b=document.createElement("button");b.type="button";b.textContent=label;
   b.onclick=()=>{if(parent!==!!i){parent=!!i;input.value="";updateTarget();input.focus()}};
   targets.append(b);return b;
  });
  function updateTarget(){
   targetButtons.forEach((b,i)=>b.setAttribute("aria-pressed",String(parent===!!i)));
   hint.textContent=parent?"家長接受後可查看這位學生的課程與付款。請確認家長身分及登入信箱。":"學生接受後可查看自己的課程與學習紀錄，不會看到付款資料。";
   input.placeholder=parent?"貼上家長登入信箱":"貼上學生信箱或訊息";
   input.setAttribute("aria-label",parent?"家長登入信箱":"學生信箱或訊息");
   send.textContent=parent?"建立家長邀請":"建立站內邀請";
   note.textContent="";
  }
  updateTarget();
  send.onclick=async()=>{
   if(activeUser?.id!==owner||state.role!=="teacher"||!myWorkspace())return;
   const student=visibleStudents().find(s=>s.id===pick.value);
   if(!student){note.textContent="請先選擇學生";return}
   const emails=input.value.match(/[^\s<>，。]+@[^\s<>，。]+/g)||[];
   const check=document.createElement("input");check.type="email";check.value=emails[0]||"";
   const email=check.value.toLowerCase();
   const role=parent?"parent":"student";
   if(emails.length!==1||!check.validity.valid||email===activeUser.email?.toLowerCase()){
    note.textContent=parent?"請提供一個家長本人的登入信箱":"請提供一個學生本人的登入信箱";return}
   const previous=(parent?teacherGuardianAccountRows(student.id):teacherStudentAccountRows(student.id)).find(x=>x.email.toLowerCase()===email);
   if(previous){
    if(parent&&!previous.connected){d.close();deliverInvite(role,previous);return}
    if(!previous.connected&&!previous.unresolved&&previous.currentId){
     d.close();deliverInvite("student",state.studentInvites.find(x=>x.id===previous.currentId));return;
    }
    note.textContent="這個帳號已邀請或已連結";return;
   }
   if(!confirm("邀請"+(parent?"家長":"學生")+" "+email+" 查看「"+student.name+"」的"+(parent?"課程與付款":"課程與學習紀錄")+"？"))return;
   const controls=[send,pick,input,...targetButtons];
   controls.forEach(b=>b.disabled=true);
   const ok=await persist(async()=>assertResult(await client.from(parent?"guardian_invites":"student_invites").insert({teacher_id:owner,student_id:student.id,email})));
   if(owner!==activeUser?.id||!d.open)return;
   if(ok){d.close();deliverInvite(role,(parent?state.invites:state.studentInvites).find(i=>i.student_id===student.id&&i.email===email))}
   else{controls.forEach(b=>b.disabled=false);note.textContent="建立失敗，請確認連線後重試"}
  };
  el("button","管理既有連結").onclick=()=>{
   if(!pick.value){note.textContent="請先選擇學生";return}
   d.close();setView("students");openStudentManager(pick.value);const field=$(parent?"#managed-guardian-email":"#managed-student-email");field.closest("details").open=true;field.focus();
  };
 }
 d.onclose=()=>{if(!d.open)d.replaceChildren()};
 d.showModal();
}
function busyCourses(){
 if(!enabledRoles().includes("student"))return [];
 const prior=state.role;
 try{state.role="student";return sharedCourseLessons()}finally{state.role=prior}
}
function courseStrip(){
 const slot=document.getElementById("course-strip");
 if(!slot)return;
 journeyActions();
 slot.replaceChildren();slot.hidden=true;
 if(!activeUser||authPhase!=="ready")return;
 const team=isTeamWorkspace(),manager=team&&v5TeamUI.isManager?.();
 if(team&&!canOpenTeamSection("learning"))return;
 const home=["home","student-today"].includes(state.view)||team&&state.teamSection==="projects";
 const calendar=["calendar","student-calendar"].includes(state.view)||team&&state.teamSection==="learning";
 slot.classList.toggle("home-strip",home);
 if(!home&&!calendar)return;
 slot.hidden=false;
 const dual=enabledRoles().includes("student")&&enabledRoles().includes("teacher")&&state.role!=="parent";
 const all=calendarLessons(dual?"all":home?state.role:state.view==="student-calendar"?"student":state.calendarRoleFilter)
 .filter(l=>!dual||l.calendarRoles.some(r=>r!=="parent"))
 .filter(l=>state.role!=="parent"||!state.childFocus||l.student_id===state.childFocus).filter(l=>!["moved","leave"].includes(l.type));
 const ordered=all.sort((a,b)=>(a.lesson_date+a.start_time).localeCompare(b.lesson_date+b.start_time));
 const day=dateKey(tick()),now=day+"T"+String(tick().getHours()).padStart(2,"0")+":"+String(tick().getMinutes()).padStart(2,"0");
 const name=l=>(l.calendarRoles||[]).map(r=>r==="student"?"學習":r==="parent"?"孩子":"授課").join("／")+" · "+(l.source==="team"?"團隊":"個人")+" · "+(l.subject||"課程");
 const element=(tag,label,cls)=>{
  const el=document.createElement(tag);el.textContent=label;if(cls)el.className=cls;return el;
 };
 const action=(title,fn)=>{
  const b=element("button",title);b.type="button";b.onclick=fn;return b;
 };
 if(home){
  slot.classList.toggle("unified",dual);
  const today=ordered.filter(l=>l.lesson_date===day);
  const next=ordered.find(l=>l.type==="planned"&&((l.end_date||l.lesson_date)+"T"+l.end_time)>now);
  const header=element("div","","strip-head");
  header.append(element("strong",dual?"我的整合行程":manager?"團隊總覽":state.role==="parent"?"孩子的課程":state.role==="student"?"我的學習":"我的教學"),
   element("span","今天 "+today.length+" 堂"+(manager?" · 我的授課":"")));
  slot.append(header);
  if(team&&!manager&&v5TeamUI.overview?.()?.projects===0)slot.append(element("p","尚未指派教學專案，請聯絡團隊主管。"));
  if(manager){
   const info=v5TeamUI.overview?.();
   if(info)slot.append(element("p",info.projects+" 個可見專案　·　"+info.members+" 位團隊成員"));
  }
  if(studyLoading&&enabledRoles().includes("student"))slot.append(element("p","正在同步課程…"));
  else if(studyError&&enabledRoles().includes("student"))slot.append(element("p","部分課程無法同步，請重新整理"));
  else if(next)slot.append(element("p",next.lesson_date+"　"+timeLabel(next.start_time)+"–"+timeLabel(next.end_time)+"　"+name(next)));
  else slot.append(element("p",state.role==="student"&&!dual?"目前沒有下一堂課，請查看邀請或課表。":"目前沒有接下來的課程"));
  slot.append(action(team?"開啟團隊課表 →":"查看課表 →",()=>{
   if(next){state.selected=next.lesson_date;state.month=parseDate(next.lesson_date);state.calendarRoleFilter="all"}
   if(team)setTeamSection("learning");else setView(state.role==="student"?"student-calendar":"calendar");
  }));
  if(typeof trialShortcut==="function")trialShortcut(slot,action,team);
  if(manager)slot.append(action("查看團隊帳務 →",()=>setTeamSection("billing")));
  if(!team&&state.role==="student"&&state.studentPortal?.students?.length)
   slot.append(action("課堂與簽到",()=>openClassroom(null,next?.source==="team"?null:next?.id)));
  return;
 }
 const head=element("div","","strip-head"),body=element("div","","strip-list");
 let cursor=parseDate(state.selected||day),span=7;
 let choice=["teacher","student"].includes(state.calendarRoleFilter)?state.calendarRoleFilter:"all";
 if(dual){
  const tabs=element("div","","journey-tabs");
  for(const [key,label] of [["all","全部行程"],["teacher","我教的課"],["student","我要上的課"]]){
   const button=action(label,()=>{choice=key;state.calendarRoleFilter=key;if(state.role==="student")renderStudentCalendar();else renderFullCalendar();draw()});button.dataset.choice=key;tabs.append(button);
  }
  slot.append(tabs);
 }
 const draw=()=>{
  slot.querySelectorAll("[data-choice]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.choice===choice)));
  const start=new Date(cursor);
  if(span===7)start.setDate(start.getDate()-(start.getDay()+6)%7);
  const end=new Date(start);end.setDate(end.getDate()+span-1);
  const a=dateKey(start),b=dateKey(end);
  head.replaceChildren(element("strong",span===1?a:a+" ～ "+b),
   action("前"+(span===1?"一天":"一週"),()=>move(-1)),action(span===1?"整週":"單日",()=>{span=span===1?7:1;draw()}),action("下"+(span===1?"一天":"一週"),()=>move(1)));
  body.replaceChildren();
  const rows=ordered.filter(l=>(choice==="all"||l.calendarRoles.includes(choice))&&l.lesson_date>=a&&l.lesson_date<=b);
  for(const row of rows)body.append(element("p",row.lesson_date.slice(5)+"　"+timeLabel(row.start_time)+"–"+timeLabel(row.end_time)+"　"+name(row),"journey-"+row.calendarRoles[0]));
  if(!rows.length)body.append(element("p",studyLoading?"正在同步課程…":studyError?"課程讀取失敗":"這段時間尚無課程"));
 };
 function move(delta){
  cursor.setDate(cursor.getDate()+span*delta);
  state.selected=dateKey(cursor);state.month=parseDate(state.selected);
  if(state.role==="student")renderStudentCalendar();else renderFullCalendar();
  draw();
 }
 if(!team&&!dual){
  const panel=document.createElement("details"),toggle=element("summary","查看週課表與單日行程");
  panel.className="daily-week";panel.append(toggle,head,body);slot.append(panel);
 }else slot.append(head,body);
 if(typeof trialShortcut==="function")trialShortcut(slot,action,team);
 draw();
 if(V4_CONFIG?.calendarClientId&&activeUser&&state.mode==="live"){
  slot.append(action("同步 Google 行事曆",async()=>{
   const uid=activeUser.id,role=state.role,stamp=authDataGeneration;
   const valid=()=>uid===activeUser?.id&&state.role===role&&stamp===authDataGeneration&&authPhase==="ready";
   try{
    const {openCalendar}=await import("./calendar-sync.js");
    const {calendarTrials}=await import("./private-trials.js");
    let extra=[],complete=false;
    try{
     const sets=await Promise.all([trialSummary(role,false),...(role==="teacher"?[trialSummary(role,true)]:[])]);
     extra=sets.flatMap(calendarTrials);complete=sets.every(d=>d.rooms.length<100);
    }catch{/* Keep existing events if trial data is unavailable. */}
    if(valid())await openCalendar({uid,role,valid,clientId:V4_CONFIG.calendarClientId,
     reviewMissing:()=>complete&&(role==="parent"?(!state.childFocus&&state.parentTeacherFilter==="all"):role!=="student"||(!studyLoading&&!studyError)),
     lessons:()=>[...extra,...calendarLessons(role).filter(l=>role!=="parent"||!state.childFocus||l.student_id===state.childFocus)],
     move:async args=>{
      assertResult(await client.rpc("move_calendar_lesson",args));
      if(valid()){await refreshLive();if(valid())render()}
     }});
   }catch{toast("暫時無法載入行事曆")}
  }));
 }
}
function calendarLessons(){
 const familyView=state.role==="parent"&&(state.childFocus||state.parentTeacherFilter!=="all");
 const filter=familyView?"parent":arguments[0]??state.calendarRoleFilter;
 const roles=familyView?["parent"]:filter==="all"||!enabledRoles().includes(filter)?enabledRoles():[filter];
 const merged=new Map();
 for(const role of roles){
  if(!enabledRoles().includes(role))continue;
  const prior=state.role;
  state.role=role;
  let items=[];
  try{items=role==="student"?studentCalendarLessons():visibleLessons();if(role==="teacher"&&typeof asCourse==="function")items=items.concat(teamTeaching)}finally{state.role=prior}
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
 const balance=lessonBalance(l);
 if(/^0(?:[.]0+)?$/.test(String(l.total_amount))&&balance.total===0&&balance.pending===0&&balance.confirmed===0&&(!l.status||l.status==="未付款"))return "已完成・免付款";
 if(balance.pending>0&&balance.confirmed>0)return "部分已收／待確認";if(balance.pending>0)return balance.pending>=balance.total-0.005?"家長已付款":"部分付款待確認";if(balance.confirmed>0)return balance.confirmed>=balance.total-0.005?"老師已收到":"部分已收款"}return l.type==="moved"?"已改期":l.type==="leave"?(l.leave_source==="teacher"?"老師停課":"學生請假"):l.type==="planned"?"預計上課":l.status||"未付款"}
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
function closeModal(id){if(id==="student-modal"&&typeof beginJourney==="function")resumeSchedule=false;const dialog=$("#"+id);if(dialog?.open)dialog.close()}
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
const STUDENT_VIEWS=["student-today","student-calendar","student-learning","student-work","student-teachers"];
const TEAM_SECTIONS=new Set(["projects","learning","billing","settings"]);
let teamAccessLoadedFor="";
let workspaceAccessGeneration=0;
function isTeamWorkspace(){
 return state.role==="teacher"&&state.workspaceMode==="team"&&!!activeUser;
}
function restoreWorkspaceMode(){
 const id=activeUser?.id;
 state.workspaceMode=id&&localStorage.getItem(WORKSPACE_MODE_STORAGE+"_"+id)==="team"?"team":"personal";
 state.teamSection=state.workspaceMode==="team"?"projects":"settings";
}
function canOpenTeamSection(section){
 if(section==="projects"||section==="settings")return true;
 if(v5TeamUI.hasAccess?.()!==true)return false;
 return v5TeamUI.isManager?.()===true||section==="learning"&&v5TeamUI.isTeaching?.()===true;
}
function refreshTeamAccess(){
 if(state.role!=="teacher"||!activeUser||authPhase!=="ready")return;
 const userId=activeUser.id,accessCheck=++workspaceAccessGeneration;
 teamAccessLoadedFor=userId;
 return Promise.resolve(v5TeamUI.refresh()).then(completed=>{
  if(!completed||accessCheck!==workspaceAccessGeneration||activeUser?.id!==userId||state.role!=="teacher")return;
  // An unavailable service differs from a verified loss of membership.
  if(v5TeamUI.loadFailed?.())teamAccessLoadedFor="";
  else if(isTeamWorkspace()&&v5TeamUI.hasAccess?.()!==true){
   setWorkspaceMode("personal");return;
  }
  if(isTeamWorkspace()&&!canOpenTeamSection(state.teamSection)){
   v5LearningUI.clear();v5BillingUI.clear();
   state.teamSection="projects";
   render();return;
  }
  renderWorkspaceModeSettings();
  if(typeof beginJourney==="function")courseStrip();
  if(document.body?.dataset&&isTeamWorkspace())document.body.dataset.tone=v5TeamUI.isManager?.()?"manager":"teacher";
 });
}
function refreshWorkspacePanels(recheckTeam=false){
 if(state.role!=="teacher"||!activeUser||!["settings","home"].includes(state.view))return;
 if(recheckTeam||teamAccessLoadedFor!==activeUser.id)void refreshTeamAccess();
 if(isTeamWorkspace()){
  if(!canOpenTeamSection(state.teamSection))return;
  if(state.teamSection==="learning")void v5LearningUI.refresh();
  if(state.teamSection==="billing")void v5BillingUI.refresh();
 }else void v5PlanUI.refresh();
}
function setWorkspaceMode(next){
 if(!["personal","team"].includes(next)||state.role!=="teacher"||
    !activeUser||authPhase!=="ready"||state.workspaceMode===next)return;
 if(next==="team"&&v5TeamUI.hasAccess?.()!==true){toast("尚未確認 Team 權限");return;}
 document.getElementById?.("student-next")?.replaceChildren?.();
 state.workspaceMode=next;
 workspaceAccessGeneration++;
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
 if(!canOpenTeamSection(section)){toast("請先確認團隊身分與權限");return}
 if(state.teamSection!==section){
  // Team membership/manager metadata is shared by all Team sections and
  // drives the access-gated navigation. Clear only section-specific records.
  v5LearningUI.clear();v5BillingUI.clear();
  state.teamSection=section;
 }
 // Recheck through the same generation-guarded path as a workspace switch.
 // A direct refresh clears manager access temporarily without repainting the tabs.
 setView("settings");
}
function showWorkspaceForm(expand){
 const fields=$("#start-fields"), account=$("#workspace-account"), trigger=$("#workspace-start");
 if(expand){
  fields.append(account);
 }else if(fields.contains(account)){
  $("#v5-plan-card").before(account);
  $("#space-error").textContent="";
 }
 fields.hidden=!expand;
 trigger.setAttribute("aria-expanded",String(expand));
 trigger.textContent=expand?"收起表單":"建立教學空間";
 if(expand)$("#workspace-name").focus();
}
function teamRoleLabel(){
 if(v5TeamUI.loadFailed?.())return "團隊權限待確認";
 if(!v5TeamUI.hasAccess?.())return "正在確認團隊權限";
 return v5TeamUI.isManager?.()?"團隊主管":v5TeamUI.isTeaching?.()?"團隊老師":"團隊邀請";
}
function renderTeacherStart(eligible,teamAllowed,team){
 const live=eligible&&state.mode==="live";
 const bar=$("#space-switch"), card=$("#first-class");
 bar.hidden=!live||(!team&&!teamAllowed);
 if(!bar.hidden){
  $("#space-label").textContent=team?teamRoleLabel():"個人家教";
  $("#space-toggle").textContent=team?"切換至個人":"切換至團隊";
 }
 const step=live&&!team?firstLessonStep({...state,workspace:myWorkspace(),uid:activeUser.id}):0;
 card.hidden=!step||state.view!=="home"&&(step!==1||state.view==="settings");
 if(!$("#start-fields").hidden&&(card.hidden||step!==1))showWorkspaceForm(false);
 document.body.classList.toggle("first-lesson-home",!card.hidden&&state.view==="home");
 if(card.hidden)return;
 card.dataset.step=String(step);
 $("#start-step").textContent="第一堂課　"+step+" / 3";
 const firstTitles={billing:"開通後就能記錄收款",students:"開通後就能新增學生",calendar:"開通後就能排課",admissions:"先建立個人教室"};
 $("#start-title").textContent=["",firstTitles[state.view]||"先為教室取個名字","新增第一位學生","排定第一堂課"][step];
 $("#start-description").textContent=["","可以用你的名字或教學科目，之後還能修改。","先填稱呼就好，學生和家長之後再邀請。","選學生和上課時間，排好就能在課表查看。"][step];
 card.querySelectorAll("li").forEach((li,i)=>{
  li.className=i+1<step?"done":i+1===step?"current":"";
  if(i+1===step)li.setAttribute("aria-current","step");
  else li.removeAttribute("aria-current");
 });
 const next=$("#start-next");
 next.hidden=step===1;
 next.textContent=step===2?"新增學生":"安排課程";
 next.onclick=()=>step===2?$("#add-student").click():openRecord();
 $("#start-foot").textContent=teamAllowed&&step===1?"受邀加入團隊？直接切換至團隊即可，不必建立個人教室。":"免費版可同時管理 2 位學生，無需綁卡。";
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
 document.querySelectorAll("[data-team-section]").forEach(button=>button.classList.toggle("hidden",!teamAllowed||!canOpenTeamSection(button.dataset.teamSection)));
 const team=eligible&&state.workspaceMode==="team";
 if(typeof firstLessonStep==="function")renderTeacherStart(eligible,teamAllowed,team);
 const message=$("#workspace-mode-message");
 message.textContent=team?
  "目前使用 Team；進入專案、課表或帳務仍須通過資料庫權限驗證。":
  "目前使用個人家教，可管理課程、學生、家長與收付款。";
 if(eligible&&v5TeamUI.loadFailed?.()){
  message.textContent="暫時無法確認團隊權限，個人教室仍可使用。";
  const retry=document.createElement("button");
  retry.type="button";retry.textContent="重新確認團隊權限";retry.className="secondary-button";
  retry.onclick=()=>{retry.disabled=true;void refreshTeamAccess()};
  message.append(retry);
 }
 const section=team?state.teamSection:"settings";
 const titles={projects:"Team 團隊與專案",learning:"Team 學生與課表",
  billing:"Team 帳務",settings:"設定"};
 $("#settings-page-eyebrow").textContent=team?teamRoleLabel()+(v5TeamUI.isManager?.()?" · 營運":v5TeamUI.isTeaching?.()?" · 授課":""):"SETTINGS · 個人偏好";
 if(team&&section==="projects"&&teamAllowed&&!canOpenTeamSection("learning"))titles.projects="待確認的團隊邀請";
 $("#settings-page-title").textContent=titles[section];
 if(team)$("#breadcrumb-name").textContent=titles[section];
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
 if(state.role==="parent"&&view==="progress")return "students"; // legacy home links
 if(state.role==="parent"&&view==="find-teacher")return view;
 if(state.role==="teacher"&&view==="admissions")return view;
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
  home:"今天",calendar:"課程月曆",billing:state.role==="parent"?"課費":"收款",students:state.role==="parent"?"我的孩子":"學生管理",settings:"設定","find-teacher":"找老師",admissions:"招生與試教","student-work":"作業","student-teachers":"找老師",
  "student-today":"今天","student-calendar":"我的課表","student-learning":"我的課"
 })[state.view]||"今天";
 if(state.role==="student"){
  for(const [panel,route] of [
   ["student-today-panel","student-today"],["student-calendar-panel","student-calendar"],
   ["student-learning-panel","student-learning"],["student-work-panel","student-work"],["student-teachers-panel","student-teachers"]]){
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
 const previous=state.view;
 if(previous!==view)document.getElementById?.("student-next")?.replaceChildren?.();
 state.view=normalizeView(view);
 render();
 applyPreviewReadOnlyControls();
 // Team sections and the workspace switch share the settings view.
 if(previous!==state.view||view==="settings")window.scrollTo?.({top:0,behavior:"instant"});
 // V4 personal views do not request Team records, and Team mode refreshes
 // only the currently selected, database-authorised section.
 refreshWorkspacePanels(isTeamWorkspace()&&state.teamSection==="projects");
 if(state.view==="billing"&&state.role==="parent")void v56FamilyUI.refresh();
 if(state.view==="settings"||state.role==="student"||state.role==="teacher"&&enabledRoles().includes("student")&&state.view==="calendar")
  void v5TeamStudentAuthUI.refresh();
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
 // A device can remember the temporary teacher fallback from before linking.
 if(cached==="teacher"&&isStudent&&!myWorkspace()&&state.enabledRoles.includes("student"))return "student";
 if(state.enabledRoles.includes(cached))return cached;
 const discovered=[isStudent?"student":null,(guardian||invited)?"parent":null,"teacher",...state.enabledRoles];
 return discovered.find(role=>state.enabledRoles.includes(role))||"teacher";
}
function renderRoleSettings(){
 const modes=enabledRoles();
 $$('[data-role-choice]').forEach(item=>item.classList.toggle("hidden",!modes.includes(item.dataset.roleChoice)));
 $$('input[name="enabled-role"]').forEach(input=>input.checked=modes.includes(input.value));
 $("#role-indicator").setAttribute("aria-haspopup",String(modes.length>1));
 if(modes.length>1&&authPhase==="ready")$("#role-indicator").disabled=false;
 if(modes.length===1&&authPhase==="ready"){
  $("#role-indicator").disabled=true;
  $("#role-indicator").setAttribute("aria-label",ROLE_TITLE[state.role]);
 }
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
 if(typeof asCourse==="function"){void loadTeaching();state.calendarRoleFilter="all"}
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
 if(roleChanged)document.getElementById?.("student-next")?.replaceChildren?.();
 state.role=role;
 restoreCalendarMode();
 if(roleChanged){
  state.courseFocus="";
  state.calendarRoleFilter="all";
  document.getElementById?.("connect-now")?.close?.();state.childFocus="";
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
function workspaceTitle(id){
 const name=state.workspaces.find(w=>w.owner_id===id)?.name?.trim();
 const teacher=state.profiles?.find(p=>p.id===id)?.display_name?.trim();
 if(!name||name==="我的家教空間")return teacher||"家教老師";
 return teacher&&teacher!==name?teacher+"（"+name+"）":name;
}
function needsPersonalSetup(){
 if(state.mode!=="live"||!activeUser||state.role!=="teacher"||isTeamWorkspace()||myWorkspace())return false;
 const id=activeUser.id;
 return !state.students.some(s=>s.teacher_id===id)&&!state.lessons.some(l=>l.owner_id===id)
  &&!state.paymentBatches.some(b=>b.teacher_id===id)&&!state.requests.some(r=>r.teacher_id===id);
}
function renderWorkspaceUI(){
 const live=state.mode==="live"&&!!activeUser, teacher=state.role==="teacher", ws=myWorkspace();
 $("#workspace-setup").classList.toggle("hidden",!(live&&teacher&&!ws&&!isTeamWorkspace()));
 $("#workspace-account").classList.toggle("hidden",!live||!teacher);
 $("#workspace-create").classList.toggle("hidden",!!ws);
 $("#workspace-rename").classList.toggle("hidden",!ws);
 $("#workspace-description").textContent=ws?
  "更新家教空間名稱不會修改現有課程或家長權限。":
  "老師建立空間後即可新增學生和課程。學生和家長不需要建立空間。";
 if(ws&&document.activeElement!==$("#workspace-name"))$("#workspace-name").value=ws.name;
 const teachers=[...new Set(state.guardians.filter(g=>live&&g.guardian_id===activeUser.id).map(g=>g.teacher_id))];
 const stale=state.parentTeacherFilter!=="all"&&!teachers.includes(state.parentTeacherFilter);
 $("#parent-teacher-bar").classList.toggle("hidden",!live||state.role!=="parent"||teachers.length<2&&!stale);
 $("#parent-teacher-select").innerHTML='<option value="all">全部老師</option>'+
  (stale?'<option value="'+esc(state.parentTeacherFilter)+'" disabled>連結已失效，請重新選擇老師</option>':'')+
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
 if(state.mode!=="live"||!activeUser||state.role!=="teacher"){toast("請先以老師身分登入");return}
 const ws=myWorkspace();
 if((rename&&!ws)||(!rename&&ws))return;
 const name=$("#workspace-name").value.trim();
 if(loading||isTeamWorkspace())return;
 const error=$("#space-error");
 if(!name||name.length>80){error.textContent="請輸入 1～80 字的家教空間名稱";$("#workspace-name").focus();return}
 error.textContent="";
 const button=rename?$("#workspace-rename"):$("#workspace-create"),owner=activeUser.id,stamp=authDataGeneration;
 const current=()=>activeUser?.id===owner&&authDataGeneration===stamp&&!isTeamWorkspace()&&state.role==="teacher";
 if(button.disabled)return;
 button.disabled=true;
 try{
 const ok=await persist(async()=>{
  if(rename)assertResult(await client.from("workspaces").update({name}).eq("id",ws.id).select("id").single());
  else assertResult(await client.from("workspaces").insert({owner_id:activeUser.id,kind:"individual",name}).select("id").single());
 },{onError:message=>{if(owner===activeUser?.id)error.textContent=message}});
 if(!ok||!current())return;
 if(myWorkspace()?.name!==name){
  error.textContent="資料已儲存，請重新整理確認，無需再次送出。";
  toast(error.textContent);
  return;
 }
 try{await loadTeacherPreferences()}catch{
  if(current())toast("教室已儲存，暫時無法載入常用設定");
  return;
 }
 if(!current())return;
 render();
 if(!rename)setView("home");
 toast(rename?"空間名稱已更新":"家教空間已建立，現在可以新增學生");
 }finally{button.disabled=false}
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
   ["Free","免費","使用中學生 2 人 · 老師 1 位"],
   ["Plus","NT$99／月","使用中學生 20 人 · 老師 1 位"],
   ["Team","NT$399／月","使用中學生 100 人 · 老師 10 位"]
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
 if(team)$("#breadcrumb-name").textContent=titles[section];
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
let inboxSession=null;
function syncInbox(user){
 const button=$("#ops-inbox"),dialog=$("#ops-dialog");
 if(typeof HTMLDialogElement==="undefined"||!button||!dialog||typeof dialog.showModal!=="function")return;
 button.hidden=!user;
 if(!user)button.removeAttribute?.("data-trial-alert");
 const feedbackStart=$("#feedback-start");
 if(feedbackStart)feedbackStart.hidden=!user;
 if(inboxSession===user?.id)return;
 inboxSession=user?.id;
 const list=document.getElementById("ops-messages"),form=document.getElementById("ops-report"),hint=document.getElementById("ops-hint");
 dialog.close();form.reset();list.replaceChildren();hint.textContent="";
 const uid=user?.id;
 let run=0;
 async function load(message=null){
  if(!uid||uid!==activeUser?.id)return;
  const n=++run;
  form.querySelector('button').disabled=true;
  hint.textContent=message?"正在送出…":"正在讀取…";
  try{
   const {data,error}=await client.rpc("center_inbox",{p_body:message,p_topic:$("#ops-topic").value,p_context:supportRole()+" ／ "+(innerWidth<768?"手機版":"電腦版")+" ／ "+String(state.view).slice(0,40)});
   if(uid!==inboxSession||n!==run)return;
   if(error||!data)throw Error();
   list.replaceChildren();
   const add=(title,body)=>{
    const label=document.createElement("strong"),text=document.createElement("p");
    label.textContent=title;text.textContent=body;text.style.overflowWrap="anywhere";list.append(label,text);
   };
   const now=dateKey(tick()),tomorrow=new Date(tick());tomorrow.setDate(tomorrow.getDate()+1);
   const until=dateKey(tomorrow);
   const soon=calendarLessons("all").filter(l=>l.type==="planned"&&l.lesson_date>=now&&l.lesson_date<=until).sort((a,b)=>(a.lesson_date+a.start_time).localeCompare(b.lesson_date+b.start_time));
   if(soon.length)add("今明兩天 · "+soon.length+" 堂預排",soon.map(l=>(l.lesson_date===now?"今天":"明天")+" "+timeLabel(l.start_time)+" "+(l.subject||"課程")).join(" ／ "));
   const pending=unlinkedInvites();
   for(const i of pending){
    const link=document.createElement("button");link.className="secondary-button";link.type="button";
    link.textContent=i.role==="student"?"查看學生邀請":"查看家長邀請";
    link.onclick=()=>{dialog.close();sessionStorage.setItem(joinKey,JSON.stringify({...i,at:Date.now()}));nextInvite()};list.append(link);
   }
   if(data.expiry)add("授權到期提醒",new Date(data.expiry).toLocaleDateString("zh-TW"));
   for(const a of data.news){
    add(a.title||"平台公告",a.body);
    if(!a.seen){
     const mark=document.createElement("button");mark.type="button";mark.textContent="標為已讀";
     mark.onclick=async()=>{if(inboxSession!==uid)return;mark.disabled=true;
      const result=await client.rpc("center_inbox",{p_seen:a.id});
      if(!result.error)mark.remove();else mark.disabled=false;};
     list.append(mark);
    }
   }
   for(const a of data.messages)add(new Date(a.created_at).toLocaleDateString("zh-TW")+" · "+({working:"處理中",open:"待處理",waiting:"等待補充",done:"已結案"}[a.stage]||"待回覆"),a.body+(a.reply?" ／ 客服回覆："+a.reply:""));
   const upcoming=sharedCourseLessons().filter(l=>l.type==="planned"&&l.lesson_date>until)
    .sort((a,b)=>(a.lesson_date+a.start_time).localeCompare(b.lesson_date+b.start_time)).slice(0,3);
   for(const l of upcoming)add(l.moved_from?"補課提醒":"上課提醒",l.lesson_date+" "+l.start_time+"–"+l.end_time+" "+l.subject);
   const mode=state.role;
   const changes=await client.rpc("course_inbox",{teaching:mode==="teacher"});
   if(uid!==inboxSession||n!==run||mode!==state.role)return;
   const visits=await client.rpc('visit_agreement',{persona:mode});
   if(uid!==inboxSession||n!==run||mode!==state.role)return;
   if(Array.isArray(visits.data)){
    const events=visitEvents(visits.data,mode);
    for(const item of events.slice(0,5)){
     add(visitTitle(item,mode),[mode==='student'?'':item.name,item.day,item.time,item.subject,item.mode,mode==='student'&&item.guardian?'':'交通費 NT$'+item.extra].filter(Boolean).join(' · '));
     const open=document.createElement('button');open.type='button';open.textContent='查看上課約定';
     open.onclick=()=>{dialog.close();visitDesk(false,item.id)};list.append(open);
    }
   }
   for(const item of visibleCourseRequests(changes.data?.requests||[]).slice(0,5)){
    add("課表異動 · "+item.name,({pending:"等待老師確認",approved:"老師已同意",declined:"老師已退回"})[item.status]+" ｜ 月曆查看改課紀錄");
   }
   if(!list.children.length)add("暫無通知","客服回覆會出現在這裡。");
   if(message)form.reset();
   hint.textContent=message?"已送出，請在這裡查看回覆。":"每小時最多送出五則。";
  }catch{if(uid===inboxSession&&n===run)hint.textContent="暫時無法確認結果，請稍後重新開啟查看。"}
  finally{if(uid===inboxSession&&n===run)form.querySelector('button').disabled=false}
 }
 const pane=$("#feedback-pane"),feedback=$("#feedback-form"),body=$("#feedback-body");
 const history=$("#feedback-history"),status=$("#feedback-status"),refresh=$("#feedback-refresh");
 const send=feedback.querySelector('button');
 const usable=()=>!!uid&&uid===inboxSession&&uid===activeUser?.id&&authPhase==="ready";
 // Role labels describe the current view. They never grant access to a Team section.
 function supportRole(){
  if(state.role==="student")return "學生";
  if(state.role==="parent")return "家長";
  if(!isTeamWorkspace())return "個人教學";
  if(v5TeamUI.isManager?.())return "團隊主管";
  return v5TeamUI.isTeaching?.()?"團隊老師":"團隊邀請";
 }
 const guide=$("#support-guide"),query=$("#support-query"),results=$("#support-results");
 function renderGuide(){
  const role=supportRole();
  $("#support-role").textContent=role;
  const calendar=["臨時請假或改期怎麼確認？","在課表選原本的日期，查看單堂課與異動紀錄。申請後先等對方確認，再核對新時間，避免重複排課。","課表",state.role==="student"?"student-calendar":"calendar"];
  const shortcuts={
   "學生":[
    ["作業交了嗎？老師看過了嗎？","打開作業查看期限與繳交狀態。「已繳交」表示已送出，「老師已看過」表示老師已查看。尚在掃描的附件請稍後再看，不用重交。","作業","student-work"],
    ["找不到老師的邀請怎麼辦？","核對受邀信箱和目前帳號，再到我的課確認老師連結。若已過期，請老師重新邀請，請勿轉寄。","我的課","student-learning"],
    ["教材或檔案打不開？","先確認選對課程及老師授權的 Google 帳號。仍無法開啟時，請老師檢查原檔的共用權限。","我的課","student-learning"],calendar],
   "家長":[
    ["課費和交通費怎麼核對？","選擇孩子與上課月份，逐堂核對時間與費用。已回報付款仍須老師確認，金額有疑問時請先向老師確認，不要重複付款。","課費","billing"],
    ["找不到孩子或老師邀請？","核對受邀信箱，在孩子頁檢查連結。若尚未收到邀請，請老師核對學生與家長信箱後再邀請。","孩子","students"],
    ["可以代孩子交作業嗎？","家長能查看學習進度。請讓孩子登入自己的學生帳號，在作業頁繳交。","孩子","students"],calendar],
   "個人教學":[
    ["下課後如何記錄與交代作業？","打開預排課程的「課後速記」，核對實際時間、學習重點、作業及下次上課。應收金額與實際收款分開確認。","課表","calendar"],
    ["如何新增學生或邀請家長？","先建立個人教室，新增學生後再邀請學生或家長。名額已滿時可封存不再授課的學生，保留歷史紀錄。","學生","students"],
    ["收款金額怎麼核對？","依上課月份核對課費、交通費及付款紀錄，實際收到後再確認入帳。","收款","billing"],
    ["怎麼切換個人和團隊？","已有團隊或收到邀請時，使用頁首「切換至團隊」。若沒看到，先核對登入信箱與邀請狀態。個人學生和帳務不會跟著搬移。","設定","settings"],calendar],
   "團隊主管":[
    ["老師看不到指派的課？","確認老師已接受邀請、加入正確專案，並核對課表的專案與週次。","團隊","projects"],
    ["核准師資後為何沒顯示？","團隊介紹頁可審閱成員。教室若仍是私人草稿，核准後也不會公開。老師撤回後需要本人重新送審。","團隊","projects"],
    ["怎麼核對團隊帳務？","先選擇正確教室與月份，再核對授課、收款與拆帳。個人教學的收款請切回個人查看。","帳務","billing"]],
   "團隊老師":[
    ["課表中找不到自己的課？","核對本週與專案，請主管確認指派。個人家教與團隊授課分開管理，無須重建個人教室。","課表","learning"],
    ["如何送審或撤回師資簡介？","到「我的團隊簡介」確認狀態。只有本人可以送審或撤回，授課資格與簡介展示分開處理。","團隊","projects"]],
   "團隊邀請":[
    ["收到團隊邀請，接下來呢？","核對登入信箱和教室名稱，確認邀請內容後由本人決定是否加入。授課前仍需主管指派專案。","團隊","projects"]]
  };
  const search=query.value.normalize("NFKC").trim().toLowerCase().split(/\s+/);
  const matches=shortcuts[role].filter(item=>search.every(word=>item.slice(0,3).join(" ").toLowerCase().includes(word)));
  $("#support-count").textContent=matches.length?matches.length+" 則操作說明":"找不到相符的說明，請試試其他關鍵字或直接填寫問題。";
  results.replaceChildren();
  for(const [title,answer,label,view] of matches){
   const item=document.createElement("details"),summary=document.createElement("summary");
   const tip=document.createElement("p"),go=document.createElement("button");
   summary.textContent=title;tip.textContent=answer;
   go.type="button";go.textContent="前往"+label;
   go.onclick=()=>{
    if(!usable())return;
    if(supportRole()!==role){renderGuide();return}
    const team=state.role==="teacher"&&isTeamWorkspace();
    if(team&&!canOpenTeamSection(view)){renderGuide();return}
    dialog.close();
    if(team)setTeamSection(view);else setView(view);
   };
   item.append(summary,tip,go);results.append(item);
  }
 }
 guide.open=false;query.value="";results.replaceChildren();$("#support-role").textContent="";
 query.oninput=renderGuide;
 guide.ontoggle=()=>{if(guide.open&&usable())renderGuide()};
 $("#support-contact").onclick=()=>{
  if(!usable())return;
  guide.open=false;
  form.querySelector("textarea").focus();
 };
 const updatePrompt=()=>{
  body.placeholder=({"操作卡住":"在哪個步驟卡住？你原本想完成什麼？","希望新增":"希望多一個什麼功能？它可以幫你做什麼？","用得順手":"哪個操作最省時間？"}[feedback.elements.experience.value]);
  $("#feedback-count").textContent=body.value.length+" / 500";
 };
 let writing=false,revision=0;
 feedback.reset();history.replaceChildren();status.textContent="";
 body.disabled=refresh.disabled=send.disabled=false;
 feedback.querySelector("fieldset").disabled=false;
 feedback.onchange=body.oninput=updatePrompt;
 updatePrompt();
 const showStatus=(text,warning=false)=>{
  status.textContent=text;
  status.classList.toggle("feedback-warning",warning);
 };
 async function feedbackRequest(message=null){
  if(!usable()||writing)return;
  const current=++revision;
  const valid=()=>usable()&&revision===current;
  writing=!!message;
  send.disabled=refresh.disabled=true;
  body.disabled=feedback.querySelector("fieldset").disabled=writing;
  const topic="試用回饋｜"+feedback.elements.experience.value;
  const role=supportRole();
  showStatus(message?"正在送出…":"正在讀取回饋…");
  let saved=false;
  try{
   const {data,error}=await client.rpc("center_inbox",{p_body:message,p_topic:topic,p_context:role+" ／ "+(innerWidth<768?"手機版":"電腦版")});
   if(!valid())return;
   if(error?.message?.includes("每小時最多五則"))return showStatus("每小時最多五則。已保留內容，請稍後再試。",true);
   if(error||!Array.isArray(data?.messages))throw Error();
   if(message){saved=true;feedback.reset();updatePrompt()}
   history.replaceChildren();
   const messages=data.messages.filter(m=>m.topic==="試用回饋"||m.topic?.startsWith("試用回饋｜"));
   for(const m of messages){
    const item=document.createElement("article");
    const line=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;item.append(el)};
    const stage=({working:"處理中",open:"待處理",waiting:"等待補充",done:"已結案"})[m.stage]||"待回覆";
    line("strong",(m.topic.split("｜")[1]||"試用回饋")+" · "+stage);
    line("small",new Date(m.created_at).toLocaleDateString("zh-TW"));
    line("p",m.body);
    if(m.reply)line("blockquote","客服回覆　"+m.reply);
    history.append(item);
   }
   if(!messages.length)history.textContent="最近的客服紀錄中還沒有回饋。";
   showStatus(message?"已送出，謝謝你！可在下方查看處理進度與回覆。":"每小時最多五則。下方顯示最近 30 則客服紀錄中的回饋。");
  }catch{
   if(valid())showStatus(saved?"回饋已送出，請更新紀錄。":message?"未能確認是否送達。請先更新紀錄，避免重複送出。":"未能更新回饋紀錄，請稍後重試。",true);
  }finally{
   if(valid()){
    writing=false;
    body.disabled=feedback.querySelector("fieldset").disabled=send.disabled=refresh.disabled=false;
   }
  }
 }
 const sensitive=value=>/[^\s@]+@[^\s@]+|(?:\d[\s-]?){9,}|(?:密碼|驗證碼|password|OTP)\s*[:：=]\s*\S/i.test(value.normalize("NFKC"));
 feedback.onsubmit=e=>{
  e.preventDefault();
  if(!usable()||writing||send.disabled)return;
  const value=body.value.trim();
  if([...value].length<3||value.length>500)return showStatus("請填寫 3 至 500 字。",true);
  if(sensitive(value))
   return showStatus("內容可能包含個人資料，請移除信箱、電話、密碼或付款資訊。",true);
  void feedbackRequest(value);
 };
 function openInbox(showFeedback){
  if(!usable())return;
  if(!showFeedback){
   guide.open=false;query.value="";results.replaceChildren();
   $("#support-role").textContent=supportRole();
  }
  pane.hidden=!showFeedback;$("#ops-standard").hidden=showFeedback;
  $("#ops-title").textContent=showFeedback?"使用回饋":"通知與客服";
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  if(showFeedback){feedback.querySelector("input:checked").focus({preventScroll:true});void feedbackRequest()}
  else void load();
 }
 refresh.onclick=()=>void feedbackRequest();
 $("#feedback-shortcut").onclick=()=>openInbox(true);
 if(feedbackStart)feedbackStart.onclick=()=>openInbox(true);
 const trials=$("#ops-trials");if(trials)trials.onclick=()=>{dialog.close();void startPrivateTrials()};
 $("#feedback-back").onclick=button.onclick=()=>openInbox(false);
 form.onsubmit=e=>{
  e.preventDefault();
  if(!usable()||form.querySelector('button').disabled)return;
  const value=form.querySelector('textarea').value.trim();
  if([...value].length<3||value.length>800){hint.textContent="請填寫 3 至 800 字。";return}
  if(sensitive(value)){hint.textContent="請移除信箱、電話、密碼或付款資訊，保留操作步驟即可。";return}
  void load(value);
 };
}
function renderAuthUI(){
 const waiting=authPhase==="checking"||logoutPending;
 const failed=authPhase==="error";
 const previewUnavailable=previewBackendUnavailable();
 const oauthFailed=!waiting&&!failed&&!!oauthCallbackIssue;
 const identified=authPhase==="ready"&&!!activeUser;
 syncInbox(identified?activeUser:null);
 $("#login-heading").textContent=waiting?"正在為你準備好好上課":previewUnavailable?
  "預覽環境尚未開放登入":failed?"剛剛沒有成功開啟課程":
  oauthFailed?"Google 登入尚未完成":"歡迎來到好好上課";
 $("#login-description").textContent=waiting?
  "稍等一下，我們正在整理你的課程和學習紀錄。":
  previewUnavailable?"此預覽尚未連接獨立測試資料庫，不能登入或修改課程與帳務。":
  failed?"你的課程暫時無法顯示，請再試一次。":
  oauthFailed?oauthCallbackIssue:
  "實體家教的每一堂課，從排課、出席到學費，老師和家庭一起確認。";
 if(logoutPending){
  $("#login-heading").textContent="正在安全登出";
  $("#login-description").textContent="清除這台裝置的登入資訊後，就能切換帳號。";
 }else if(googlePending&&waiting){
  $("#login-heading").textContent="正在前往 Google";
  $("#login-description").textContent="請在 Google 選擇要使用的帳號。";
 }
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
 if(identified&&typeof resumePrivateTrial==="function")resumePrivateTrial();
 if(document.body?.dataset){
  document.body.dataset.tone=identified?(teamMode&&v5TeamUI.isManager?.()?"manager":role):"";
  document.body.classList.toggle("one-role",identified&&enabledRoles().length===1);
 }
 const adminLink=$("#system-admin-shortcut");
 const isAuthorizedAdmin=adminShortcutUser===activeUser?.id&&adminShortcutEnabled;
 adminLink?.classList.toggle("hidden",!(identified&&teacher&&isAuthorizedAdmin));
 document.body?.classList?.toggle("teacher-personal-workspace",identified&&teacher&&!teamMode);
 document.body?.classList?.toggle("teacher-team-workspace",teamMode);
 document.body?.classList?.toggle("personal-setup-only",identified&&needsPersonalSetup());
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
 $("#top-add").style.display=teacher&&!teamMode&&["home","calendar"].includes(state.view)?"":"none";
 if(typeof dailyNavigation==="function")dailyNavigation(state,identified,teamMode);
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
 v5TeamStudentAuthUI.render();
 if(typeof beginJourney==="function")courseStrip();

 if(typeof dailyFamily==="function"){
  dailyFamily(state,identified&&role==="parent"?visibleStudents(true):[],value=>{
   state.childFocus=value;render();
   if(state.view==="billing")void v56FamilyUI.refresh();
  },workspaceTitle);
  dailyHomework(identified&&state.mode==="live"&&!teamMode?{
    uid:activeUser.id,role,view:state.view,client,openWork,setView,
    ready:student?!!state.studentPortal?.students?.length:teacher&&!!myWorkspace()
  }:null);
 }
 // The login gate is not a dashboard mode. Never rebuild payment summaries,
 // student records or lesson content when there is no verified active account.
 if(typeof renderLessonDesk==="function"){
  const identityUid=activeUser?.id,deskWorkspace=identified&&teacher?myWorkspace()?.id:null;
  renderLessonDesk(identified&&teacher&&!teamMode&&state.mode==="live"&&state.view==="home"&&deskWorkspace?{
   uid:identityUid,workspace:deskWorkspace,lessons:visibleLessons(),students:visibleStudents(),official:inOfficialAccounting,showQA:state.showQaAccounting,
   valid:()=>authPhase==="ready"&&state.mode==="live"&&state.role==="teacher"&&!isTeamWorkspace()&&state.view==="home"&&activeUser?.id===identityUid&&myWorkspace()?.id===deskWorkspace,
   openBilling:month=>{state.month=month?parseDate(month+"-01"):tick();setView("billing")},
   onboarding:document.getElementById?.("first-class")?.hidden===false,
   schedule:()=>openRecord(),training:()=>setView("admissions"),
   afterClass:quickLesson,openLessonPopup:id=>{openLessonPopup(id);setLessonEditorMode(true)},openPeriodModal,openRecord,openStudentManager,openClassroom,openMaterials,visitDesk,travelPlanner
  }:null);
 }
 if(typeof showPath==="function")showPath(null);
 if(!identified){renderPreviewReadOnlyShell();return}
 // Role preference checkboxes are on the separate settings page.
 if(typeof journeyActions==="function"){
  document.body.classList.toggle("journey-parent-empty",state.role==="parent"&&!state.guardians.some(g=>g.guardian_id===activeUser?.id)&&state.mode==="live");
 }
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
 const ls=monthLessons().filter(l=>teacher||!state.childFocus||l.student_id===state.childFocus),done=ls.filter(l=>l.type==="lesson"),pending=done.filter(l=>lessonBalance(l).confirmed < lessonBalance(l).total-0.005);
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
function dailyUpcoming(l,today){
 const t=tick(),end=l.end_date||l.lesson_date;
 return end>today||end===today&&(!l.end_time||timeLabel(l.end_time)>String(t.getHours()).padStart(2,"0")+":"+String(t.getMinutes()).padStart(2,"0"));
}
function renderHomeFocus(){
 const root=$("#home-focus"),parent=state.role==="parent",teacher=state.role==="teacher";
 $("#metrics").classList.toggle("hidden",parent);
 $("#home-grid").classList.toggle("hidden",parent);
 if(!activeUser||state.mode!=="live"||(!teacher&&!parent)){root.innerHTML="";return}
 const today=dateKey(tick());
 if(teacher){
  const lessons=visibleLessons().concat(typeof asCourse==="function"?teamTeaching:[]).filter(l=>l.type!=="leave"&&l.type!=="moved");
  const todayLessons=lessons.filter(l=>l.lesson_date===today).sort((a,b)=>asText(a.start_time).localeCompare(asText(b.start_time)));
  const unfinished=state.lessons.filter(l=>l.owner_id===activeUser.id&&l.type==="lesson"
    &&sameMonth(l.lesson_date,tick())&&(!String(l.lesson_content||"").trim()
      ||l.focus_rating==null||l.mood_rating==null))
   .sort((a,b)=>String(b.lesson_date).localeCompare(String(a.lesson_date)));
  const unconfirmedBatches=state.paymentBatches.filter(b=>b.teacher_id===activeUser.id&&b.status==="pending"&&!isQaBatch(b));
  const unconfirmedRequests=state.requests.filter(r=>r.teacher_id===activeUser.id&&r.kind==="payment"&&r.status==="pending");
  const unconfirmed=unconfirmedBatches.length+unconfirmedRequests.length;
  const current=todayLessons.find(l=>l.type==="planned"&&dailyUpcoming(l,today));
  const classDetail=current?esc((studentFor(current)?.name||current.student||"學生")+" · "+(current.subject||"課程")+" · "+timeLabel(current.start_time)):
   todayLessons.length?"今天的課程已結束 · "+esc(studentFor(todayLessons.at(-1))?.name||""):"今天沒有安排課程";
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
 const children=visibleStudents().filter(s=>!state.childFocus||s.id===state.childFocus);
 const allowed=new Set(children.map(s=>s.id));
 const visible=visibleLessons().filter(l=>allowed.has(l.student_id)&&l.type!=="leave"&&l.type!=="moved");
 const next=visible.filter(l=>l.type==="planned"&&dailyUpcoming(l,today))
  .sort((a,b)=>(a.lesson_date+" "+asText(a.start_time)).localeCompare(b.lesson_date+" "+asText(b.start_time)))[0];
 const completed=state.lessons.filter(l=>allowed.has(l.student_id)&&l.type==="lesson")
  .sort((a,b)=>(b.lesson_date+" "+asText(b.start_time)).localeCompare(a.lesson_date+" "+asText(a.start_time)));
 if(typeof showPath==="function"&&state.view==="students")showPath("family",completed,children);
 const latest=completed[0];
 const monthRecords=completed.filter(l=>asText(l.lesson_date).slice(0,7)===today.slice(0,7)&&inOfficialAccounting(l));
 const balance=monthRecords.reduce((a,l)=>{const b=lessonBalance(l);a.available+=b.available;a.pending+=b.pending;a.confirmed+=b.confirmed;return a},
  {available:0,pending:0,confirmed:0});
 const nextName=next?esc((studentFor(next)?.name||next.student||"孩子")+" · "+(next.subject||"課程")):"還沒有下一堂課的安排";
 const nextTime=next?esc(prettyDate(next.lesson_date)+" · "+timeLabel(next.start_time)+"–"+timeLabel(next.end_time)):
  "有新的課程安排時，會顯示在這裡。";
 const content=latest?esc(latest.lesson_content||"老師尚未填寫這堂課的學習內容。"):
  "完成上課後，老師寫下的學習重點就會出現在這裡。";
 const stars=latest?'<div class="home-focus-rating">專注度：'+compactStars(latest.focus_rating)+
  '　學生心情：'+compactStars(latest.mood_rating)+'</div>':"";
 const name=latest?esc((studentFor(latest)?.name||latest.student||"孩子")+" · "+(latest.subject||"課程")):"尚無學習紀錄";
 const childrenLine=!children.length&&state.childFocus?'<p>連結已變更，請重新選擇孩子。</p>':children.length?'<p>已連結：'+children.map(s=>esc(s.name)).join("、")+'</p>':
  '<p>還沒有連結孩子的課程，請先接受老師的邀請。</p>';
 root.innerHTML='<div class="home-focus-heading"><div><p class="mini-label">孩子的學習，一目了然</p>'+
  '<h2>孩子最近的課程安排</h2><p>下一堂什麼時候上課、最近學了什麼、費用處理到哪裡。</p>'+childrenLine+
  '</div><button type="button" class="home-focus-heading-link" data-view="progress">查看孩子的學習 ↗</button></div>'+
  '<div class="home-parent-grid"><article class="home-focus-tile home-parent-next"><span class="home-focus-kicker">下一堂課</span>'+
   '<strong class="home-focus-lesson-name">'+nextName+'</strong><p>'+nextTime+'</p>'+
   '<button type="button" class="home-focus-link" data-view="calendar"'+(next?' data-date="'+esc(next.lesson_date)+'"':'')+
   '>查看課程安排 ↗</button></article>'+
  '<article class="home-focus-tile home-parent-learning"><span class="home-focus-kicker">最近一次學習</span>'+
   '<strong class="home-focus-lesson-name">'+name+'</strong><p>'+content+'</p>'+stars+
   '<button type="button" class="home-focus-link" data-view="progress">查看完整學習紀錄 ↗</button></article>'+
  '<article class="home-focus-tile home-parent-payment"><span class="home-focus-kicker">本月費用</span>'+
   '<div class="home-payment-lines"><div><span>尚待回報付款</span><strong>'+money(balance.available)+
   '</strong></div><div><span>已回報，等老師確認</span><strong>'+money(balance.pending)+
   '</strong></div><div><span>老師已確認收到</span><strong>'+money(balance.confirmed)+
   '</strong></div></div><button type="button" class="home-focus-link" data-view="billing" data-current-month>查看付款紀錄 ↗</button></article></div>';
}
function visitBreakdown(l){
 if(l.type!=='lesson'||!(Number(l.visit_fee)>0))return '';
 return '<small class="visit-detail">課費 '+money(Number(l.total_amount)-Number(l.visit_fee))+' ＋ 交通費 '+money(l.visit_fee)+'</small>';
}
function rowHTML(l,full=false,readOnly=false){
 if(l.source==="team")return '<div class="team-agenda-row"><strong>'+esc(timeLabel(l.start_time))+'–'+esc(timeLabel(l.end_time))+'</strong> '+esc(l.subject)+' · 團隊 · '+esc(l.type==="leave"?"已取消":l.type==="lesson"?"已完成":"已安排")+'</div>';
 const s=studentFor(l),name=s?.name||l.student||"學生",p=pillClass(l);
 const actions=readOnly?"":state.role==="teacher"?(
  (l.type==="planned"?'<button class="mini-action" data-action="complete" data-id="'+esc(l.id)+'">完成上課</button>':"")+
  (l.type==="lesson"&&l.status==="家長已付款"&&!state.paymentBatchItems.some(i=>i.lesson_id===l.id)?'<button class="mini-action" data-action="received" data-id="'+esc(l.id)+'">確認單堂收款</button>':"")+
  (full && l.type!=="moved"?'<button class="mini-action" data-action="edit" data-id="'+esc(l.id)+'">編輯</button><button class="mini-action" data-action="change-lesson" data-id="'+esc(l.id)+'">改期／請假</button>'+(l.type==="planned"&&!lessonLocked(l)?'<button class="mini-action" data-action="cancel-lesson" data-id="'+esc(l.id)+'">取消課程</button>':"")+((l.type==="leave"||l.moved_from||(l.schedule_id&&l.scheduled_date&&l.lesson_date!==l.scheduled_date))?'<button class="mini-action" data-action="restore-lesson" data-id="'+esc(l.id)+'">恢復原安排</button>':""):(full&&l.type==="moved"?'<button class="mini-action" data-action="restore-lesson" data-id="'+esc(l.id)+'">還原原日期</button>':""))+
  (full&&l.type==="lesson"&&!isVirtualOccurrence(l)?'<button class="mini-action" data-action="toggle-estimated" data-id="'+esc(l.id)+'">'+(l.time_accuracy==="estimated"?"標為準確時間":"標為估計時間")+'</button>':"")
 ):(l.type==="planned"||l.type==="lesson"?'<button class="mini-action" data-action="leave-request" data-id="'+esc(l.id)+'">請假</button>':"");
 const pay=state.role==="parent" && l.type==="lesson"&&lessonBalance(l).available>0?'<button class="mini-action" data-action="payment-period-single" data-id="'+esc(l.id)+'">我已付款</button>':"";
 return '<div class="lesson-row"><span class="lesson-color '+(p==="paid"?"sage":"")+'"></span><div class="lesson-main"><button type="button" class="day-lesson-open" data-action="open-lesson" data-id="'+esc(l.id)+'">'+esc(name)+' · '+esc(l.subject||s?.subject||"課程")+'</button><small>'+prettyDate(l.lesson_date)+' · '+esc(timeLabel(l.start_time))+'–'+esc(timeLabel(l.end_time))+(l.time_accuracy==="estimated"?' · 時間為估計':"")+(s?.is_qa?' · QA 測試資料':"")+'</small>'+(full&&!readOnly?visitBreakdown(l):'')+'</div><div class="row-actions"><span class="pill '+p+'">'+esc(statusLabel(l))+'</span>'+(full?'<span class="lesson-amount">'+money(l.type==="lesson"?l.total_amount:0)+'</span>':"")+(l.schedule_id?'<span class="repeat-marker" title="固定課表">↻</span>':"")+actions+pay+'</div></div>';
}
function renderNext(){
 const next=visibleLessons().concat(state.role==="teacher"&&typeof asCourse==="function"?teamTeaching:[]).filter(l=>l.type==="planned"&&l.lesson_date>=dateKey(tick())).sort((a,b)=>(a.lesson_date+" "+a.start_time).localeCompare(b.lesson_date+" "+b.start_time))[0];
 $("#next-lesson").innerHTML=next?'<h2 class="next-heading">'+esc((studentFor(next)?.name||next.student||"學生")+' · '+next.subject)+'</h2><div class="next-meta"><span class="date-tag">'+prettyDate(next.lesson_date)+'</span><span>'+esc(timeLabel(next.start_time))+' – '+esc(timeLabel(next.end_time))+'</span></div><div class="next-actions"><button class="button-outline" data-view="calendar" data-date="'+esc(next.lesson_date)+'">查看這一天 ↗</button>'+(next.source==="team"?"":state.role==="teacher"?'<button class="text-link" data-action="complete" data-id="'+esc(next.id)+'">完成上課</button>':'<button class="text-link" data-action="leave-request" data-id="'+esc(next.id)+'">我要請假</button>')+'</div>':'<div class="empty">目前沒有即將開始的課程。<br>慢慢來，也是一種很好的節奏。</div>';
}
function renderRecent(){
 const rows=visibleLessons().filter(l=>l.type!=="leave"&&l.type!=="moved").sort((a,b)=>(b.lesson_date+" "+b.start_time).localeCompare(a.lesson_date+" "+a.start_time)).slice(0,4);
 $("#recent-lessons").innerHTML=rows.length?rows.map(l=>rowHTML(l)).join(""):'<div class="empty">還沒有課程紀錄。新增第一堂課，開始累積吧。</div>';
}
function daysForMonth(month){
 const y=month.getFullYear(),m=month.getMonth(),start=new Date(y,m,1),offset=(start.getDay()+6)%7;return Array.from({length:42},(_,i)=>new Date(y,m,1+i-offset));
}
function renderMiniCalendar(){
 $("#mini-month").textContent=(state.month.getFullYear())+" 年 "+(state.month.getMonth()+1)+" 月";
 const all=new Set(calendarLessons().map(l=>l.lesson_date));
 $("#mini-calendar").innerHTML='<div class="mini-weekdays">'+["一","二","三","四","五","六","日"].map(w=>"<span>"+w+"</span>").join("")+'</div><div class="mini-days">'+daysForMonth(state.month).map(d=>{const key=dateKey(d);return '<span class="mini-day '+(d.getMonth()!==state.month.getMonth()?"outside ":"")+(key===dateKey(tick())?"today ":"")+(all.has(key)?"has-event ":"")+'">'+d.getDate()+'</span>'}).join("")+'</div>';
}
function renderFullCalendar(){
 if(state.role==="parent"&&(state.childFocus||state.parentTeacherFilter!=="all"))state.calendarRoleFilter="parent";
 $("#calendar-month").textContent=state.month.getFullYear()+"年 "+(state.month.getMonth()+1)+"月";
 const ls=calendarLessons();
 $("#calendar-grid").innerHTML=daysForMonth(state.month).map(d=>{
  const day=dateKey(d),items=ls.filter(l=>l.lesson_date===day).sort((a,b)=>asText(a.start_time).localeCompare(asText(b.start_time)));
  return '<div class="calendar-cell '+(d.getMonth()!==state.month.getMonth()?"outside ":"")+(state.selected===day?"selected ":"")+(items.length?"has-events":"")+'" data-day="'+day+'" role="button" tabindex="0" aria-label="'+prettyDate(day)+' '+items.length+'堂課"><div class="day-number '+(day===dateKey(tick())?"today":"")+'">'+d.getDate()+'</div>'+items.slice(0,2).map(l=>'<button type="button" class="calendar-event lesson-event-click '+(l.type==="leave"||l.type==="moved"?"leave":l.type==="lesson"?"done":"")+'" data-action="open-lesson" data-id="'+esc(l.id)+'">'+esc((state.calendarRoleFilter==="all"&&l.calendarRoles?.length?l.calendarRoles.map(role=>({teacher:"老師",parent:"家長",student:"學生"}[role]||role)).join("/")+" · ":"")+(l.type==="moved"?"改期":l.type==="leave"?"請假":(studentFor(l)?.name||l.student||"學生")))+' '+esc(timeLabel(l.start_time))+'</button>').join("")+(items.length>2?'<div class="more-count">＋'+(items.length-2)+' 堂</div>':"")+'</div>';
 }).join("");
 $("#selected-date-title").textContent=prettyDate(state.selected)+" 的課程";
 const rows=ls.filter(l=>l.lesson_date===state.selected).sort((a,b)=>asText(a.start_time).localeCompare(asText(b.start_time)));
 $("#agenda-list").innerHTML=rows.length?rows.map(l=>(state.calendarRoleFilter==="all"&&l.calendarRoles?.length?'<span class="calendar-role-tag">'+l.calendarRoles.map(role=>({teacher:"老師",parent:"家長",student:"學生"}[role]||role)).join("/")+'</span>':"")+rowHTML(l,true,state.calendarRoleFilter==="all")).join(""):'<div class="empty">這天目前還沒有課程，可以好好休息一下。</div>';
 $("#agenda-add").style.display=state.role==="teacher"?"":"none";
 $("#manage-schedules").style.display=state.role==="teacher"?"":"none";
 renderCalendarDisplay();
}
function renderCalendarDisplay(){
 const roleSelect=$("#calendar-role-filter");
 if(roleSelect){
  const roles=enabledRoles();
  const familyView=state.role==="parent"&&(state.childFocus||state.parentTeacherFilter!=="all");
  const options=familyView?[["parent","孩子的課表"]]:[["all","全部"],["teacher","老師"],["parent","家長"],["student","學生"]].filter(([r])=>r==="all"||roles.includes(r));
  roleSelect.replaceChildren(...options.map(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;return option}));
  if(!options.some(([value])=>value===state.calendarRoleFilter))state.calendarRoleFilter="all";
  roleSelect.value=familyView?"parent":state.calendarRoleFilter;
  roleSelect.disabled=!!familyView;
 }
 const lessons=calendarLessons().filter(l=>sameMonth(l.lesson_date,state.month))
  .sort((a,b)=>(a.lesson_date+" "+asText(a.start_time)).localeCompare(b.lesson_date+" "+asText(b.start_time)));
 const helpers={studentName:l=>{
  const roles=(l.calendarRoles||[]).map(role=>ROLE_TITLE[role]||role);
  const prefix=state.calendarRoleFilter==="all"&&roles.length?roles.join("/")+" · ":"";
  return prefix+(l.source==="team"?"團隊":studentFor(l)?.name||l.student||"學生")
 },prettyDate,timeLabel,statusLabel,esc};
 const listed=state.calendarMode==="list";
 $("#month-overview").textContent=monthSummary(lessons)+" · 點日期管理當日安排";
 $("#calendar-month-view").classList.toggle("hidden",listed);
 $("#calendar-month-preview").classList.toggle("hidden",listed);
 $("#calendar-list-view").classList.toggle("hidden",!listed);
 $$("[data-calendar-mode]").forEach(b=>{const active=b.dataset.calendarMode===state.calendarMode;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active))});
 if(listed)$("#month-lesson-list").innerHTML=monthAgendaMarkup(lessons,helpers);
 else{
  const upcoming=lessons.filter(l=>l.lesson_date>=dateKey(tick()));
  const preview=(upcoming.length?upcoming:lessons.slice(-5)).slice(0,5);
  $("#month-lesson-preview").innerHTML=monthAgendaMarkup(preview,helpers);
 }
 // Mobile month cells remain compact while still revealing lesson counts and full entries below.
 const counts=new Map();
 for(const l of calendarLessons()){if(l.type!=="moved")counts.set(l.lesson_date,(counts.get(l.lesson_date)||0)+1)}
 $$(".calendar-cell").forEach(cell=>{
  const n=counts.get(cell.dataset.day)||0;
  if(n){const mark=document.createElement("span");mark.className="mobile-lesson-count";mark.setAttribute("aria-hidden","true");mark.textContent=n+"堂";cell.appendChild(mark)}
 });
}
function calendarModeStorageKey(){
 return activeUser?.id&&["teacher","parent"].includes(state.role)
  ?CALENDAR_MODE_STORAGE+"_"+activeUser.id+"_"+state.role:null;
}
function restoreCalendarMode(){
 const key=calendarModeStorageKey();
 state.calendarMode=key&&localStorage.getItem(key)==="list"?"list":"month";
}
function changeCalendarMode(mode){
 if(mode!=="month"&&mode!=="list")return;
 state.calendarMode=mode;
 const key=calendarModeStorageKey();
 if(key)localStorage.setItem(key,mode);
 renderFullCalendar();
 applyPreviewReadOnlyControls();
}

function renderStudentBilling(lessons){
 const card=$("#billing-student-card");
 card.classList.toggle("hidden",state.role!=="teacher");
 if(state.role!=="teacher")return;
 const byStudent=new Map();
 for(const lesson of lessons){
  const sid=lesson.student_id||"unknown";
  if(!byStudent.has(sid))byStudent.set(sid,{student:studentFor(lesson)?.name||lesson.student||"學生",rows:[],subjects:new Set(),total:0,confirmed:0,pending:0,available:0});
  const a=byStudent.get(sid),b=lessonBalance(lesson);
  a.rows.push(lesson);a.subjects.add(lesson.subject||"課程");
  a.total+=Math.round(b.total*100);a.confirmed+=Math.round(b.confirmed*100);
  a.pending+=Math.round(b.pending*100);a.available+=Math.round(b.available*100);
 }
 const content=[...byStudent.entries()].sort((a,b)=>b[1].available-a[1].available||a[1].student.localeCompare(b[1].student,"zh-Hant"));
 $("#billing-student-summary").innerHTML=content.length?content.map(([id,g])=>
 '<details class="student-bill-row"><summary><span class="student-bill-name"><strong>'+esc(g.student)+'</strong><small>'+esc([...g.subjects].join(" · "))+' · '+g.rows.length+' 堂已完成</small></span>'+
 '<span class="student-bill-numbers"><strong>應收 '+money(g.total/100)+'</strong><small>已確認 '+money(g.confirmed/100)+' · 待確認 '+money(g.pending/100)+' · 尚未回報 '+money(g.available/100)+'</small></span></summary>'+
 '<div class="student-bill-detail">'+g.rows.sort((a,b)=>a.lesson_date.localeCompare(b.lesson_date)).map(l=>{
  const balance=lessonBalance(l);
  return '<div class="student-bill-line"><span><strong>'+esc(l.subject||"課程")+'</strong><small>'+esc(l.lesson_date)+' · '+esc(String(l.hours||0))+' 小時</small></span><span><strong>'+money(balance.total)+'</strong><small>已確認 '+money(balance.confirmed)+' ／ 待確認 '+money(balance.pending)+'</small></span></div>';
 }).join("")+'</div></details>').join(""):'<div class="empty">這個月尚無已完成且需要結算的課程。</div>';
}
// A parent statement uses completed lessons, never transfer dates. The saved
// total already includes accepted travel and any lesson-pass deduction.
function familyBillRows(completed){
 const linked=new Map(visibleStudents().filter(s=>!s.is_qa).map(s=>[s.id,s.teacher_id]));
 const rows=new Map();
 for(const lesson of completed){
  if(!lesson.id||lesson.type!=="lesson"||!linked.has(lesson.student_id)||
     linked.get(lesson.student_id)!==lesson.owner_id||lesson.source==="team")continue;
  rows.set(lesson.id,lesson);
 }
 return [...rows.values()];
}
function familyBillFees(lesson){
 const total=Math.round(Number(lesson.total_amount)*100);
 const travel=Math.round(Number(lesson.visit_fee??0)*100);
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(travel)||travel<0||travel>total)return null;
 return {tuition:total-travel,travel};
}
function familyBillOverview(rows,totals){
 const people=visibleStudents();
 if(!people.length){
  const hint=state.childFocus||state.parentTeacherFilter!=="all"
   ?"連結已變更，請重新選擇孩子或老師。"
   :"連結孩子後，就能查看老師分享的課費。";
  return '<div class="family-bill-empty">'+hint+'</div>';
 }
 if(!rows.length)return '<div class="family-bill-empty">這個月尚無可列入帳單的課程。可切換月份或查看下方付款紀錄。</div>';
 let travel=0,tuition=0,verified=true;
 for(const lesson of rows){
  const fees=familyBillFees(lesson);
  if(!fees){verified=false;break}
  travel+=fees.travel;tuition+=fees.tuition;
 }
 const {billed,confirmed,pending,available}=totals;
 const label=people.length===1?familyPaymentLabel(people[0]):"全部孩子";
 const breakdown=verified?"課費 "+money(tuition/100)+" ＋ 交通費 "+money(travel/100):"費用組成請向老師確認";
 const note=pending>0?"待確認金額已從待付款餘額扣除，請勿重複付款。":
  available>0?"若已付給老師，可在下方回報。平台不會自動扣款。":
  billed>0?"老師已確認本月全部課費。":"本月課程無須另行付款。";
 const metric=(name,value,tone)=>'<div class="family-bill-metric '+tone+'"><dt>'+name+'</dt><dd>'+money(value)+'</dd></div>';
 return '<section class="family-bill" aria-label="個人家教課費總覽">'+
  '<header><div><strong>'+esc(label)+'</strong><small>個人家教 · 已上課 '+rows.length+' 堂</small></div>'+
  '<div><small>本月課程費用</small><strong>'+money(billed)+'</strong></div></header>'+
  '<p class="family-breakdown">'+breakdown+'</p>'+
  '<dl>'+metric("待付款餘額",available,"due")+metric("已回報，等老師確認",pending,"waiting")+
  metric("老師已確認收到",confirmed,"received")+'</dl><p class="family-note">'+note+'</p></section>';
}
function familyBillLine(lesson,balance){
 const fees=familyBillFees(lesson);
 const line=(label,value)=>'<div><dt>'+label+'</dt><dd>'+money(value)+'</dd></div>';
 const split=fees?line("課費",fees.tuition/100)+line("交通費",fees.travel/100):"";
 return '<details class="family-bill-line"><summary class="family-fee-action">查看費用組成</summary>'+
  (fees?"":"<p>費用組成請向老師確認。</p>")+
  '<dl>'+split+line("本堂合計",balance.total)+line("老師已確認收到",balance.confirmed)+
  line("已回報，等老師確認",balance.pending)+line("待付款餘額",balance.available)+'</dl>'+
  (balance.pending>0?"<small>已回報的部分無須再付。</small>":"")+'</details>';
}
function compactStars(value){
 const score=Number(value);
 return value==null||value===""||score<1||score>5?"未評分":
  "★".repeat(score)+"☆".repeat(5-score);
}
function learningPaymentLine(lesson,due=null){
 const balance=lessonBalance(lesson);
 const statement=state.role==="parent"&&due===null;
 const outstanding=due===null?balance.total:due;
 const student=studentFor(lesson)?.name||lesson.student||"學生";
 const teacher=state.role==="parent"?" · "+workspaceTitle(lesson.owner_id):"";
 const description=lesson.lesson_content||"老師尚未填寫本堂上課內容";
 return '<div class="learning-payment-line">'+
  '<div class="learning-payment-date"><strong>'+esc(String(lesson.lesson_date).slice(5).replace("-","/"))+
  '</strong><small>'+esc(String(lesson.hours||0))+' 小時</small></div>'+
  '<div class="learning-payment-detail"><strong>'+esc(student)+' · '+esc(lesson.subject||"課程")+esc(teacher)+'</strong>'+
  (statement?'<small class="family-bill-time">'+esc(timeLabel(lesson.actual_start_time||lesson.start_time))+'–'+
    esc(timeLabel(lesson.actual_end_time||lesson.end_time))+(lesson.time_accuracy==="estimated"?" · 時間為估計":"")+'</small>':visitBreakdown(lesson))+
  '<p class="learning-payment-content">'+esc(description)+'</p>'+
  '<div class="learning-payment-stars"><span>專注 '+esc(compactStars(lesson.focus_rating))+
  '</span><span>心情 '+esc(compactStars(lesson.mood_rating))+'</span></div>'+
  (lesson.lesson_content||lesson.remarks?'<div class="learning-payment-expand"><button type="button" class="learning-payment-toggle" data-learning-payment-toggle aria-expanded="false">查看完整課後紀錄</button>'+
  '<div class="learning-payment-body" hidden>上課內容：'+esc(description)+(lesson.remarks?'\n老師備註：'+esc(lesson.remarks):'')+'</div></div>':'')+
  '</div><div class="learning-payment-total"><strong>'+money(outstanding)+'</strong>'+
  '<small>'+esc(statement&&balance.pending>0?"已回報，待確認":statusLabel(lesson))+'</small></div>'+
  (statement?familyBillLine(lesson,balance):"")+'</div>';
}
function exportSelectedBilling(format){
 if(!["parent","teacher"].includes(state.role))return;
 const start=$("#billing-export-start")?.value||"",end=$("#billing-export-end")?.value||"";
 if(!start||!end||start>end){toast("請確認帳務匯出的開始與結束日期");return}
 const chosen=new Set($$("#payment-batch-history [data-billing-export-id]:checked").map(input=>input.dataset.billingExportId));
 const direction=state.role==="teacher"?"老師收款":"付款";
 const rows=visiblePaymentBatches().filter(batch=>chosen.has(batch.id)&&
  (billingDateInRange(batch.paid_on,start,end)||billingDateInRange(batch.received_on,start,end)))
  .map(batch=>{
   const student=state.students.find(item=>item.id===batch.student_id);
   const corrected=state.paymentCorrections.filter(item=>item.batch_id===batch.id)
    .reduce((sum,item)=>sum+num(item.amount),0);
   return {paymentDate:batch.paid_on||"",receiptDate:batch.received_on||"",period:batch.period_start+" ～ "+batch.period_end,
    student:state.role==="parent"?familyPaymentLabel(student):student?.name||"學生",direction,amount:num(batch.paid_amount),corrected,
    net:num(batch.paid_amount)-corrected,status:isQaBatch(batch)?"QA 測試紀錄":paymentBatchStatus(batch)};
  });
 if(!rows.length){toast("請勾選日期區間內要匯出的付款／收款紀錄");return}
 const title=state.role==="teacher"?"收款明細（老師）":state.role==="parent"?"付款明細（家長）":"付款明細（學生）";
 const headers=["付款日期","老師收款日期","課程期間","學生","款項方向","回報金額","更正金額","淨額","狀態"];
 const values=row=>[row.paymentDate,row.receiptDate,row.period,row.student,row.direction,row.amount,row.corrected,row.net,row.status];
 const escapeXml=value=>String(value??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
 if(format==="excel"){
  const rowXml=[headers,...rows.map(values)].map((cells,index)=>
   '<Row ss:AutoFitHeight="1">'+cells.map((value,col)=>'<Cell ss:StyleID="'+(index===0?"Header":"Body")+'"><Data ss:Type="'+(index>0&&col>=5&&col<=7?"Number":"String")+'">'+escapeXml(value)+'</Data></Cell>').join("")+"</Row>").join("");
  const xml='<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style><Style ss:ID="Body"><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style></Styles><Worksheet ss:Name="'+title+'"><Table>'+rowXml+'</Table></Worksheet></Workbook>';
  const blob=new Blob(["\ufeff",xml],{type:"application/vnd.ms-excel;charset=utf-8"});
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download="好好上課_"+title+"_"+start+"_"+end+".xls";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
 }
 const popup=window.open("","_blank");
 if(!popup){toast("瀏覽器封鎖了匯出視窗，請允許此網站開啟列印視窗");return}
 const body=rows.map(row=>"<tr>"+values(row).map(value=>"<td>"+escapeXml(value)+"</td>").join("")+"</tr>").join("");
 popup.document.write('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>'+escapeXml(title)+'</title><style>body{font:14px -apple-system,BlinkMacSystemFont,sans-serif;padding:24px;color:#24323a}h1{font-size:20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccd5da;padding:8px;text-align:left;line-height:1.6}th{background:#eef3f6}@media print{@page{size:A4 landscape;margin:12mm}button{display:none}body{padding:0}}</style><h1>'+escapeXml(title)+'</h1><p>'+escapeXml(start)+' 至 '+escapeXml(end)+' · '+rows.length+' 筆（付款日期或收款日期符合區間）</p><table><thead><tr>'+headers.map(value=>"<th>"+escapeXml(value)+"</th>").join("")+'</tr></thead><tbody>'+body+'</tbody></table><button onclick="window.print()">列印／儲存 PDF</button></html>');
 popup.document.close();popup.focus();setTimeout(()=>popup.print(),250);
}
function renderBilling(){
 const scope=[state.role,state.parentTeacherFilter,state.childFocus,dateKey(state.month).slice(0,7)].join("|");
 if(state.billingHistoryScope!==scope){
  state.billingHistoryScope=scope;
  $("#billing-export-start").value="";$("#billing-export-end").value="";
  billingExportSelection.clear();
 }
 if($("#period-modal").open&&state.role==="parent"){
  const chosen=$("#period-student").value;
  if(chosen&&!periodStudents().some(s=>s.id===chosen)){
   closeModal("period-modal");
   $("#period-overview").textContent="";$("#period-lesson-list").innerHTML="";
   $("#period-student").innerHTML="";$("#period-paid-amount").value="";
   toast("課程連結已變更，請重新選擇孩子與老師。");
  }
 }
 const completed=monthLessons().filter(l=>l.type==="lesson");
 const monthCompleted=state.role==="parent"?familyBillRows(completed):completed;
 const official=monthCompleted.filter(inOfficialAccounting);
 const ls=(state.role==="teacher"&&state.showQaAccounting?monthCompleted:official)
  .sort((a,b)=>a.lesson_date.localeCompare(b.lesson_date));
 $("#qa-accounting-control").classList.toggle("hidden",state.role!=="teacher"||adminShortcutUser!==activeUser?.id||!adminShortcutEnabled);
 $("#qa-accounting-toggle").checked=state.showQaAccounting;
 // The QA toggle reveals test rows only; it MUST NOT add test money to official totals.
 const billed=official.reduce((sum,l)=>sum+Math.round(lessonBalance(l).total*100),0)/100;
 const confirmed=official.reduce((sum,l)=>sum+Math.round(lessonBalance(l).confirmed*100),0)/100;
 const pending=official.reduce((sum,l)=>sum+Math.round(lessonBalance(l).pending*100),0)/100;
 const available=official.reduce((sum,l)=>sum+Math.round(lessonBalance(l).available*100),0)/100;
 $("#billing-title").textContent=state.role==="teacher"?"收款與對帳":"我的課費";
 $("#billing-month").textContent=state.month.getFullYear()+"年 "+(state.month.getMonth()+1)+"月";
 const billingSummary=[
  ["本月應收","◈",money(billed)],
  ["尚未收款","◷",money(available)],
  ["家長已回報，等我核對","◷",money(pending)],
  ["已確認收到","✓",money(confirmed)]
 ];
 $("#billing-summary").innerHTML=state.role==="parent"?familyBillOverview(official,{billed,confirmed,pending,available}):
  billingSummary.map(([label,icon,value])=>'<div class="metric-card"><span class="metric-label">'+label+'</span><span class="metric-icon">'+icon+'</span><div class="metric-value">'+value+'</div></div>').join("");
 renderStudentBilling(official);
 $("#direct-receipt").hidden=state.role!=="teacher";
 $("#batch-action").classList.toggle("hidden",state.role==="parent"&&!periodStudents().length);
 $("#batch-action").textContent=state.role==="teacher"?"查看指定期間收款":"我已付款，回報給老師";
 $("#billing-list").innerHTML=ls.length?
  (state.role==="parent"?ls.map(l=>learningPaymentLine(l)).join(""):ls.map(l=>rowHTML(l,true)).join("")):
  '<div class="empty">這個月還沒有已完成的課程。排定的未上課時段不會算入費用。</div>';
 renderPaymentHistory();
 const linked=new Map(visibleStudents().map(s=>[s.id,s]));
 const reqs=state.requests.filter(r=>state.role==="teacher"?(state.mode==="demo"||r.teacher_id===activeUser?.id):
  (state.mode==="demo"||r.parent_id===activeUser?.id)&&linked.get(r.student_id)?.teacher_id===r.teacher_id)
  .filter(r=>r.kind!=="payment"||state.role==="teacher"&&state.showQaAccounting||
   (!linked.get(r.student_id)?.is_qa&&!state.qaTags.qaLessonIds.includes(r.lesson_id)))
  .sort((a,b)=>(a.status==="pending"?0:1)-(b.status==="pending"?0:1)||(b.created_at||"").localeCompare(a.created_at||""));
 const requestRow=r=>{const student=state.students.find(s=>s.id===r.student_id),lesson=state.lessons.find(l=>l.id===r.lesson_id),tag=r.status==="pending"?"待確認":r.status==="approved"?"已同意":"未同意";
 return '<div class="request-row"><span class="lesson-color '+(r.status==="approved"?"sage":"")+'"></span><div class="lesson-main"><strong>'+esc(student?.name||"學生")+' · '+(r.kind==="leave"?"請假申請":r.kind==="time_correction"?"實際時間更正申請":"單堂付款回報")+'</strong><small>'+esc(r.effective_date||lesson?.lesson_date||r.scheduled_date||"")+' '+(r.kind==="time_correction"?esc(r.requested_actual_start_time)+"–"+esc(r.requested_actual_end_time)+" · "+esc(r.requested_actual_hours)+" 小時 · ":"")+esc(r.note||"")+'</small></div><span class="pill '+(r.status==="approved"?"paid":r.status==="pending"?"pending":"")+'">'+tag+'</span>'+(state.role==="teacher"&&r.status==="pending"?'<button class="mini-action" data-action="approve-request" data-id="'+esc(r.id)+'">同意</button><button class="mini-action" data-action="decline-request" data-id="'+esc(r.id)+'">不接受</button>':"")+'</div>'};
 const payments=reqs.filter(r=>r.kind==="payment"),changes=reqs.filter(r=>r.kind!=="payment");
 $("#requests-list").innerHTML=payments.map(requestRow).join("")||'<div class="empty">目前沒有單堂付款回報。</div>';
 $("#calendar-requests-list").innerHTML=changes.map(requestRow).join("")||'<div class="empty">目前沒有請假或更正申請。</div>';
}
function learningRating(value){return value==null||value===""?"老師尚未評分":esc(String(value))+"／5"}
function learningMonthBody(done,names,month){
 const rows=done.filter(l=>l.lesson_date.slice(0,7)===month);
 if(!rows.length)return '<p class="section-sub">這個月尚無已完成的個人家教課程。</p>';
 const subjects=new Map();
 for(const l of rows){
  const key=l.subject||"課程";
  subjects.set(key,(subjects.get(key)||0)+1);
 }
 const feedback=rows.filter(l=>l.remarks?.trim()).length;
 return '<p class="report-count">完成 <strong>'+rows.length+'</strong> 堂 · 收到 '+feedback+' 則課後回饋</p>'+
  '<div class="learning-subjects">'+Array.from(subjects,([name,count])=>
   '<span class="learning-subject-chip">'+esc(name)+' · '+count+' 堂</span>').join("")+'</div>'+
  '<details><summary>逐堂查看進度與回饋</summary>'+rows.map(l=>
   '<article><strong>'+esc(l.lesson_date.slice(5))+' · '+esc(names.get(l.student_id))+' · '+esc(l.subject||"課程")+'</strong>'+
   '<p>'+esc(l.lesson_content||"尚未填寫課程內容")+'</p>'+
   (l.remarks?'<p>老師回饋 · '+esc(l.remarks)+'</p>':"")+'</article>').join("")+'</details>';
}
function mountLearningReport(target,students,lessons){
 const names=new Map(students.map(s=>[s.id,s.name||"學生"]));
 const done=lessons.filter(l=>names.has(l.student_id)&&l.type==="lesson"&&/^\d{4}-\d{2}-\d{2}$/.test(l.lesson_date))
  .sort((a,b)=>a.lesson_date.localeCompare(b.lesson_date)||String(a.start_time).localeCompare(String(b.start_time)));
 const current=dateKey(tick()).slice(0,7);
 const months=[...new Set([current,...done.map(l=>l.lesson_date.slice(0,7))])].sort().reverse();
 const selected=done.some(l=>l.lesson_date.startsWith(current))?current:done.at(-1)?.lesson_date.slice(0,7)||current;
 const option=m=>'<option value="'+m+'"'+(m===selected?' selected':'')+'>'+m.replace("-"," 年 ")+' 月</option>';
 const report='<section class="learning-report"><label>個人家教學習月報<select aria-label="學習月報月份">'+months.map(option).join("")+
  '</select></label><div aria-live="polite">'+learningMonthBody(done,names,selected)+'</div></section>';
 if(target.insertAdjacentHTML)target.insertAdjacentHTML("afterbegin",report);
 else target.innerHTML=report+target.innerHTML;
 const select=target.querySelector?.(".learning-report select");
 if(select)select.onchange=()=>{select.parentElement.nextElementSibling.innerHTML=learningMonthBody(done,names,select.value)};
}
function renderParentLearning(){
 const parent=state.role==="parent";
 $("#parent-learning-card").classList.toggle("hidden",!parent);
 // The parent home now has its own next-class/learning/payment overview.
 $("#parent-learning-home").classList.add("hidden");
 if(!parent){$("#parent-learning").innerHTML="";return}
 const ids=new Set(visibleStudents().filter(s=>!state.childFocus||s.id===state.childFocus).map(s=>s.id));
 const lessons=state.lessons.filter(l=>ids.has(l.student_id)&&l.type==="lesson").sort((a,b)=>
  (b.lesson_date+" "+(b.start_time||"")).localeCompare(a.lesson_date+" "+(a.start_time||"")));
 const thisMonth=lessons.filter(l=>sameMonth(l.lesson_date,state.month));
 const grouped=new Map();
 for(const l of thisMonth){const n=l.subject||"課程";grouped.set(n,(grouped.get(n)||0)+1)}
 const summary=[...grouped].map(([k,v])=>'<span class="learning-subject-chip">'+esc(k)+' · '+v+' 堂</span>').join("");
 $("#parent-learning-home").innerHTML='<div class="section-row"><div><h2>孩子的學習近況</h2><p class="section-sub">'+(lessons.length?"最新課後回饋，先看孩子的進步":"尚無已完成課程的老師回饋")+'</p></div><button type="button" class="text-link" data-view="progress">查看學習紀錄 ↗</button></div>'+
 (lessons.length?'<p><strong>'+esc(studentFor(lessons[0])?.name||"學生")+' · '+esc(lessons[0].subject||"課程")+'</strong> · '+esc(lessons[0].lesson_date)+'</p>'+
  '<p class="learning-note">'+esc(lessons[0].lesson_content||lessons[0].remarks||"老師尚未填寫課後回饋")+'</p>':'');
 $("#parent-learning").innerHTML=lessons.length?'<div class="learning-subjects">'+(summary||"本月還沒有已完成的課程")+'</div>'+
 lessons.slice(0,24).map(l=>'<article class="learning-lesson"><div class="learning-lesson-title"><strong>'+
 esc(studentFor(l)?.name||l.student||"學生")+' · '+esc(l.subject||"課程")+'</strong><small>'+esc(l.lesson_date)+' · '+esc(String(l.actual_hours??l.hours??0))+' 小時</small></div>'+
 '<p>'+esc(l.lesson_content||"尚無本堂上課內容")+'</p>'+
 '<div class="learning-ratings"><span>專注度：'+learningRating(l.focus_rating)+'</span><span>學生心情：'+learningRating(l.mood_rating)+'</span></div>'+
 '<p>'+esc(l.remarks||"老師尚未填寫課後回饋")+'</p></article>').join(""):
 '<div class="empty">目前還沒有已完成課程的學習紀錄。老師填寫課後評語後，會在這裡顯示。</div>';
 if(ids.size)mountLearningReport($("#parent-learning"),visibleStudents().filter(s=>ids.has(s.id)),lessons);
}

/* V3.3 shared course planner. Teacher's existing billing and attendance workflows stay unchanged.
 * Non-teachers mutate schedules only via a scoped server-side RPC; no client-provided rate/owner. */
function sharedCourseStudents(){
 return state.role==="student"?(state.mode==="demo"?[]:(state.studentPortal?.students||[])):visibleStudents();
}
function sharedCourseRules(){
 const ids=new Set(sharedCourseStudents().map(s=>s.id));
 return (state.role==="student"?(state.studentPortal?.schedules||[]):state.schedules)
  .filter(r=>ids.has(r.student_id));
}
function sharedCourseLessons(){
 if(state.role!=="student")return visibleLessons();
 const data=state.studentPortal||{};
 const st=sharedCourseStudents(),ids=new Set(st.map(s=>s.id));
 const real=(data.lessons||[]).filter(l=>ids.has(l.student_id));
 const virtual=expandSchedules({
  schedules:sharedCourseRules().map(r=>({...r,hourly_rate:0})),
  lessons:real,exceptions:data.exceptions||[],allowedStudents:[...ids],
  month:state.month,today:dateKey(tick())
 });
 return [...real,...virtual];
}
function renderSharedPlanner(){
 const parent=$("#shared-parent-card"),student=$("#shared-student-card");
 parent.classList.toggle("hidden",state.role!=="parent");
 student.classList.toggle("hidden",state.role!=="student");
 if(state.role==="teacher")return;
 const dest=state.role==="student"?"#shared-student-content":"#shared-parent-content";
 if(state.mode!=="live"||!activeUser){
  $(dest).innerHTML='<p class="helper-note">請先使用 Google 正式登入並接受課程邀請，才可共同管理課表；互動預覽不會寫入正式資料。</p>';
  return;
 }
 const st=sharedCourseStudents();
 if(!st.length){$(dest).innerHTML=typeof asCourse==="function"&&(teamStudy.length||studyLoading||studyError)?"":'<div class="empty">尚未連結個人家教課程。有收到個人家教邀請時，請先接受邀請。</div>';return}
 const students=new Map(st.map(s=>[s.id,s]));
 const rules=sharedCourseRules().filter(r=>!r.cancelled_from||r.cancelled_from>dateKey(tick()))
  .sort((a,b)=>a.starts_on.localeCompare(b.starts_on)).slice(0,18);
 const lessons=sharedCourseLessons().filter(l=>l.type!=="moved"&&l.lesson_date>=dateKey(new Date(state.month.getFullYear(),state.month.getMonth(),1)))
  .sort((a,b)=>(a.lesson_date+" "+a.start_time).localeCompare(b.lesson_date+" "+b.start_time)).slice(0,35);
 const buttons='<div class="shared-course-buttons"><button type="button" class="primary-button" data-action="shared-new-lesson">＋ 新增單堂課</button>'+
 '<button type="button" class="secondary-button" data-action="shared-new-schedule">↻ 新增固定課表</button></div>';
 const ruleRows=rules.map(r=>'<div class="shared-course-line"><div><strong>'+esc(students.get(r.student_id)?.name||"學生")+' · '+esc(r.subject)+'</strong><small>'+
 esc(r.starts_on)+' 起，每'+(Number(r.every_weeks)===2?"兩週":"週")+' '+esc((r.weekdays||[]).map(x=>["","一","二","三","四","五","六","日"][x]).join("、"))+
 ' '+esc(timeLabel(r.start_time))+'–'+esc(timeLabel(r.end_time))+'</small></div><div class="shared-course-actions">'+
 '<button type="button" class="mini-action" data-action="shared-edit-schedule" data-id="'+esc(r.id)+'">修改未來</button>'+
 '<button type="button" class="mini-action" data-action="shared-cancel-future" data-id="'+esc(r.id)+'">取消未來</button>'+
 '<button type="button" class="mini-action" data-action="shared-cancel-all" data-id="'+esc(r.id)+'">停止剩餘課程</button></div></div>').join("");
 const lessonRows=lessons.map(l=>'<div class="shared-course-line"><div><strong>'+esc(students.get(l.student_id)?.name||"學生")+' · '+esc(l.subject||"課程")+'</strong><small>'+
 esc(l.lesson_date)+' '+esc(timeLabel(l.start_time))+'–'+esc(timeLabel(l.end_time))+' · '+(sharedLessonState(l))+'</small></div>'+
 (l.type==="planned"?'<div class="shared-course-actions"><button type="button" class="mini-action" data-action="shared-edit-lesson" data-id="'+esc(l.id)+'">改期／修改</button>'+
 '<button type="button" class="mini-action" data-action="shared-cancel-lesson" data-id="'+esc(l.id)+'">取消這堂</button></div>':"")+'</div>').join("");
 const courseNotice=state.role==="student"?
  "這份課表與老師及家長同步。改課預設需由老師確認。老師若開放直接編輯，儲存後會立即同步。":
  "三方操作的是同一份課表，修改後直接生效。已完成與已付款課程受保護；鐘點費與收款仍由老師管理。";
 $(dest).innerHTML=buttons+'<p class="helper-note">'+courseNotice+'</p>'+
 '<h3 class="shared-course-heading">固定課表</h3>'+(ruleRows||'<p class="muted-small">目前沒有進行中的固定課表。</p>')+
 '<h3 class="shared-course-heading">本月及後續課程</h3>'+(lessonRows||'<p class="muted-small">目前沒有課程安排。</p>')+
 '';
}
let historyRequestVersion=0;
async function loadSharedCourseHistory(){
 const request=++historyRequestVersion;
 state.sharedCourseHistory={};
 state.historyReadFailed=false;
 if(state.mode!=="live"||!client||!activeUser)return;
 const userId=activeUser.id,generation=authDataGeneration,role=state.role;
 const linked=role==="student"?(state.studentPortal?.students||[]):visibleStudents(true);
 const lists=await Promise.all(linked.slice(0,20).map(async st=>{
  try{
   const {data,error}=await client.rpc("shared_course_history",{p_student_id:st.id});
   if(error)throw error;
   return {id:st.id,rows:Array.isArray(data)?data:[],failed:false};
  }catch(err){
   console.warn("近期課程變更讀取失敗",err);
   return {id:st.id,rows:[],failed:true};
  }
 }));
 if(activeUser?.id!==userId||generation!==authDataGeneration||
    state.role!==role||request!==historyRequestVersion)return;
 state.historyReadFailed=lists.some(result=>result.failed);
 for(const item of lists)state.sharedCourseHistory[item.id]=item.rows;
}
/* A date change selects its new weekday only for a single-day recurring rule.
 * Multi-day rules (e.g. Mon/Wed/Fri) keep all manually selected weekdays. */
function weekdayForDate(value){
 const date=String(value||"");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const parsed=parseDate(date);
 return Number.isFinite(parsed.getTime())&&dateKey(parsed)===date?((parsed.getDay()+6)%7)+1:null;
}
function syncRecurringWeekdays(dateId,groupId,hintId,dateChanged=false){
 const day=weekdayForDate($("#"+dateId)?.value);
 const items=Array.from(document.querySelectorAll("#"+groupId+" input[type=checkbox]"));
 const before=items.filter(item=>item.checked);
 if(dateChanged&&day&&before.length<=1){
  items.forEach(item=>{item.checked=Number(item.value)===day});
 }
 const selected=items.filter(item=>item.checked).map(item=>Number(item.value)).sort((a,b)=>a-b);
 const hint=$("#"+hintId);
 if(hint){
  const names=["","一","二","三","四","五","六","日"];
  hint.textContent=!selected.length?"請至少選擇一個上課星期。":
   selected.length===1?"固定每週"+names[selected[0]]+"上課；修改日期時，單一星期會跟著更新，仍可手動調整。":
   "已選擇週"+selected.map(n=>names[n]).join("、")+"；多個上課星期不會因修改開始日期而被覆蓋。";
 }
 return selected;
}

function openSharedCourseForm(action,id=null){
 if(!["parent","student"].includes(state.role)||state.mode!=="live"){toast("請先以受邀信箱登入");return}
 const st=sharedCourseStudents();
 if(!st.length){toast("尚未連結任何學生課程");return}
 const rule=action==="edit-schedule"?sharedCourseRules().find(r=>r.id===id):null;
 const lesson=action==="edit-lesson"?sharedCourseLessons().find(l=>l.id===id):null;
 if((action==="edit-schedule"&&!rule)||(action==="edit-lesson"&&!lesson)){toast("找不到課程，請重新整理");return}
 const virtual=!!lesson?.virtual_occurrence;
 const isSchedule=action==="new-schedule"||action==="edit-schedule";
 const sel=rule?.student_id||lesson?.student_id||st[0].id;
 const linked=st.find(x=>x.id===sel);
 state.sharedCourseDraft={
  action:isSchedule?(rule?"update_schedule":"create_schedule"):(lesson?(virtual?"change_occurrence":"update_lesson"):"create_lesson"),
  targetId:virtual?lesson.schedule_id:(rule?.id||lesson?.id||null),
  studentId:sel,originalDate:virtual?originalOccurrenceDate(lesson):null,
  expectedUpdatedAt:rule?.updated_at||(virtual
    ? sharedCourseRules().find(r=>r.id===lesson?.schedule_id)?.updated_at
    : lesson?.updated_at) || null
 };
 $("#shared-course-heading").textContent=rule?"修改未來固定課表":virtual?"單堂補課／改期":lesson?"修改這堂課":isSchedule?"新增固定課表":"新增單堂課";
 sharedCourseError();
 $("#shared-course-student").innerHTML=st.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join("");
 $("#shared-course-student").value=sel;$("#shared-course-student").disabled=!!(rule||lesson);
 $("#shared-course-subject").value=rule?.subject||lesson?.subject||linked?.subject||"";
 $("#shared-course-subject").readOnly=virtual;
 $("#shared-course-date-label-text").textContent=isSchedule?"修改從這一天起生效":virtual?"補課日期（可選非原定上課週）":"上課日期";
 $("#shared-course-date").value=rule?(rule.starts_on>dateKey(tick())?rule.starts_on:dateKey(tick())):(lesson?.lesson_date||state.selected||dateKey(tick()));
 $("#shared-course-start").value=timeLabel(rule?.start_time||lesson?.start_time||"19:00");
 $("#shared-course-end").value=timeLabel(rule?.end_time||lesson?.end_time||"20:30");
 $("#shared-course-start").readOnly=virtual;
 $("#shared-course-end").readOnly=virtual;
 $("#shared-course-repeat").classList.toggle("hidden",!isSchedule);
 $("#shared-course-end-label").classList.toggle("hidden",!isSchedule);
 $("#shared-course-end-date").value=rule?.ends_on||"";
 $("#shared-course-frequency").value=String(rule?.every_weeks||1);
 const days=rule?.weekdays||[((parseDate($("#shared-course-date").value).getDay()+6)%7)+1];
 Array.from(document.querySelectorAll("#shared-course-weekdays input")).forEach(x=>{x.checked=days.includes(Number(x.value))});
 if(isSchedule)syncRecurringWeekdays("shared-course-date","shared-course-weekdays","shared-weekday-hint");
 $("#shared-course-note").textContent=virtual?
  "這是單堂補課：可以改到其他星期或雙週的非上課週，但新日期不可撞期；原固定課表及其他課程不會跟著更改。若要改整組規則，請回固定課表操作。":
  state.role==="student"?
  "如需更動科目，請先與老師確認。送出後可在首頁查看改課申請。老師若開放直接編輯，儲存後會立即同步。":
  "三方共用同一份課表，系統會阻止撞期及過期修改。科目更動不會自動換算鐘點費：計費仍按老師既有學生預設費率或原課程費率，特殊科目請老師確認。";
 showModal("shared-course-modal");
}
async function submitSharedCourse(event){
 event.preventDefault();
 const d=state.sharedCourseDraft;if(!d||state.mode!=="live")return;
 sharedCourseError();
 if(d.targetId&&!d.expectedUpdatedAt){toast("這堂課缺少最新版本資訊，請重新整理後再修改");return}
 const studentId=$("#shared-course-student").value;
 if(!sharedCourseStudents().some(s=>s.id===studentId)){toast("沒有這位學生的權限");return}
 const date=$("#shared-course-date").value,subject=$("#shared-course-subject").value.trim();
 const start_time=$("#shared-course-start").value,end_time=$("#shared-course-end").value;
 const payload={subject,start_time,end_time};
 if(!subject||!start_time||!end_time||end_time<=start_time||!date){toast("請填寫正確的日期、科目與時間");return}
 if(d.action==="change_occurrence"){
  if(date===d.originalDate){toast("請選擇與原定日期不同的一天");return}
  Object.assign(payload,{original_date:d.originalDate,moved_to:date});
 }else if(d.action==="create_schedule"||d.action==="update_schedule"){
  const weekdays=Array.from(document.querySelectorAll("#shared-course-weekdays input:checked")).map(x=>Number(x.value));
  if(!weekdays.length){toast("固定課表至少選一天");return}
  Object.assign(payload,{weekdays,every_weeks:Number($("#shared-course-frequency").value),
   starts_on:date,ends_on:$("#shared-course-end-date").value||null});
  if(d.action==="update_schedule")payload.effective_on=date;
 }else payload.lesson_date=date;
 if(d.targetId)payload.expected_updated_at=d.expectedUpdatedAt;
 let result;
 const ok=await persist(async()=>result=assertResult(await client.rpc("shared_course_action",{
  p_action:d.action,p_student_id:studentId,p_target_id:d.targetId,p_payload:payload
 })),{onError:sharedCourseError});
 if(ok){closeModal("shared-course-modal");state.sharedCourseDraft=null;toast(result?.pending?"已送出，等待老師確認。原課表暫時不變。":"共同課表已更新，老師、家長與學生可查看最新安排")}
}
async function cancelSharedCourse(kind,id){
 if(state.mode!=="live"||!["parent","student"].includes(state.role))return;
 const lesson=kind==="lesson"?sharedCourseLessons().find(l=>l.id===id):null;
 const rule=kind!=="lesson"?sharedCourseRules().find(r=>r.id===id):null;
 if((kind==="lesson"&&!lesson)||(kind!=="lesson"&&!rule)){toast("找不到課程");return}
 if(lesson&&lesson.type!=="planned"){toast("已完成或已取消的課程不能直接取消");return}
 const today=dateKey(tick());
 const from=rule? (today>rule.starts_on?today:rule.starts_on):null;
 const version=lesson? (lesson.virtual_occurrence
   ? sharedCourseRules().find(r=>r.id===lesson.schedule_id)?.updated_at
   : lesson.updated_at):rule?.updated_at;
 if(!version){toast("課程版本資訊未更新，請重新整理後再操作");return}
 if(!confirm(lesson?(state.role==="student"?
   "確定取消這一堂課？不會影響其他星期，原有課程紀錄會保留。":
   "確定取消這一堂課？不會影響其他星期，帳務歷史保留。"):
   "確定停止此固定課表從 "+from+" 起的剩餘課程？過去及已完成課程不會受到影響。"))return;
 const payload=lesson?(lesson.virtual_occurrence
    ? {original_date:originalOccurrenceDate(lesson),expected_updated_at:version}
    : {expected_updated_at:version}):
   {from_date:from,expected_updated_at:version};
 const action=lesson?(lesson.virtual_occurrence?"cancel_occurrence":"cancel_lesson"):"cancel_schedule";
 const target=lesson?(lesson.virtual_occurrence?lesson.schedule_id:lesson.id):rule.id;
 const studentId=lesson?.student_id||rule?.student_id;
 let result;
 const ok=await persist(async()=>result=assertResult(await client.rpc("shared_course_action",{
  p_action:action,p_student_id:studentId,p_target_id:target,p_payload:payload
 })));
 if(ok)toast(result?.pending?"已提出取消申請，等待老師確認。":"課程已取消，相關歷史紀錄仍會保留");
}

/* Student home is deliberately read-only and never renders rates, invoices or
   teacher-only fields. Linked student_portal_data is the only data source. */
/* V3.5.8 student calendar uses the authorized student portal (not teacher
 * lesson tables). This renderer intentionally never displays payment fields. */
function sharedLessonState(l){
 if(l.type==="lesson")return "已完成";
 if(l.type!=="leave")return "已安排";
 return l.leave_source==="student"?"學生請假":l.leave_source==="teacher"?"老師停課":"已取消";
}
function studentCalendarLessons(){
 return sharedCourseLessons().concat(typeof asCourse==="function"?teamStudy:[])
  .filter(l=>l.type!=="moved"&&/^\d{4}-\d{2}-\d{2}$/.test(String(l.lesson_date||"")))
  .sort((a,b)=>(String(a.lesson_date)+" "+timeLabel(a.start_time))
   .localeCompare(String(b.lesson_date)+" "+timeLabel(b.start_time)));
}
function studentLessonSummary(l){
 return esc(l.subject||"課程")+" · "+esc(timeLabel(l.start_time))+"–"+
  esc(timeLabel(l.end_time))+" · "+esc(sharedLessonState(l));
}
function renderStudentCalendar(){
 if(state.role!=="student")return;
 const month=state.month;
 const dual=typeof asCourse==="function"&&enabledRoles().includes("teacher");
 const lessons=dual?calendarLessons("all").filter(l=>l.type!=="moved"&&l.calendarRoles.some(r=>["teacher","student"].includes(r))&&(!["teacher","student"].includes(state.calendarRoleFilter)||l.calendarRoles.includes(state.calendarRoleFilter))).map(l=>{
  const learning=l.calendarRoles.includes("student");
  return {...l,subject:(learning?"上課 · ":"教課 · ")+(l.subject||"課程"),teachingOnly:!learning};
 }).sort((a,b)=>(a.lesson_date+a.start_time).localeCompare(b.lesson_date+b.start_time)):studentCalendarLessons();
 const monthItems=lessons.filter(l=>sameMonth(l.lesson_date,month));
 const selectedDay=String(state.selected||"");
 $("#student-calendar-month").textContent=month.getFullYear()+" 年 "+(month.getMonth()+1)+" 月";
 $("#student-calendar-overview").textContent=studyLoading?"正在同步課程…":studyError?"團隊課程暫時無法讀取":"本月 "+monthItems.length+" 堂課 · 點日期查看詳細安排";
 if(studyLoading&&!lessons.length){
  for(const id of ["student-calendar-grid","student-calendar-list-view","student-day-lessons","student-selected-date-title"])$("#"+id).innerHTML="";
  return;
 }
 const counts=new Map();
 for(const l of lessons)counts.set(l.lesson_date,(counts.get(l.lesson_date)||0)+1);
 $("#student-calendar-grid").innerHTML=daysForMonth(month).map(d=>{
  const day=dateKey(d),count=counts.get(day)||0;
  const items=lessons.filter(l=>l.lesson_date===day);
  return '<div class="calendar-cell student-calendar-cell '+(d.getMonth()!==month.getMonth()?"outside ":"")+
   (day===selectedDay?"selected ":"")+(count?"has-events":"")+
   '" data-student-day="'+day+'" role="button" tabindex="0" aria-label="'+esc(prettyDate(day))+
   '，'+count+' 堂課"><div class="day-number '+(day===dateKey(tick())?"today":"")+'">'+
   d.getDate()+'</div>'+
   items.slice(0,2).map(l=>'<span class="student-calendar-event">'+esc(l.subject||"課程")+
     ' '+esc(timeLabel(l.start_time))+'</span>').join("")+
   (count?'<span class="student-calendar-count" aria-hidden="true">'+count+' 堂</span>':"")+
   '</div>';
 }).join("");
 const listed=state.studentCalendarMode==="list";
 $("#student-calendar-month-view").classList.toggle("hidden",listed);
 $("#student-calendar-list-view").classList.toggle("hidden",!listed);
 $$("[data-student-calendar-mode]").forEach(btn=>{
  const yes=btn.dataset.studentCalendarMode===state.studentCalendarMode;
  btn.classList.toggle("active",yes);btn.setAttribute("aria-pressed",String(yes));
 });
 $("#student-calendar-list-view").innerHTML=monthItems.length?monthItems.map(l=>
  '<button type="button" class="student-month-list-row" data-student-day="'+esc(l.lesson_date)+'">'+
  '<strong>'+esc(l.lesson_date)+'</strong><span>'+studentLessonSummary(l)+'</span></button>').join(""):
  '<p class="empty">本月沒有已安排或已記錄的課程。</p>';
 $("#student-selected-date-title").textContent=prettyDate(selectedDay)+" 的課程";
 const dayItems=lessons.filter(l=>l.lesson_date===selectedDay);
 $("#student-day-lessons").innerHTML=dayItems.length?dayItems.map(l=>
  '<details class="student-day-lesson"><summary><span><strong>'+esc(l.subject||"課程")+
  '</strong><small>'+esc(timeLabel(l.start_time))+'–'+esc(timeLabel(l.end_time))+
  ' · '+esc(sharedLessonState(l))+
  '</small></span><span aria-hidden="true">⌄</span></summary><div class="student-day-detail">'+
  '<p>'+esc(l.teachingOnly?"請切到老師模式管理這堂課":l.type==="lesson"?(l.lesson_content||l.remarks||"已完成課程"):l.type==="leave"?sharedLessonState(l):"課程已安排")+'</p>'+
  (l.type==="planned"&&!l.teachingOnly&&l.source!=="team"?'<p class="muted-small">如需改期或取消，請使用下方的課程管理。</p>':"")+
  '</div></details>').join(""):'<p class="empty">這一天沒有課程。</p>';
}
function moveStudentMonth(direction){
 const date=direction==="today"?new Date():new Date(state.month.getFullYear(),state.month.getMonth()+Number(direction),1);
 if(!Number.isFinite(date.getTime()))return;
 state.month=new Date(date.getFullYear(),date.getMonth(),1);
 state.selected=direction==="today"?dateKey(date):dateKey(state.month);
 renderStudentCalendar();
 if(typeof beginJourney==="function")courseStrip();

 renderSharedPlanner();
}
function selectStudentDay(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
 const d=parseDate(date);
 if(!Number.isFinite(d.getTime())||dateKey(d)!==date)return;
 state.selected=date;
 if(!sameMonth(date,state.month))
  state.month=new Date(d.getFullYear(),d.getMonth(),1);
 renderStudentCalendar();
 if(typeof beginJourney==="function")courseStrip();

 renderSharedPlanner();
}
/* Latest authorized changes remain independent of the month being browsed. */
function renderRecentChanges(){
 const student=state.role==="student",id=student?"student-recent-changes":"calendar-recent-changes";
 for(const rootId of ["student-recent-changes","calendar-recent-changes"]){
  if(rootId!==id)$("#"+rootId).innerHTML="";
 }
 const root=$("#"+id),visible=student?sharedCourseStudents():visibleStudents();
 const history=visible.flatMap(st=>(state.sharedCourseHistory[st.id]||[]).map(item=>({
  ...item,studentName:st.name
 }))).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||""))).slice(0,8);
 const label="recent-changes-body-"+(student?"student":"standard");
 const opened=state.recentChangesOpen;
 const rows=history.length?history.map(h=>
  '<div class="recent-change-row"><strong>'+esc(h.studentName||"學生")+' · '+esc(h.summary||"課程異動")+
  (h.cancellation_reason?'（'+esc(h.cancellation_reason)+'）':"")+
  '</strong><small>'+(h.actor_role?esc(({teacher:"老師",guardian:"家長",student:"學生"})[h.actor_role]||"共同管理")+" · ":"")+
  esc(String(h.created_at||"").slice(0,16).replace("T"," "))+'</small></div>').join(""):
  '<p class="empty">目前沒有最近變更。</p>';
 root.innerHTML='<button type="button" class="recent-changes-toggle" data-recent-changes-toggle aria-expanded="'+
  String(opened)+'" aria-controls="'+label+'"><span>◷ 最近變更 <small>'+
  history.length+' 筆</small></span><span class="recent-changes-hint">'+
  (opened?"收合 ↑":"展開 ↓")+'</span></button><div id="'+label+'" class="recent-changes-content"'+
  (opened?"":" hidden")+'>'+rows+
  (state.historyReadFailed?'<p class="muted-small">部分紀錄暫時無法讀取，請稍後重試。</p>':"")+'</div>';
}

function renderStudentToday(){
 const root=$("#student-today-content");
 if(state.role!=="student"||state.mode!=="live"||!activeUser){root.innerHTML="";return}
 const data=state.studentPortal||{};
 const people=Array.isArray(data.students)?data.students:[];
 const ids=new Set(people.map(s=>s.id));
 const lessons=typeof asCourse==="function"?studentCalendarLessons():(Array.isArray(data.lessons)?data.lessons:[]).filter(l=>ids.has(l.student_id));
 const today=dateKey(tick());
 const upcoming=lessons.filter(l=>l.type==="planned"&&dailyUpcoming(l,today))
  .sort((a,b)=>(String(a.lesson_date)+" "+asText(a.start_time)).localeCompare(
    String(b.lesson_date)+" "+asText(b.start_time)))[0];
 const finished=lessons.filter(l=>l.type==="lesson").sort((a,b)=>
  (String(b.lesson_date)+" "+asText(b.start_time)).localeCompare(
   String(a.lesson_date)+" "+asText(a.start_time)))[0];
 if(typeof showPath==="function"&&state.view==="student-learning"){
  const selected=currentCourse();
  if(selected)showPath("study",lessons.filter(l=>l.source!=="team"&&l.student_id===selected.id),[selected]);
  else showPath("study",lessons,people);
 }
 const personFor=l=>people.find(s=>s.id===l.student_id);
 const upcomingTitle=upcoming?esc((personFor(upcoming)?.name||"我")+" · "+(upcoming.subject||"課程")):
  "到課表看看下一堂課";
 const upcomingDetail=upcoming?
  esc(prettyDate(upcoming.lesson_date)+" · "+timeLabel(upcoming.start_time)+"–"+timeLabel(upcoming.end_time)):
  "老師安排的固定課程與後續時段都整理在課表裡。";
 const lessonTitle=finished?esc((personFor(finished)?.name||"我")+" · "+(finished.subject||"課程")):
  "尚無已完成的個人家教課程";
 const lessonDetail=finished?esc(finished.lesson_content||"老師尚未填寫這堂課的學習內容。"):
  "上完課後，老師的學習重點與回饋就會出現在這裡。";
 const latestRating=finished&&finished.source!=="team"?
  '<p class="student-today-rating">專注度：'+learningRating(finished.focus_rating)+
  '　學生心情：'+learningRating(finished.mood_rating)+'</p>':"";
 const welcome=lessons.some(l=>l.source==="team")?"個人與團隊課程已依時間整理。":people.length?esc(people.map(s=>s.name).join("、"))+"，來看看接下來的安排。":
  "接受個人家教邀請後，這裡會顯示個人家教課程。";
 root.innerHTML='<article class="card student-today-card student-today-welcome">'+
  '<span class="mini-label">我的學習空間</span><h3>今天好好上課</h3><p>'+welcome+'</p></article>'+
  '<article class="card student-today-card"><span class="mini-label">下一堂課</span>'+
  '<h3>'+upcomingTitle+'</h3><p>'+upcomingDetail+'</p>'+
  '<button type="button" class="text-link" data-view="student-calendar">查看我的課表 ↗</button></article>'+
  '<article class="card student-today-card"><span class="mini-label">最近一次學習</span>'+
  '<h3>'+lessonTitle+'</h3><p>'+lessonDetail+'</p>'+latestRating+
  '<button type="button" class="text-link" data-view="student-learning">查看學習紀錄 ↗</button></article>';
}
function currentCourse(){
 return state.studentPortal?.students?.find(s=>s.id===state.courseFocus);
}
function renderStudentPortal(){
 if(state.mode==="live"&&!activeUser){
  $("#student-invites").innerHTML="";
  $("#student-portal-content").innerHTML="";
  return;
 }
 const demo=state.mode==="demo";
 const invitations=demo?[]:unlinkedInvites().filter(i=>i.role==="student");
 $("#student-invites").innerHTML=demo?'<div class="helper-note">目前是預覽模式。正式登入 Google 後，才可接受老師發出的個人邀請。</div>':
 invitations.length?invitations.map((i,index)=>'<div class="student-portal-line"><span>老師邀請你加入課程'+(invitations.length>1?' '+(index+1):'')+'</span>'+
 '<button type="button" class="secondary-button" data-action="accept-student-invite" data-id="'+esc(i.id)+'">查看邀請</button></div>').join(""):
 '<div class="empty">目前沒有待確認的邀請。</div>';
 const data=demo?{students:state.students.slice(0,1).map(({id,name,subject})=>({id,name,subject})),
  lessons:state.lessons.filter(l=>l.student_id===state.students[0]?.id).map(({id,student_id,lesson_date,subject,start_time,end_time,type,remarks,focus_rating,attitude_rating})=>({id,student_id,lesson_date,subject,start_time,end_time,type,remarks,focus_rating,attitude_rating})),schedules:[]}:
 state.studentPortal||{students:[],lessons:[],schedules:[]};
 const courses=data.students||[],lessons=data.lessons||[],schedules=data.schedules||[];
 const selected=state.view==="student-learning"&&currentCourse();
 if(!selected)state.courseFocus="";
 const students=selected?[selected]:courses;
 $("#student-learning-panel").classList.toggle("one-personal-course",!!selected);
 if(typeof courseChoices==="function"&&state.view==="student-learning"){
  courseChoices(courses,selected?.id,id=>{
   state.courseFocus=id;
   renderStudentPortal();
   renderStudentToday();
  },!!teamStudy.length);
 }
 const studentsById=new Map(students.map(x=>[x.id,x]));
 const entries=lessons.filter(l=>studentsById.has(l.student_id)).sort((a,b)=>String(b.lesson_date).localeCompare(String(a.lesson_date)));
 const recurring=schedules.filter(r=>studentsById.has(r.student_id));
 $("#student-portal-content").innerHTML=students.length?
 '<div class="student-portal-summary">'+students.map(st=>'<strong>'+esc(st.name)+' 同學 · '+esc(st.subject||"課程")+'</strong>').join("")+'</div>'+
 (recurring.length?'<h3>固定課程安排</h3>'+recurring.map(r=>'<div class="student-portal-line"><span>'+esc(studentsById.get(r.student_id)?.name||"學生")+' · '+esc(r.subject)+
 ' · 每'+(Number(r.every_weeks)===2?"兩週":"週")+' '+esc((r.weekdays||[]).map(d=>["","一","二","三","四","五","六","日"][d]).join("、"))+
 ' · '+esc(String(r.start_time).slice(0,5))+'–'+esc(String(r.end_time).slice(0,5))+(r.cancelled_from?' · '+esc(r.cancelled_from)+' 起停止':'')+'</span></div>').join(""):'')+
 '<h3>上課與課後回饋</h3>'+(entries.length?entries.slice(0,120).map(l=>'<div class="student-portal-lesson"><strong>'+esc(studentsById.get(l.student_id)?.name||"學生")+' · '+esc(l.subject||"課程")+'</strong><small>'+
 esc(l.lesson_date)+' · '+esc(String(l.start_time||"").slice(0,5))+'–'+esc(String(l.end_time||"").slice(0,5))+' · '+(sharedLessonState(l))+'</small>'+
 (l.type==="lesson"?'<p>'+esc(l.lesson_content||"尚未填寫上課內容")+'</p>'+
  '<div class="student-portal-ratings">專注度：'+learningRating(l.focus_rating)+' · 學生心情：'+learningRating(l.mood_rating)+'</div>'+
  '<p>'+esc(l.remarks||"老師尚未填寫課後回饋")+'</p>':"")+
 '</div>').join(""):'<div class="empty">老師尚未新增課堂紀錄。</div>'):
 '<div class="empty">尚未連結個人家教資料。接受個人家教邀請後，這裡會顯示學習回饋。</div>';
 if(students.length)mountLearningReport($("#student-portal-content"),students,entries);
}
function renderStudentInvitesForTeacher(){
 const card=$("#student-invite-teacher-card");
 const teacher=state.role==="teacher";
 card.classList.toggle("hidden",!teacher);
 if(!teacher)return;
 const st=visibleStudents();
 const inv=state.studentInvites.filter(i=>state.mode==="demo"||i.teacher_id===activeUser?.id);
 const links=state.studentLinks.filter(l=>state.mode==="demo"||l.teacher_id===activeUser?.id);
 $("#student-invite-teacher-content").innerHTML=st.length?
 '<form id="student-invite-form" class="invite-form"><label>學生<select id="student-invite-student">'+st.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("")+'</select></label>'+
 '<label>學生自己的登入信箱<input type="email" id="student-invite-email" required maxlength="254" placeholder="student@gmail.com"></label><button type="submit" class="primary-button">邀請學生</button></form>'+
 (inv.length?'<div class="guardian-management-list">'+inv.map(i=>{
 const name=st.find(x=>x.id===i.student_id)?.name||"學生",linked=links.some(l=>l.student_id===i.student_id&&l.teacher_id===i.teacher_id);
 return '<div class="guardian-management-row"><div class="guardian-management-info"><strong>'+esc(name)+'</strong><small>'+esc(i.email)+'</small><span class="pill '+(linked?"paid":"pending")+'">'+(linked?"已連結":"等待接受")+'</span></div>'+
 '<button type="button" class="secondary-button" data-action="remove-student-invite" data-id="'+esc(i.id)+'">'+(linked?"解除學生連結":"撤銷邀請")+'</button></div>';
 }).join("")+'</div>':'<div class="empty">尚未邀請學生。</div>'):
 '<div class="empty">請先新增學生，才能邀請學生登入。</div>';
}
async function saveStudentInvite(ev){
 ev.preventDefault();
 if(state.role!=="teacher"||!requireTeacherWorkspace())return;
 const student_id=$("#student-invite-student").value,email=$("#student-invite-email").value.trim().toLowerCase();
 if(!visibleStudents().some(s=>s.id===student_id))return;
 const teacher_id=activeUser?.id||"demo-teacher";
 const ok=await persist(async()=>{
  if(state.mode==="demo"){
   if(state.studentInvites.some(x=>x.student_id===student_id&&x.email===email))throw Error("已經邀請這位學生");
   state.studentInvites.push({id:uid(),teacher_id,student_id,email});
  }else assertResult(await client.from("student_invites").insert({teacher_id,student_id,email}));
 });
 if(ok){$("#student-invite-email").value="";toast("已邀請學生，請對方用受邀信箱登入")}
}
async function acceptStudentInvite(id){
 const inv=state.studentInvites.find(x=>x.id===id);
 if(!inv||state.role!=="student"||state.mode!=="live"||!activeUser)return;
 const ok=await persist(async()=>{
  const {error}=await client.rpc("claim_student_invite",{p_invite_id:id});
  if(error)throw error;
 });
 if(ok)toast("學生身分已成功連結，現在可以查看自己的課程");
}
async function removeStudentInvite(id){
 const inv=state.studentInvites.find(x=>x.id===id&&(state.mode==="demo"||x.teacher_id===activeUser?.id));
 if(!inv||state.role!=="teacher")return;
 // Deleting only student_invites cannot revoke a claimed student_links row.
 await revokeManagedStudentAccount(inv.student_id,inv.email);
}

/* V3.5.4: one student is the organizing unit, not three separate invitation lists.
   A student's accepted login lives in student_links and references legacy
   student_invitations, NOT the newer student_invites table. */
function teacherStudentAccountRows(studentId){
 const teacherId=activeUser?.id;
 const isMine=record=>record.student_id===studentId&&record.teacher_id===teacherId;
 const current=state.studentInvites.filter(isMine);
 const legacy=state.studentLegacyInvites.filter(isMine);
 const byEmail=new Map();
 const emailKey=value=>asText(value).trim().toLowerCase();
 for(const inv of legacy){
  const key=emailKey(inv.email);
  byEmail.set(key,{email:inv.email,legacyId:inv.id,currentId:null});
 }
 for(const inv of current){
  const key=emailKey(inv.email);
  const previous=byEmail.get(key)||{email:inv.email,legacyId:null,currentId:null};
  previous.currentId=inv.id;
  byEmail.set(key,previous);
 }
 const rows=[...byEmail.values()].map(item=>{
  const connected=Boolean(item.legacyId&&state.studentLinks.some(l=>
   l.student_id===studentId&&l.teacher_id===teacherId&&l.invitation_id===item.legacyId));
  return {...item,connected};
 });
 const known=new Set(legacy.map(inv=>inv.id));
 const unknown=state.studentLinks.some(l=>l.student_id===studentId&&l.teacher_id===teacherId&&!known.has(l.invitation_id));
 if(unknown)rows.push({email:"無法對應的已連結帳號",connected:true,unresolved:true,currentId:null,legacyId:null});
 return rows.sort((a,b)=>Number(b.connected)-Number(a.connected)||a.email.localeCompare(b.email,"zh-TW"));
}
function teacherGuardianAccountRows(studentId){
 const teacherId=activeUser?.id;
 const invitations=state.invites.filter(i=>i.teacher_id===teacherId&&i.student_id===studentId);
 return invitations.map(i=>({...i,connected:state.guardians.some(g=>
  g.invite_id===i.id&&g.student_id===studentId&&g.teacher_id===teacherId)}))
  .sort((a,b)=>Number(b.connected)-Number(a.connected)||asText(a.email).localeCompare(asText(b.email),"zh-TW"));
}
function accountStatusMarkup(label,connected){
 return '<span class="pill '+(connected?"paid":"pending")+'">'+esc(label)+'</span>';
}
function renderTeacherStudentList(){
 const root=$("#teacher-student-list");
 if(state.role!=="teacher"||!activeUser){root.innerHTML="";$("#teacher-student-summary").innerHTML="";return}
 const students=visibleStudents();
 const statuses=students.map(s=>{
  const studentAccounts=teacherStudentAccountRows(s.id),guardianAccounts=teacherGuardianAccountRows(s.id);
  const studentLinked=studentAccounts.some(a=>a.connected),guardianLinked=guardianAccounts.some(a=>a.connected);
  const pending=[...studentAccounts,...guardianAccounts].some(a=>!a.connected);
  return {student:s,studentAccounts,guardianAccounts,studentLinked,guardianLinked,pending,
   invited:studentAccounts.length>0||guardianAccounts.length>0};
 });
 const linkedParents=statuses.filter(s=>s.guardianLinked).length;
 const pendingInvites=statuses.filter(s=>s.pending).length;
 const activeCount=students.filter(s=>!s.is_archived).length;
 const archivedCount=students.length-activeCount;
 $("#teacher-student-summary").innerHTML=
  '<div class="student-manager-stat"><strong>'+activeCount+'</strong><span>使用中學生</span></div>'+
  '<div class="student-manager-stat"><strong>'+linkedParents+'</strong><span>已有家長連結</span></div>'+
  '<div class="student-manager-stat"><strong>'+pendingInvites+'</strong><span>仍有待接受邀請</span></div>';
 const q=asText(state.studentSearch).trim().toLowerCase();
 const filter=state.studentAccountFilter;
 const archiveToggle=$("#student-archive-toggle");
 if(archiveToggle)archiveToggle.textContent=(state.showArchivedStudents?"查看使用中的學生":"查看已封存學生")+" · "+(state.showArchivedStudents?activeCount:archivedCount);
 const results=statuses.filter(x=>Boolean(x.student.is_archived)===state.showArchivedStudents&&(!q||(x.student.name+" "+x.student.subject).toLowerCase().includes(q))&&
  (filter==="all"||(filter==="linked"&&(x.studentLinked||x.guardianLinked))||
   (filter==="pending"&&x.pending)||(filter==="uninvited"&&!x.invited)));
 root.innerHTML=results.length?results.map(x=>{
  const s=x.student;
  const studentStatus=x.studentLinked?"學生已連結":x.studentAccounts.length?"等待學生接受":"尚未邀請";
  const guardianStatus=x.guardianLinked?"家長已連結":x.guardianAccounts.length?"等待家長接受":"尚未邀請";
  const courseSummary=studentCourseSummary(s.id);
  return '<article class="student-manager-row"><div class="student-manager-primary"><div class="student-manager-avatar" aria-hidden="true">✿</div>'+
   '<div><strong>'+esc(s.name)+(s.is_qa?' · QA 測試資料':'')+'</strong><span>'+esc(s.subject||"未設定科目")+' · '+esc(courseSummary)+'</span></div></div>'+
   '<div class="student-manager-rate"><small>未來課程預設時薪</small><strong>'+money(s.hourly_rate)+'/小時</strong></div>'+
   '<div class="student-manager-links"><div><span>學生帳號</span>'+accountStatusMarkup(studentStatus,x.studentLinked)+'</div>'+
    '<div><span>家長帳號</span>'+accountStatusMarkup(guardianStatus,x.guardianLinked)+'</div></div>'+
   '<button type="button" class="secondary-button student-manager-open" data-action="manage-student" data-id="'+esc(s.id)+
   '" aria-label="管理 '+esc(s.name)+' 的資料與連結">管理 ›</button></article>';
 }).join(""):'<div class="card empty">'+(students.length?"沒有符合搜尋或篩選條件的學生。":"還沒有學生。點右上方「新增學生」就能開始。")+'</div>';
}
function managedAccountList(studentId){
 const rows=teacherStudentAccountRows(studentId);
 return rows.length?'<div class="student-account-rows">'+rows.map(item=>{
  const stateLabel=item.unresolved?"連結待確認":item.connected?"已連結":"等待接受";
  const info=item.connected?"這個帳號目前可以查看課程。":"對方尚未接受邀請。";
  const button=item.unresolved?"":'<button type="button" class="secondary-button" data-action="revoke-managed-student" '+
   'data-id="'+esc(item.currentId||item.legacyId)+'" data-email="'+esc(item.email)+'" data-student="'+esc(studentId)+'">'+
   (item.connected?"解除連結":"撤銷邀請")+'</button>';
  return '<div class="student-account-row"><div><strong>'+esc(item.email)+'</strong>'+
   accountStatusMarkup(stateLabel,item.connected)+'<small>'+esc(item.unresolved?"請確認登入帳號與原邀請紀錄。":info)+'</small></div>'+
   (!item.connected&&item.currentId?'<button class="secondary-button" type="button" data-resend="student" data-invitation="'+esc(item.currentId)+'">分享邀請</button>':'')+button+'</div>';
 }).join("")+'</div>':'<div class="student-account-empty">尚未邀請學生登入。請輸入學生自己的登入信箱。</div>';
}
function managedGuardianList(studentId){
 const rows=teacherGuardianAccountRows(studentId);
 return rows.length?'<div class="student-account-rows">'+rows.map(item=>{
  const buttons=item.connected?
   '<button type="button" class="secondary-button" data-action="revoke-invite" data-id="'+esc(item.id)+'">解除連結</button>':
   '<button type="button" class="secondary-button" data-action="edit-invite" data-id="'+esc(item.id)+'">修改 Email</button>'+
   '<button type="button" class="secondary-button" data-action="revoke-invite" data-id="'+esc(item.id)+'">撤銷邀請</button>';
  return '<div class="student-account-row"><div><strong>'+esc(item.email)+'</strong>'+
   accountStatusMarkup(item.connected?"已連結":"等待接受",item.connected)+
   '<small>'+(item.connected?"這位家長目前可以查看孩子的課程與付款。":"對方還沒接受這封邀請。")+'</small></div>'+
   '<div class="student-account-actions">'+(!item.connected?'<button class="secondary-button" type="button" data-resend="parent" data-invitation="'+esc(item.id)+'">分享邀請</button>':'')+buttons+'</div></div>';
 }).join("")+'</div>':'<div class="student-account-empty">還沒有家長帳號。可以邀請一位或多位家長。</div>';
}
function studentLedger(s){
 const hub=$("#student-ledger");if(!hub?.replaceChildren)return;hub.replaceChildren();
 if(s.is_archived)return;
 const el=(tag,text,parent=hub)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n};
 const action=(label,fn,parent=hub)=>{const b=el("button",label,parent);b.type="button";b.className="mini-action";b.onclick=fn};
 const all=visibleLessons().filter(l=>l.student_id===s.id).sort((a,b)=>a.lesson_date.localeCompare(b.lesson_date));
 const next=all.find(l=>l.type==="planned"&&!isPast(l.lesson_date));
 el("strong",next?"下堂課　"+next.lesson_date+" "+next.start_time+"　"+next.subject:"尚未安排下一堂課");
 const close=()=>closeModal("student-management-modal");
 action("排課",()=>{close();openRecord(null,s.id)});
 action("登記收款",()=>{close();openPeriodModal(s.id,null,null,true)});
 const details=el("details","");el("summary","每月對帳與上課紀錄",details);
 const label=el("label","結算日起算（每月 1–28 日）",details);
 const cycle=el("input","",label);cycle.type="number";cycle.min=1;cycle.max=28;
 const key="billing-day:"+activeUser.id+":"+s.id;
 cycle.value="1";try{cycle.value=localStorage.getItem(key)||"1"}catch{}
 const preview=el("pre","",details);
 function refresh(){
  const day=Number(cycle.value);
  if(!Number.isInteger(day)||day<1||day>28){preview.textContent="請輸入 1 至 28";return}
  try{localStorage.setItem(key,String(day))}catch{}
  const offset=m=>dateKey(new Date(state.month.getFullYear(),state.month.getMonth()+m,day-(m?1:0)));
  const start=offset(0),end=offset(1);
  const rows=all.filter(l=>l.type==="lesson"&&l.lesson_date>=start&&l.lesson_date<=end);
  const sum=k=>money(rows.reduce((n,l)=>n+Math.round(lessonBalance(l)[k]*100),0)/100);
  preview.textContent=[s.name+" ｜ 課程對帳單",start+" 至 "+end,...rows.map(l=>l.lesson_date+" "+l.subject+" "+l.hours+" 小時 "+money(l.total_amount)+(l.visit_fee?"（含交通費 "+money(l.visit_fee)+"）":"")),
    "共 "+rows.length+" 堂　應收 "+sum("total"),"已收 "+sum("confirmed")+"　待確認 "+sum("pending"),"未回報 "+sum("available")].join("\n");
 }
 cycle.oninput=refresh;refresh();
 const copy=async text=>{try{await navigator.clipboard.writeText(text);toast("已複製")}catch{const area=el("textarea","",details);area.value=text;area.select();toast("請手動複製")}};
 action("複製對帳單",()=>{if(cycle.value&&cycle.checkValidity())void copy(preview.textContent)},details);
 action("列印對帳單",()=>{
  if(!cycle.value||!cycle.checkValidity())return;
  const w=window.open("","_blank");if(!w){toast("請允許開啟列印視窗");return}
  w.opener=null;const sheet=w.document.createElement("pre");sheet.style.whiteSpace="pre-wrap";sheet.textContent=preview.textContent;
  w.document.body.append(sheet);w.print();
 },details);
 const events=all.filter(l=>l.type==="lesson"||l.type==="leave").map(l=>({date:l.lesson_date,text:l.subject+" · "+(l.type==="leave"?"停課或請假":l.hours+" 小時"),feedback:l.lesson_content}));
 for(const b of visiblePaymentBatches().filter(b=>b.student_id===s.id))events.push({date:b.received_on||b.paid_on,text:(b.status==="confirmed"?"已收款":b.status==="pending"?"待確認":"未入帳")+" "+money(b.paid_amount)});
 for(const e of events.sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20)){
  const line=el("p",e.date+"　"+e.text,details);
  if(e.feedback)action("複製課程內容",()=>copy(e.date+" "+e.text+"\n"+e.feedback),line);
 }
}
function renderStudentManagerDetail(){
 if(state.role!=="teacher"||!activeUser)return;
 const s=visibleStudents().find(x=>x.id===state.managedStudentId);
 if(!s){closeModal("student-management-modal");state.managedStudentId=null;return}
 studentLedger(s);
 $("#student-management-heading").textContent=s.name+" · 學生資料";
 for(const [id,value] of [["managed-student-name",s.name],["managed-student-subject",s.subject],
  ["managed-student-rate",s.hourly_rate]]){
  const element=$("#"+id);
  if(document.activeElement!==element)element.value=String(value??"");
 }
 const qaControl=$("#managed-student-qa").closest?.("label");
 if(qaControl)qaControl.hidden=adminShortcutUser!==activeUser.id||!adminShortcutEnabled;
 if(document.activeElement!==$("#managed-student-qa"))$("#managed-student-qa").checked=Boolean(s.is_qa);
 $("#managed-student-accounts").innerHTML=managedAccountList(s.id);
 $("#managed-guardian-accounts").innerHTML=managedGuardianList(s.id);
 const archived=Boolean(s.is_archived);
 $("#managed-student-lifecycle-note").textContent=archived?
  "這位學生目前已封存，不計入同時使用中的學生名額。既有課程、付款與家長連結仍保留。":
  "封存會保留學生、課程、付款和帳號連結，並釋出一個使用中的學生名額。永久刪除會刪除這位學生的課程與付款紀錄，無法復原。";
 $("#managed-student-archive").textContent=archived?"恢復使用":"封存學生";
 for(const id of ["managed-student-disclosure","managed-guardian-disclosure"]){
  const details=$("#"+id);if(details)details.classList.toggle("student-archived-disabled",archived);
 }
 document.querySelectorAll("#managed-student-disclosure .student-management-invite-form input, #managed-student-disclosure .student-management-invite-form button, #managed-guardian-disclosure .student-management-invite-form input, #managed-guardian-disclosure .student-management-invite-form button").forEach(control=>control.disabled=archived);
}
async function setManagedStudentArchived(studentId,archived){
 if(state.role!=="teacher"||!activeUser)return;
 const student=visibleStudents().find(x=>x.id===studentId);
 if(!student)return;
 const action=archived?"封存":"恢復使用";
 const done=await confirmSiteAction({
  title:archived?"確認封存學生":"確認恢復學生",
  description:archived?"封存後，這位學生不再計入同時使用中的學生名額。":"恢復後，這位學生會重新計入目前方案的學生名額。",
  details:archived?["學生："+student.name,"課程、付款、學生與家長帳號連結都會保留。","固定課表會自今天起停止；恢復學生不會自動重新啟用固定課表。"]:["學生："+student.name,"若名額已滿，恢復會被系統拒絕；資料不會因此刪除。"],
  confirmLabel:"確認"+action,cancelLabel:"返回",busyLabel:"正在處理…",
  action:async()=>{
   if(state.mode==="demo")student.is_archived=archived;
   else {const {error}=await client.rpc("v4_set_student_archived",{p_student_id:studentId,p_archived:archived});if(error)throw Error(/名額上限/.test(error.message||"")?"目前名額已滿，請先封存其他學生或升級方案，再恢復這位學生。":"目前無法更新學生狀態，原有資料都保留。請稍後再試。");}
   try{if(state.mode==="live")await refreshLive({withHistory:false});}
   catch(err){student.is_archived=archived;console.warn("學生狀態已更新，但重新讀取畫面失敗",err);}
   render();
  }
 });
 if(done)toast(archived?"學生已封存；所有課程和帳務都保留。":"學生已恢復使用。請留意恢復後會計入學生名額。");
}
function forgetStudentLocally(studentId){
 const lessonIds=new Set(state.lessons.filter(x=>x.student_id===studentId).map(x=>x.id));
 const batchIds=new Set(state.paymentBatches.filter(x=>x.student_id===studentId).map(x=>x.id));
 state.students=state.students.filter(x=>x.id!==studentId);
 state.lessons=state.lessons.filter(x=>x.student_id!==studentId);
 state.schedules=state.schedules.filter(x=>x.student_id!==studentId);
 state.requests=state.requests.filter(x=>x.student_id!==studentId);
 state.paymentBatches=state.paymentBatches.filter(x=>x.student_id!==studentId);
 state.paymentBatchItems=state.paymentBatchItems.filter(x=>!batchIds.has(x.batch_id)&&!lessonIds.has(x.lesson_id));
 state.paymentCorrections=state.paymentCorrections.filter(x=>!batchIds.has(x.batch_id));
 state.paymentCorrectionItems=state.paymentCorrectionItems.filter(x=>!lessonIds.has(x.lesson_id));
 state.invites=state.invites.filter(x=>x.student_id!==studentId);
 state.guardians=state.guardians.filter(x=>x.student_id!==studentId);
 state.studentInvites=state.studentInvites.filter(x=>x.student_id!==studentId);
 state.studentLegacyInvites=state.studentLegacyInvites.filter(x=>x.student_id!==studentId);
 state.studentLinks=state.studentLinks.filter(x=>x.student_id!==studentId);
}
async function permanentlyDeleteManagedStudent(studentId){
 if(state.role!=="teacher"||!activeUser)return;
 const student=visibleStudents().find(x=>x.id===studentId);
 if(!student)return;
 const done=await confirmSiteAction({
  title:"永久刪除學生紀錄？",
  description:"此操作無法復原。確認後，這位學生及屬於這位學生的資料都會永久刪除。",
  details:["學生："+student.name,"一併刪除：所有課程、付款紀錄、付款更正紀錄、固定課表、邀請與帳號連結。","其他學生的資料不會受到影響。","若這位學生仍連結團隊共同資料，系統會先停止操作並提示處理方式。"],
  confirmationPhrase:student.name,confirmationLabel:"再次輸入學生姓名："+student.name,
  confirmLabel:"永久刪除",cancelLabel:"保留學生資料",busyLabel:"正在刪除…",
  action:async()=>{
   if(state.mode==="demo")forgetStudentLocally(studentId);
   else {const {error}=await client.rpc("v4_delete_student_permanently",{p_student_id:studentId});if(error)throw Error(/團隊共同資料|團隊共同課程|團隊共同帳務/.test(error.message||"")?"這位學生仍連結團隊共同資料，請先在團隊資料中解除連結，再永久刪除。":"目前無法永久刪除學生資料，原有資料都保留。請稍後再試。");forgetStudentLocally(studentId);}
   state.managedStudentId=null;closeModal("student-management-modal");render();
   if(state.mode==="live")try{await refreshLive({withHistory:false});render();}
    catch(err){console.warn("刪除已完成，畫面重新讀取失敗",err);}
  }
 });
 if(done)toast("已永久刪除學生與相關課程、付款紀錄。",5000);
}
function openStudentManager(studentId){
 if(state.role!=="teacher"||!activeUser||!visibleStudents().some(s=>s.id===studentId))return;
 state.managedStudentId=studentId;
 for(const id of ["managed-student-disclosure","managed-guardian-disclosure"]){
  const detail=$("#"+id);if(detail)detail.open=false;
 }
 $("#managed-student-email").value="";
 $("#managed-guardian-email").value="";
 renderStudentManagerDetail();
 showModal("student-management-modal");
}
async function saveManagedStudent(ev){
 ev.preventDefault();
 if(state.role!=="teacher"||!activeUser)return;
 const original=visibleStudents().find(s=>s.id===state.managedStudentId);
 if(!original)return;
 const name=$("#managed-student-name").value.trim();
 const subject=$("#managed-student-subject").value.trim();
 const rate=Number($("#managed-student-rate").value);
 if(!name||name.length>80||!subject||subject.length>80||!Number.isFinite(rate)||rate<0||rate>999999){
  toast("請確認姓名、科目和時薪都填寫正確。");return;
 }
 const patch={name,subject,hourly_rate:rate,is_qa:$("#managed-student-qa").checked};
 const ok=await persist(async()=>{
  if(state.mode==="demo")Object.assign(original,patch);
  else assertResult(await client.from("students").update(patch)
   .eq("id",original.id).eq("teacher_id",activeUser.id).select("id").single());
 });
 if(ok)toast("學生資料已更新；先前課程的時數與金額不會變更。");
}
async function submitManagedStudentInvite(ev){
 ev.preventDefault();
 if(state.role!=="teacher"||!activeUser||!requireTeacherWorkspace())return;
 const studentId=state.managedStudentId,email=$("#managed-student-email").value.trim().toLowerCase();
 if(!visibleStudents().some(s=>s.id===studentId)||!email)return;
 const duplicated=teacherStudentAccountRows(studentId).some(x=>x.email.toLowerCase()===email);
 if(duplicated){toast("這位學生已經有這個帳號的邀請或連結。");return}
 const teacherId=activeUser.id;
 const ok=await persist(async()=>{
  if(state.mode==="demo")state.studentInvites.push({id:uid(),teacher_id:teacherId,student_id:studentId,email});
  else assertResult(await client.from("student_invites").insert({teacher_id:teacherId,student_id:studentId,email}));
 });
 if(ok){if(typeof deliverInvite==="function")deliverInvite("student",state.studentInvites.find(i=>i.student_id===studentId&&i.email===email));$("#managed-student-email").value="";toast("已建立學生邀請，請對方以受邀信箱登入並接受。")}
}
async function submitManagedGuardianInvite(ev){
 ev.preventDefault();
 if(state.role!=="teacher"||!activeUser||!requireTeacherWorkspace())return;
 const studentId=state.managedStudentId,email=$("#managed-guardian-email").value.trim().toLowerCase();
 if(!visibleStudents().some(s=>s.id===studentId)||!email)return;
 if(teacherGuardianAccountRows(studentId).some(x=>x.email.toLowerCase()===email)){
  toast("這位家長已經在此學生的邀請或連結清單中。");return}
 const ok=await persist(async()=>{
  if(state.mode==="demo")state.invites.push({id:uid(),student_id:studentId,teacher_id:activeUser.id,email});
  else assertResult(await client.from("guardian_invites").insert({student_id:studentId,teacher_id:activeUser.id,email}));
 });
 if(ok){if(typeof deliverInvite==="function")deliverInvite("parent",state.invites.find(i=>i.student_id===studentId&&i.email===email));$("#managed-guardian-email").value="";toast("已建立家長邀請，請家長以受邀信箱登入並接受。")}
}
async function revokeManagedStudentAccount(studentId,email){
 if(state.role!=="teacher"||!activeUser)return;
 const s=visibleStudents().find(x=>x.id===studentId);
 if(!s)return;
 const account=teacherStudentAccountRows(studentId).find(x=>x.email.toLowerCase()===email.toLowerCase()&&!x.unresolved);
 if(!account)return;
 const action=account.connected?"解除連結":"撤銷邀請";
 // This RPC removes both invitation versions atomically; the FK cascade
 // revokes the real student_links row rather than merely hiding the email.
 const done=await confirmSiteAction({
  title:account.connected?"確認解除學生帳號連結":"確認撤銷學生邀請",
  description:account.connected?"解除後，對方將無法再查看這位學生的課程與學習紀錄。":"撤銷後，對方將無法再接受這封邀請。",
  details:["學生："+s.name,"帳號："+account.email,"學生、課程、付款與課後紀錄都會保留，不會被刪除。"],
  confirmLabel:action==="解除連結"?"確認解除":"確認撤銷",
  cancelLabel:"保留不變",
  busyLabel:"正在處理…",
  action:async()=>{
   const ok=await persist(async()=>{
    if(state.mode==="demo"){
     state.studentInvites=state.studentInvites.filter(i=>!(i.student_id===studentId&&i.email.toLowerCase()===email.toLowerCase()));
     const legacy=state.studentLegacyInvites.filter(i=>i.student_id===studentId&&i.email.toLowerCase()===email.toLowerCase());
     state.studentLegacyInvites=state.studentLegacyInvites.filter(i=>!(i.student_id===studentId&&i.email.toLowerCase()===email.toLowerCase()));
     state.studentLinks=state.studentLinks.filter(l=>!legacy.some(i=>i.id===l.invitation_id));
    }else{
     const {error}=await client.rpc("revoke_student_account_connection",{
      p_student_id:studentId,p_email:email});
     if(error)throw error;
    }
   });
   if(!ok)throw Error("操作未完成，原有帳號連結仍保留。");
  }
 });
 if(done)toast(account.connected?"學生帳號已解除，舊課程與學習紀錄都保留。":"學生邀請已撤銷。");
}
function renderTeacherStudentManagement(){
 const teacher=state.role==="teacher";
 $("#teacher-student-manager").classList.toggle("hidden",!teacher);
 $("#student-grid").classList.toggle("hidden",teacher);
 $("#guardian-invite-card").classList.toggle("hidden",teacher);
 $("#student-invite-teacher-card").classList.add("hidden");
 $("#students-page-title").textContent=teacher?"學生管理":"我的孩子";
 $("#students-page-subtitle").textContent=teacher?
  "一眼看見學生、預設時薪，以及學生和家長的帳號連結。":
  "查看學習進度、任課老師與課程邀請。";
 if(!teacher){
  $("#teacher-student-list").innerHTML="";
  if($("#student-management-modal").open)closeModal("student-management-modal");
  state.managedStudentId=null;
  return;
 }
 renderTeacherStudentList();
 if($("#student-management-modal").open)renderStudentManagerDetail();
}

function renderStudents(){
 v4ConnectionUI.render();
 v4ContactsUI.render();
 const st=visibleStudents();
 renderParentLearning();
 renderStudentInvitesForTeacher();
 renderTeacherStudentManagement();
 $("#add-student").style.display=state.role==="teacher"?"":"none";
 $("#student-grid").innerHTML=st.length?st.map(s=>'<article class="student-card"><div class="student-icon">✿</div><h3>'+esc(s.name)+(s.is_qa?' · QA 測試資料':'')+'</h3><p>'+esc(s.subject||"課程")+' · '+money(s.hourly_rate)+'／小時</p><div class="tag-line">'+esc(studentCourseSummary(s.id))+'</div></article>').join(""):'<div class="card empty">目前沒有學生資料。'+(state.role==="parent"?"請先接受老師的邀請。":"先新增一位學生吧。")+'</div>';
 const parent=state.role==="parent";
 $("#invite-title").textContent=parent?"課程邀請與連結":"家長邀請與權限管理";
 $("#invite-description").textContent=parent?"老師邀請你後，可以在這裡確認連結。":"新增邀請、修改待接受 Email、撤銷邀請或解除已加入的家長。";
 if(parent){
  const connected=new Set(state.guardians.filter(g=>state.mode==="demo"||g.guardian_id===activeUser?.id).map(g=>g.invite_id));
  const invites=state.invites.filter(i=>(state.mode==="demo"||i.email===activeUser?.email?.toLowerCase())&&
   (!connected.has(i.id)||st.some(s=>s.id===i.student_id&&s.teacher_id===i.teacher_id)));
  $("#invite-content").innerHTML=invites.length?invites.map(i=>'<div class="request-row"><div class="lesson-main"><strong>'+esc(state.students.find(s=>s.id===i.student_id)?.name||"學生邀請")+'</strong><small>'+esc(workspaceTitle(i.teacher_id))+'</small></div>'+(connected.has(i.id)?'<span class="pill paid">已連結</span>':'<button class="secondary-button" data-action="accept-invite" data-id="'+esc(i.id)+'">查看邀請</button>')+'</div>').join(""):'<div class="empty">尚未收到邀請。請老師使用你的登入信箱發送邀請。</div>';
  return;
 }
 const invites=state.invites.filter(i=>state.mode==="demo"||i.teacher_id===activeUser?.id);
 const myLinks=state.guardians.filter(g=>state.mode==="demo"||g.teacher_id===activeUser?.id);
 const items=invites.map(i=>{
  const accepted=myLinks.filter(g=>g.invite_id===i.id);
  const connected=accepted.length>0;
  const student=st.find(s=>s.id===i.student_id);
  return '<div class="guardian-management-row"><div class="guardian-management-info"><strong>'+esc(student?.name||"學生")+'</strong><small>'+esc(i.email)+'</small><span class="pill '+(connected?"paid":"pending")+'">'+(connected?"已連結":"等待接受")+'</span></div><div class="guardian-management-actions">'+
   (connected?'<button type="button" class="secondary-button" data-action="revoke-invite" data-id="'+esc(i.id)+'">解除連結</button>':
   '<button type="button" class="secondary-button" data-action="edit-invite" data-id="'+esc(i.id)+'">修改 Email</button><button type="button" class="secondary-button" data-action="revoke-invite" data-id="'+esc(i.id)+'">撤銷邀請</button>')+'</div></div>';
 }).join("");
 $("#invite-content").innerHTML=st.length?'<form class="invite-form" id="invite-form"><label>選擇學生<select id="invite-student">'+st.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join("")+'</select></label><label>家長的登入信箱<input id="invite-email" type="email" required maxlength="254" placeholder="parent@gmail.com" autocomplete="email"></label><button type="submit" class="primary-button">建立邀請</button></form><div class="guardian-management-list">'+(items||'<div class="empty">尚未建立邀請。</div>')+'</div>':'<div class="empty">新增學生後，就可以邀請家長共同查看課程。</div>';
}
function acceptedInvite(inviteId){
 return state.guardians.some(g=>g.invite_id===inviteId&&(state.mode==="demo"||g.teacher_id===activeUser?.id));
}
function editInvite(id){
 const i=state.invites.find(x=>x.id===id&&(state.mode==="demo"||x.teacher_id===activeUser?.id));
 if(!i||state.role!=="teacher")return;
 if(acceptedInvite(id)){toast("家長已接受邀請。請先解除連結，再重新邀請正確 Email");return}
 state.editingInvite=id;
 $("#invite-edit-student").textContent=(state.students.find(s=>s.id===i.student_id)?.name||"學生")+" · 尚未接受的邀請";
 $("#invite-edit-email").value=i.email;
 showModal("invite-edit-modal");
}
async function submitInviteEdit(ev){
 ev.preventDefault();
 const i=state.invites.find(x=>x.id===state.editingInvite);
 const email=$("#invite-edit-email").value.trim().toLowerCase();
 if(!i||state.role!=="teacher"||!i.id||!email)return;
 if(acceptedInvite(i.id)){toast("家長已加入，不能直接改變已接受邀請的 Email");return}
 if(state.invites.some(x=>x.id!==i.id&&x.student_id===i.student_id&&x.email===email)){toast("這位家長已經在此學生的邀請清單中");return}
 const ok=await persist(async()=>{
  if(state.mode==="demo")i.email=email;
  else assertResult(await client.from("guardian_invites").update({email}).eq("id",i.id).eq("teacher_id",activeUser.id).select("id").single());
 });
 if(ok){closeModal("invite-edit-modal");state.editingInvite=null;toast("已更新家長 Email，舊帳號無法再接受此邀請")}
}
async function revokeInvite(id){
 const i=state.invites.find(x=>x.id===id&&(state.mode==="demo"||x.teacher_id===activeUser?.id));
 if(!i||state.role!=="teacher")return;
 const linked=acceptedInvite(id);
 const who=state.students.find(s=>s.id===i.student_id)?.name||"學生";
 const done=await confirmSiteAction({
  title:linked?"確認解除家長連結":"確認撤銷家長邀請",
  description:linked?"解除後，這位家長將立即停止查看指定學生的課程與付款資料。":"撤銷後，原邀請將不能再接受。",
  details:["學生："+who,"家長帳號："+i.email,linked?"學生、已完成課程、付款與回饋歷史都會保留，不會被刪除。":"此操作不會刪除學生或歷史課程資料。"],
  confirmLabel:linked?"確認解除":"確認撤銷",
  cancelLabel:"保留不變",
  busyLabel:"正在處理…",
  action:async()=>{
   const ok=await persist(async()=>{
    // student_guardians.invite_id has an ON DELETE CASCADE FK: deleting the invite atomically revokes accepted access.
    if(state.mode==="demo"){
     state.invites=state.invites.filter(x=>x.id!==id);
     state.guardians=state.guardians.filter(g=>g.invite_id!==id);
    }else assertResult(await client.from("guardian_invites").delete().eq("id",id).eq("teacher_id",activeUser.id).select("id").single());
   });
   if(!ok)throw Error("操作未完成，原有家長關係仍保留。");
  }
 });
 if(done)toast(linked?"已解除家長連結，查看權限立即停止":"已撤銷邀請，原 Email 不再有加入權限");
}
// V3: Only teacher-owned, non-sensitive form defaults are synchronized across devices.
function recentCourseForStudent(studentId){
 return state.lessons.filter(l=>l.student_id===studentId&&l.type!=="leave"&&l.type!=="moved"
   &&(state.mode==="demo"||l.owner_id===activeUser?.id))
  .sort((a,b)=>String(b.updated_at||b.created_at||b.lesson_date||"").localeCompare(String(a.updated_at||a.created_at||a.lesson_date||"")))[0]||null;
}
function teacherStudentDefaults(studentId){
 const student=visibleStudents().find(s=>s.id===studentId);
 const prev=teacherPreferences.byStudent?.[studentId]||{};
 const course=recentCourseForStudent(studentId);
 return {
  subject:prev.subject||course?.subject||student?.subject||teacherPreferences.lastSubject||"數學",
  rate:prev.rate??course?.hourly_rate??student?.hourly_rate??teacherPreferences.lastRate??500,
  start:prev.start||course?.start_time||teacherPreferences.lastStart||"19:00",
  end:prev.end||course?.end_time||teacherPreferences.lastEnd||"20:30"
 };
}
function optionValues(studentId){
 const student=visibleStudents().find(s=>s.id===studentId),prev=teacherPreferences.byStudent?.[studentId];
 const lessons=state.lessons.filter(l=>state.mode==="demo"||l.owner_id===activeUser?.id);
 const rates=[prev?.rate,student?.hourly_rate,teacherPreferences.lastRate,...(teacherPreferences.recentRates||[]),...lessons.map(l=>l.hourly_rate)]
  .map(Number).filter(n=>Number.isFinite(n)&&n>=0);
 const subjects=[prev?.subject,student?.subject,teacherPreferences.lastSubject,...(teacherPreferences.recentSubjects||[]),...lessons.map(l=>l.subject)]
  .filter(x=>typeof x==="string"&&x.trim());
 return {rates:[...new Set(rates)].slice(0,15),subjects:[...new Set(subjects)].slice(0,15)};
}
function setDatalist(id,values){
 const el=$("#"+id);if(el)el.innerHTML=values.map(v=>'<option value="'+esc(v)+'"></option>').join("");
}
function refreshFormOptions(studentId){
 const options=optionValues(studentId);
 ["record-rate-options","schedule-rate-options","student-rate-options"].forEach(id=>setDatalist(id,options.rates));
 ["record-subject-options","schedule-subject-options","student-subject-options"].forEach(id=>setDatalist(id,options.subjects));
}
function selectStudentDefaults(prefix,studentId){
 const d=teacherStudentDefaults(studentId);
 const fields=prefix==="record"?
  {subject:"record-subject",rate:"record-rate",start:"record-start",end:"record-end"}:
  {subject:"schedule-subject",rate:"schedule-rate",start:"schedule-time-start",end:"schedule-time-end"};
 $("#"+fields.subject).value=d.subject;$("#"+fields.rate).value=d.rate;
 $("#"+fields.start).value=timeLabel(d.start);$("#"+fields.end).value=timeLabel(d.end);
 refreshFormOptions(studentId);
}
async function loadTeacherPreferences(){
 teacherPreferences={};
 if(state.mode==="demo"){
  try{teacherPreferences=JSON.parse(localStorage.getItem("tutor_v3_demo_form_preferences")||"{}")||{}}catch{}
  return;
 }
 if(!client||!activeUser||!myWorkspace())return;
 const owner=activeUser.id,generation=authDataGeneration;
 const {data,error}=await client.from("teacher_preferences").select("settings").eq("owner_id",activeUser.id).maybeSingle();
 if(activeUser?.id!==owner||generation!==authDataGeneration)return;
 if(error)throw error;
 teacherPreferences=data?.settings&&typeof data.settings==="object"?data.settings:{};
}
async function rememberTeacherForm(values){
 if(state.role!=="teacher")return;
 const prefs={...teacherPreferences,byStudent:{...(teacherPreferences.byStudent||{})}};
 if(values.studentId){
  prefs.lastStudentId=values.studentId;
  const old=prefs.byStudent[values.studentId]||{};
  prefs.byStudent[values.studentId]={...old,
   ...(values.subject?{subject:values.subject}:{}),
   ...(values.rate!==undefined?{rate:values.rate}:{}),
   ...(values.start?{start:values.start}:{}),
   ...(values.end?{end:values.end}:{})
  };
  // Keep the preference payload bounded, never accumulate all student records.
  const ids=[values.studentId,...Object.keys(prefs.byStudent).filter(id=>id!==values.studentId)].slice(0,16);
  prefs.byStudent=Object.fromEntries(ids.map(id=>[id,prefs.byStudent[id]]));
 }
 if(values.subject){prefs.lastSubject=values.subject;prefs.recentSubjects=[...new Set([values.subject,...(prefs.recentSubjects||[])])].slice(0,10)}
 if(values.rate!==undefined&&Number.isFinite(Number(values.rate))){
  prefs.lastRate=Number(values.rate);
  prefs.recentRates=[...new Set([Number(values.rate),...(prefs.recentRates||[])])].slice(0,10);
 }
 if(values.start)prefs.lastStart=values.start;
 if(values.end)prefs.lastEnd=values.end;
 if(values.repeat)prefs.lastRepeat=values.repeat;
 if(values.weekdays?.length)prefs.lastWeekdays=values.weekdays;
 teacherPreferences=prefs;
 try{
  if(state.mode==="demo")localStorage.setItem("tutor_v3_demo_form_preferences",JSON.stringify(prefs));
  else if(client&&activeUser&&myWorkspace()){
   const {error}=await client.from("teacher_preferences").upsert({owner_id:activeUser.id,settings:prefs,updated_at:new Date().toISOString()},{onConflict:"owner_id"});
   if(error)throw error;
  }
 }catch(err){console.warn("已儲存課程，但常用選項未能同步",err);toast("課程已儲存；常用選項同步未完成")}
}
function updateRecordRepeatUI(){
 const repeat=$("#record-repeat").value,editing=Boolean(state.editing);
 $("#repeat-label").classList.toggle("hidden",editing);
 $("#record-weekdays-wrap").classList.toggle("hidden",editing||!["weekly","biweekly"].includes(repeat));
 $("#until-label").classList.toggle("hidden",editing||repeat==="none");
 $("#repeat-until-caption").textContent=repeat==="monthly"?"每月重複到（空白預設下個月，最多 52 堂）":"重複到日期（可留空，空白代表長期）";
}

function openRecord(lesson=null,studentId=null){
 if(state.role!=="teacher"){toast("只有老師能安排課程");return}
 if(!requireTeacherWorkspace())return;
 const st=visibleStudents().filter(s=>!s.is_archived||lesson?.student_id===s.id);
 if(!st.length){resumeSchedule=true;toast("先建立第一位學生，儲存後會接著排課");showModal("student-modal");return}
 state.editing=lesson?.id||null;
 $("#record-modal-title").textContent=lesson?"編輯課程":"新增一堂課";
 $("#record-student").innerHTML=st.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join("");
 $("#record-student").value=lesson?.student_id||(st.some(s=>s.id===studentId)?studentId:null)||
  (st.some(s=>s.id===teacherPreferences.lastStudentId)?teacherPreferences.lastStudentId:st[0].id);
 const d=teacherStudentDefaults($("#record-student").value);
 $("#record-subject").value=lesson?.subject||d.subject;
 $("#record-rate").value=lesson?.hourly_rate??d.rate;
 refreshFormOptions($("#record-student").value);
 $("#record-date").value=lesson?.lesson_date||state.selected;
 $("#record-start").value=timeLabel(lesson?.start_time||d.start);
 $("#record-end").value=timeLabel(lesson?.end_time||d.end);
 $("#record-remarks").value=lesson?.remarks||"";
 $("#record-estimated").checked=lesson?.time_accuracy==="estimated";
 $("#record-focus").value=lesson?.focus_rating??"";
 $("#record-attitude").value=lesson?.attitude_rating??"";
 $("#record-repeat").value="none"; // Explicit opt-in avoids accidental bulk scheduling.
 $("#record-until").value="";
 const weekday=((parseDate($("#record-date").value).getDay()+6)%7)+1;
 const saved=teacherPreferences.lastWeekdays?.length>1?teacherPreferences.lastWeekdays:[weekday];
 Array.from(document.querySelectorAll("#record-weekdays input")).forEach(el=>el.checked=saved.includes(Number(el.value)));
 syncRecurringWeekdays("record-date","record-weekdays","record-weekday-hint");
 updateRecordRepeatUI();
 previewRecord();
 showModal("record-modal");
}
function previewRecord(){
 const out=$("#record-preview"),details=$("#record-dates"),day=$("#record-date").value;
 const repeat=state.editing?"none":$("#record-repeat").value;
 const until=repeat==="none"?"":$("#record-until").value;
 const start=$("#record-start").value,end=$("#record-end").value,rate=Number($("#record-rate").value);
 details.hidden=true;$("#record-days").textContent="";
 out.textContent="選好日期和時間後，這裡會顯示排課明細。";
 if(!day||!start||!end||start>=end||rate<0)return;
 if(until&&until<day){out.textContent="結束日不能早於第一堂課。";return}
 let dates=[],limited=false;
 if(!state.editing&&["weekly","biweekly"].includes($("#record-repeat").value)){
  const weekdays=$$("#record-weekdays input:checked").map(el=>Number(el.value));
  if(!weekdays.length){out.textContent="請選擇上課星期。";return}
  const rule={starts_on:day,weekdays,every_weeks:repeat==="weekly"?1:2};
  const d=parseDate(day);
  for(let i=0;i<3660;i++,d.setDate(d.getDate()+1)){
   const key=dateKey(d);
   if(until&&key>until)break;
   if(matchesRecurrence(rule,key))dates.push(key);
   if(!until&&dates.length===8)break;
  }
  limited=!until||dateKey(d)<=until;
 }else dates=scheduleDates(day,repeat,until);
 const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
 const hours=(minutes(end)-minutes(start))/60;
 if(!dates.length){out.textContent="所選期間沒有符合的上課日，請調整日期或星期。";return}
 out.textContent=(limited?"僅預覽前 ":"共 ")+dates.length+" 堂　"+start+"–"+end+" ｜ "+Number((dates.length*hours).toFixed(2))+" 小時 ｜ 預估 NT$ "+(Math.round(hours*rate*100)*dates.length/100).toLocaleString("zh-TW")+"（依實際上課結算）";
 details.hidden=false;
 $("#record-span").textContent=dates[0]+(dates.length>1?" 至 "+dates.at(-1)+"　查看各堂日期":"");
 $("#record-days").textContent=dates.map(day=>day+"（"+"日一二三四五六"[parseDate(day).getDay()]+"）").join("　");
}
function scheduleDates(day,repeat,until){
 const first=parseDate(day),out=[day],end=until||dateKey(new Date(first.getFullYear(),first.getMonth()+1,first.getDate()));
 for(let i=1;i<52&&repeat!=="none";i++){
  let d;
  if(repeat==="monthly"){const wanted=first.getDate(),last=new Date(first.getFullYear(),first.getMonth()+i+1,0).getDate();d=new Date(first.getFullYear(),first.getMonth()+i,Math.min(wanted,last))}
  else d=new Date(first.getFullYear(),first.getMonth(),first.getDate()+(repeat==="weekly"?7:14)*i);
  if(dateKey(d)>end)break;
  out.push(dateKey(d));
 }
 return out;
}
async function persist(op,options={}){
 if(loading)return false;
 setBusy(true);
 try{
  if(state.mode==="live"&&!activeUser)throw Error("請先登入再修改課程");
  await op();
  if(state.mode==="demo")saveDemo();
 }catch(err){
  const message=readableWriteError(err);
  if(/時間衝突|撞期|重疊|版本已變更|已被其他人更新/.test(message))console.warn("排課未儲存："+message);
  else console.error("儲存未完成",err);
  if(options.onError)options.onError(message);
  toast("儲存未完成："+message,options.onError?8000:5000);
  setBusy(false);
  return false;
 }
 // A successful mutation must not be reported as a failed write solely because rendering fails.
 try{
  if(state.mode==="live")await refreshLive();
  render();
 }catch(err){
  console.error("資料已儲存但同步／畫面更新失敗",err);
  toast("資料已儲存，但畫面更新失敗；請重新整理確認");
 }finally{setBusy(false)}
 return true;
}
function assertResult({error,data}){if(error)throw error;return data}
async function saveRecord(ev){
 ev.preventDefault();if(state.role!=="teacher")return;
 const s=visibleStudents().find(x=>x.id===$("#record-student").value);
 if(!s){toast("請選擇學生");return}
 const date=$("#record-date").value,start=$("#record-start").value,end=$("#record-end").value,rate=num($("#record-rate").value);
 const hours=(Number(end.slice(0,2))*60+Number(end.slice(3)) - Number(start.slice(0,2))*60-Number(start.slice(3)))/60;
 if(hours<=0||hours>16){toast("請確認上課結束時間晚於開始時間");return}
 const common={student_id:s.id,student:s.name,subject:$("#record-subject").value.trim(),start_time:start,end_time:end,hours:Math.round(hours*100)/100,hourly_rate:rate,total_amount:Math.round(hours*rate*100)/100,time_accuracy:$("#record-estimated").checked?"estimated":"recorded",remarks:$("#record-remarks").value.trim(),focus_rating:$("#record-focus").value?num($("#record-focus").value):null,attitude_rating:$("#record-attitude").value?num($("#record-attitude").value):null};
 if(!common.subject){toast("請填寫科目");return}
 const edited=resolveLesson(state.editing);
 if(typeof overlaps==="function"&&overlaps([...visibleLessons(),...teamTeaching,...teamStudy,...(typeof busyCourses==="function"?busyCourses():[])],{...common,lesson_date:date},edited?.id).length&&!confirm("這段時間已有其他課程。仍要儲存嗎？"))return;
 if(edited?.status==="老師已收到"){toast("這堂課已確認收款，請先處理帳務，避免影響歷史對帳");return}
 if(edited){
  const item={...common,lesson_date:date};
  const ok=await persist(async()=>{
   if(isVirtualOccurrence(edited)){
     const row={...item,owner_id:edited.owner_id,schedule_id:edited.schedule_id,scheduled_date:edited.scheduled_date,type:"planned",status:"未付款"};
     if(state.mode==="demo")state.lessons.push({id:uid(),...row});
     else assertResult(await client.from("lesson_records").insert(row));
   }else if(state.mode==="demo")Object.assign(edited,item);
   else assertResult(await client.from("lesson_records").update(item).eq("id",edited.id).select("id").single());
 });if(ok){await rememberTeacherForm({studentId:s.id,subject:common.subject,rate,start,end});closeModal("record-modal");closeModal("day-modal");toast("課程已更新")}return;
 }
 const repeat=$("#record-repeat").value;
 if(["weekly","biweekly"].includes(repeat)){
  const weekdays=$$("#record-weekdays input:checked").map(el=>Number(el.value)).sort((a,b)=>a-b);
  if(!weekdays.length){toast("請至少選擇一個固定上課星期");return}
  const rule={teacher_id:activeUser?.id||"demo-teacher",student_id:s.id,subject:common.subject,
   weekdays,every_weeks:repeat==="biweekly"?2:1,starts_on:date,
   ends_on:$("#record-until").value||null,start_time:start,end_time:end,hourly_rate:rate};
  if(rule.ends_on&&rule.ends_on<date){toast("結束日期不能早於開始日期");return}
  previewRecord();
  if(rule.ends_on&&$("#record-dates").hidden){toast("所選期間沒有符合的上課日");return}
  const conflict=scheduleConflicts(rule);
  if(conflict.length&&!confirm("有 "+conflict.length+" 個可能重疊的時段，仍要建立嗎？"))return;
  const ok=await persist(async()=>{
   if(state.mode==="demo")state.schedules.push({id:uid(),...rule});
   else assertResult(await client.from("recurring_schedules").insert(rule));
  });
  if(ok){await rememberTeacherForm({studentId:s.id,subject:common.subject,rate,start,end,repeat,weekdays});
   closeModal("record-modal");toast("已建立固定課表：每"+(rule.every_weeks===2?"兩週":"週")+" "+weekdays.map(n=>["","一","二","三","四","五","六","日"][n]).join("、"))}
  return;
 }
 const dates=scheduleDates(date,repeat,$("#record-until").value);
 const records=dates.map(day=>({...common,lesson_date:day,type:"planned",status:"未付款",owner_id:activeUser?.id||"demo-teacher"}));
 const ok=await persist(async()=>{if(state.mode==="demo"){state.lessons.push(...records.map(x=>({...x,id:uid()})))}else assertResult(await client.from("lesson_records").insert(records))});
 if(ok){await rememberTeacherForm({studentId:s.id,subject:common.subject,rate,start,end,repeat});closeModal("record-modal");toast("已新增 "+records.length+" 堂課")}
}
async function saveStudent(ev){
 ev.preventDefault();if(state.role!=="teacher"||!requireTeacherWorkspace())return;
 if(!v5PlanUI.canAddStudent()){
  toast("累計學生名額已滿，請到設定查看方案並聯絡管理員");
  setView("settings");return;
 }
 const form=new FormData(ev.target),name=asText(form.get("name")).trim(),subject=asText(form.get("subject")).trim(),rate=num(form.get("hourly_rate"));
 if(!name)return;const data={name,subject,hourly_rate:rate,teacher_id:activeUser?.id||"demo-teacher"};
 const previousIds=new Set(state.students.map(s=>s.id));
 const ok=await persist(async()=>{if(state.mode==="demo")state.students.push({id:uid(),...data});else assertResult(await client.from("students").insert(data))});if(ok){const follow=resumeSchedule;await rememberTeacherForm({subject,rate});closeModal("student-modal");ev.target.reset();toast("已新增學生");void v5PlanUI.refresh();const added=visibleStudents().find(x=>!previousIds.has(x.id)&&x.name===name);
 if(follow){resumeSchedule=false;openRecord(null,added?.id)}
 else if(added){
  const bar=$("#student-next");bar.replaceChildren();bar.hidden=false;
  const title=document.createElement("strong");title.textContent="已新增 "+name;bar.append(title);
  for(const [label,run] of [["排第一堂課",()=>openRecord(null,added.id)],["邀請學生或家長",()=>openStudentManager(added.id)],["稍後再說",()=>{}]]){
   const b=document.createElement("button");b.textContent=label;b.type="button";b.className="mini-action";
   b.onclick=()=>{bar.hidden=true;bar.replaceChildren();run()};bar.append(b);
  }
 }}
}
async function saveInvite(ev){
 ev.preventDefault();if(state.role!=="teacher"||!requireTeacherWorkspace())return;
 const student_id=$("#invite-student").value,email=$("#invite-email").value.trim().toLowerCase(),data={student_id,email,teacher_id:activeUser?.id||"demo-teacher"};
 const ok=await persist(async()=>{if(state.mode==="demo"){if(state.invites.some(i=>i.student_id===student_id&&i.email===email))throw Error("這位家長已在邀請清單中");state.invites.push({id:uid(),...data})}else assertResult(await client.from("guardian_invites").insert(data))});
 if(ok){$("#invite-email").value="";toast("已建立邀請，請家長登入後接受")}
}
async function updateLesson(id,patch,msg){
 const item=resolveLesson(id);
 if(!item||state.role!=="teacher"||item.type==="moved")return;
 if(item.status==="老師已收到"&&(patch.type==="leave"||patch.lesson_date||patch.hourly_rate!==undefined)){toast("已結清課程不能直接取消或改期，請先處理帳務");return}
 const ok=await persist(async()=>{
  if(isVirtualOccurrence(item)){
   // An occurrence becomes an explicit lesson only when someone edits or completes it.
   const payload={
    owner_id:item.owner_id,student_id:item.student_id,student:studentFor(item)?.name||"",
    subject:item.subject,lesson_date:item.lesson_date,schedule_id:item.schedule_id,
    scheduled_date:item.scheduled_date,start_time:item.start_time,end_time:item.end_time,
    hours:item.hours,hourly_rate:item.hourly_rate,total_amount:item.total_amount,
    type:item.type==="leave"?"planned":item.type,status:"未付款",...patch
   };
   if(state.mode==="demo")state.lessons.push({id:uid(),...payload});
   else assertResult(await client.from("lesson_records").insert(payload));
  }else if(state.mode==="demo")Object.assign(item,patch);
  else assertResult(await client.from("lesson_records").update(patch).eq("id",id).select("id").single());
 });
 if(ok){toast(msg);refreshDaySheet()}
 return ok;
}
function openRequest(id,kind){
 const l=resolveLesson(id);if(!l||l.type==="moved")return;
 if(isVirtualOccurrence(l)&&kind!=="leave"){toast("預排課程尚未上課，不能回報付款");return}
 $("#request-lesson-id").value=l.id;$("#request-kind").value=kind;$("#request-note").value="";
 $("#request-heading").textContent=kind==="leave"?"提出請假":"回報已付款";
 $("#request-description").textContent=(studentFor(l)?.name||"學生")+" · "+prettyDate(l.lesson_date)+"｜"+(kind==="leave"?"請假需要老師確認，不會立即取消課程。":"確認付款後，還需要老師核對收款。");
 showModal("request-modal");
}
async function submitRequest(ev){
 ev.preventDefault();const id=$("#request-lesson-id").value,l=resolveLesson(id);if(!l)return;
 if(state.role!=="parent"){toast("切換家長模式後才能申請");return}
 const kind=$("#request-kind").value;
 if(state.requests.some(r=>r.kind===kind&&r.status==="pending"&&(r.lesson_id===id||(isVirtualOccurrence(l)&&r.schedule_id===l.schedule_id&&r.scheduled_date===l.scheduled_date)))){toast("這堂課已經有待確認的申請");return}
 const data={lesson_id:isVirtualOccurrence(l)?null:l.id,schedule_id:isVirtualOccurrence(l)?l.schedule_id:null,scheduled_date:isVirtualOccurrence(l)?l.scheduled_date:null,student_id:l.student_id,teacher_id:l.owner_id,parent_id:activeUser?.id||"demo-parent",kind,note:$("#request-note").value.trim(),status:"pending"};
 const ok=await persist(async()=>{if(state.mode==="demo")state.requests.push({id:uid(),effective_date:state.exceptions.find(e=>e.schedule_id===data.schedule_id&&e.original_date===data.scheduled_date)?.moved_to||data.scheduled_date,...data,created_at:new Date().toISOString()});else assertResult(await client.from("family_requests").insert(data))});
 if(ok){closeModal("request-modal");toast("已送出，等待老師確認")}
}
async function acceptInvite(id){
 const i=state.invites.find(x=>x.id===id);if(!i)return;
 const row={invite_id:i.id,teacher_id:i.teacher_id,student_id:i.student_id,guardian_id:activeUser?.id||"demo-parent"};
 const ok=await persist(async()=>{if(state.mode==="demo"){state.guardians.push({id:uid(),...row})}else assertResult(await client.from("student_guardians").insert(row))});if(ok)toast("已連結學生課程");
}
async function reviewRequest(id,approve){
 const r=state.requests.find(x=>x.id===id);if(!r||state.role!=="teacher")return;
 const newStatus=approve?"approved":"declined";
 const ok=await persist(async()=>{
  if(state.mode==="demo"){
   if(approve&&r.lesson_id){
    const l=state.lessons.find(l=>l.id===r.lesson_id);
    if(!l)throw Error("找不到對應課程");
    if((r.kind==="leave"||r.kind==="time_correction")&&lessonLocked(l))throw Error("課程已進入付款程序，請先處理帳務");
    if(r.kind==="leave")Object.assign(l,{type:"leave",leave_source:"student",actual_hours:null,actual_start_time:null,actual_end_time:null,hours:0,total_amount:0});
    else if(r.kind==="time_correction")Object.assign(l,{actual_start_time:r.requested_actual_start_time,actual_end_time:r.requested_actual_end_time,actual_hours:r.requested_actual_hours,hours:r.requested_actual_hours,total_amount:Math.round(Number(r.requested_actual_hours)*Number(l.hourly_rate)*100)/100});
    else Object.assign(l,{status:"家長已付款",payment_date:dateKey(tick())});
   }else if(approve&&r.schedule_id&&r.scheduled_date&&r.kind==="leave"){
    const record={schedule_id:r.schedule_id,original_date:r.scheduled_date,teacher_id:r.teacher_id,action:"student_leave",moved_to:null,remarks:r.note};
    const prev=state.exceptions.find(e=>e.schedule_id===r.schedule_id&&e.original_date===r.scheduled_date);
    record.leave_on=prev?.moved_to||prev?.leave_on||r.scheduled_date;
    if(r.effective_date&&record.leave_on!==r.effective_date)throw Error("課程日期已有變動，請退回後重新申請");
    if(prev)Object.assign(prev,record);else state.exceptions.push({id:uid(),...record});
   }
   r.status=newStatus;r.reviewed_at=new Date().toISOString();
  }else{
   assertResult(await client.rpc("review_family_request",{p_request_id:id,p_approve:approve}));
  }
 });
 if(ok)toast(approve?"已同意申請":"已婉拒申請");
}
function paymentBatchStatus(batch){return batch.status==="confirmed"?"老師已確認收款":batch.status==="declined"?"已退回":"等待老師確認"}
function batchLessons(batch){
 return state.paymentBatchItems.filter(i=>i.batch_id===batch.id).map(i=>({item:i,lesson:state.lessons.find(l=>l.id===i.lesson_id)}));
}
const billingExportSelection=new Set();
function paymentHistoryHTML(batches){
 if(!batches.length)return '<div class="empty">還沒有期間付款紀錄。家長可指定課程日期，回報整筆或部分款項。</div>';
 return batches.map(batch=>{
  const student=state.students.find(s=>s.id===batch.student_id),parts=batchLessons(batch),qa=isQaBatch(batch);
  const p=qa?"QA 模擬付款 · 非實際銀行入帳":paymentBatchStatus(batch);
  const corrections=state.paymentCorrections.filter(c=>c.batch_id===batch.id);
  const corrected=corrections.reduce((sum,c)=>sum+num(c.amount),0);
  return '<section class="period-batch"><label class="period-export-select"><input type="checkbox" data-billing-export-id="'+esc(batch.id)+'" '+(billingExportSelection.has(batch.id)?'checked':'')+'><span>選取這筆付款／收款</span></label><div class="period-batch-head"><div><strong>'+esc(state.role==="parent"?familyPaymentLabel(student):student?.name||"學生")+(student?.is_qa?' · QA 測試資料':'')+' · '+esc(batch.period_start)+' ～ '+esc(batch.period_end)+'</strong>'+
  '<small>'+(batch.receipt_method?'老師登記・'+esc(batch.receipt_method):'家長回報付款日期：'+esc(batch.paid_on))+' · '+parts.length+' 堂課'+(batch.received_on?' · 老師登錄收款日期：'+esc(batch.received_on):'')+'</small></div><div class="period-batch-amount">原額 '+money(batch.paid_amount)+(corrected?' · 更正 '+money(corrected)+' · 淨額 '+money(num(batch.paid_amount)-corrected):'')+'</div></div>'+
  '<div class="period-batch-rows"><span class="pill '+(!qa&&batch.status==="confirmed"?"paid":batch.status==="pending"?"pending":"")+'">'+p+'</span>'+
  (qa?'<span class="muted-small">QA 測試紀錄 · 不列入正式入帳／應收統計</span>':
     batch.status==="confirmed"?'<span class="muted-small">系統確認狀態，銀行實際入帳應由老師核對</span>':"")+
  (batch.note?'<span class="muted-small">'+esc(batch.note)+'</span>':"")+'</div>'+
  '<details><summary class="text-link">查看各堂金額分配</summary>'+
  parts.map(({item,lesson})=>{const lineCorrection=state.paymentCorrectionItems.filter(ci=>ci.batch_id===batch.id&&ci.lesson_id===item.lesson_id).reduce((sum,ci)=>sum+num(ci.amount),0);
   return '<div class="period-line"><div><strong>'+esc(lesson?.lesson_date||"")+' · '+esc(lesson?.subject||"課程")+'</strong><small>'+esc(timeLabel(lesson?.start_time||""))+'–'+esc(timeLabel(lesson?.end_time||""))+'</small></div><span>原額 '+money(item.allocated_amount)+(lineCorrection?' · 已更正 '+money(lineCorrection)+' · 淨額 '+money(num(item.allocated_amount)-lineCorrection):'')+'</span></div>'}).join("")+'</details>'+
  (corrections.length?'<details><summary class="text-link">查看更正紀錄（'+corrections.length+'）</summary>'+corrections.map(c=>'<div class="period-line"><span>'+esc(c.created_at?.slice(0,10)||'')+' · '+esc(c.reason)+'</span><strong>更正 '+money(c.amount)+'</strong></div>').join('')+'</details>':'')+
  (state.role==="teacher"&&!qa&&batch.status==="pending"?
    '<div class="period-batch-actions"><button type="button" class="primary-button" data-action="confirm-batch" data-id="'+esc(batch.id)+'">確認這段期間已收款</button>'+
    '<button type="button" class="secondary-button" data-action="decline-batch" data-id="'+esc(batch.id)+'">退回付款回報</button></div>':"")+
   (state.role==="teacher"&&!qa&&batch.status==="confirmed"&&V4_CONFIG_VALID?
    '<div class="period-batch-actions"><button type="button" class="secondary-button" data-action="preview-correction" data-id="'+esc(batch.id)+'">更正收款</button></div>'+
    '<div class="period-correction-preview" data-correction-preview="'+esc(batch.id)+'" aria-live="polite"></div>':"")+'</section>';
 }).join("");
}
// Preview does not change balances or initiate any financial write.
async function previewConfirmedBatchCorrection(id){
 const batch=visiblePaymentBatches().find(b=>b.id===id&&b.status==="confirmed");
 if(state.mode!=="live"||state.role!=="teacher"||!V4_CONFIG_VALID||!activeUser||!batch){
  toast("目前無法查看更正預覽");return;
 }
 const owner=activeUser.id,generation=authDataGeneration;
 const root=[...document.querySelectorAll("[data-correction-preview]")]
   .find(n=>n.dataset.correctionPreview===id);
 if(!root)return;
 root.textContent="正在核對付款分配…";
 const {data,error}=await client.rpc("v4_payment_correction_preview",{p_batch_id:id});
 if(authDataGeneration!==generation||activeUser?.id!==owner||state.role!=="teacher")return;
 if(error){root.textContent="無法讀取預覽："+error.message;return;}
 if(data?.batch_id!==id||!Array.isArray(data.lines)){root.textContent="更正預覽資料不完整";return;}
 const rows=data.lines.map(line=>{
  const lesson=state.lessons.find(l=>l.id===line.lesson_id);
  return '<div class="period-line"><span>'+esc(lesson?.lesson_date||"課程")+' · '+esc(lesson?.subject||"")+
   '</span><span>原額 '+money(line.original)+' · 已更正 '+money(line.corrected)+' · 尚可更正 '+money(line.net)+'</span></div>';
 }).join("");
 root.innerHTML='<div class="section-sub"><strong>原確認 '+money(data.original)+
  '，目前可更正 '+money(data.remaining)+'</strong></div>'+rows;
 if(!data.can_apply)return;
 correctionBatchId=id;
 $("#correction-details").innerHTML='<strong>'+esc(state.students.find(s=>s.id===batch.student_id)?.name||"學生")+
  ' · 原確認 '+money(data.original)+'</strong><p>目前可更正 '+money(data.remaining)+'</p>';
 $("#correction-lines").innerHTML=data.lines.map(line=>{
  const lesson=state.lessons.find(l=>l.id===line.lesson_id);
  return '<label class="period-line"><span>'+esc(lesson?.lesson_date||"課程")+' · '+esc(lesson?.subject||"")+
   '<small>原額 '+money(line.original)+' · 已更正 '+money(line.corrected)+' · 尚可更正 '+money(line.net)+'</small></span>'+
   '<input type="number" inputmode="decimal" min="0" max="'+esc(line.net)+'" step="0.01" value="0" data-correction-lesson="'+esc(line.lesson_id)+'" aria-label="這堂課更正金額"></label>';
 }).join("");
 $("#correction-reason").value="";$("#correction-confirmation").textContent="";
 $("#correction-submit").textContent="檢查更正內容";correctionRequest=null;
 closeModal("period-modal");showModal("correction-modal");
}
let correctionBatchId=null,correctionRequest=null;
async function submitCorrection(ev){
 ev.preventDefault();
 if(!correctionBatchId||state.role!=="teacher"||state.mode!=="live"||!activeUser)return;
 if(correctionRequest){
  const payload=correctionRequest;
  $("#correction-submit").disabled=true;
  const ok=await persist(async()=>assertResult(await client.rpc("v4_apply_payment_correction",payload)));
  $("#correction-submit").disabled=false;
  if(ok){correctionRequest=null;correctionBatchId=null;closeModal("correction-modal");toast("付款更正已完成，原始收款紀錄已保留")}
  return;
 }
 try{
  const batch=visiblePaymentBatches().find(b=>b.id===correctionBatchId&&b.status==="confirmed");
  const inputs=[...document.querySelectorAll("[data-correction-lesson]")];
  const lines=inputs.filter(x=>exactCents(x.value)>0).map(x=>({lesson_id:x.dataset.correctionLesson,amount:x.value}));
  const request=prepareCorrection({batch,items:state.paymentBatchItems,
   prior:state.paymentCorrectionItems,requested:lines,reason:$("#correction-reason").value,
   idempotencyKey:crypto.randomUUID()});
  correctionRequest={p_batch_id:request.batch_id,p_idempotency_key:request.idempotency_key,
   p_reason:request.reason,p_lines:request.lines};
  $("#correction-confirmation").textContent="請再次確認：本次更正 "+money(request.amount)+"。原始收款紀錄與更正原因均會保留。";
  $("#correction-submit").textContent="確認執行更正";
 }catch(error){$("#correction-confirmation").textContent=readableWriteError(error)}
}
function visiblePaymentBatches(){
 const parent=state.role==="parent";
 if(!parent&&state.role!=="teacher")return [];
 const linked=parent?new Map(visibleStudents().map(s=>[s.id,s.teacher_id])):null;
 return state.paymentBatches.filter(b=>(parent?
  linked.has(b.student_id)&&linked.get(b.student_id)===b.teacher_id&&
   (state.mode==="demo"||b.parent_id===activeUser?.id||b.receipt_method):
  state.mode==="demo"||b.teacher_id===activeUser?.id)&&
  (state.role==="teacher"&&state.showQaAccounting||!isQaBatch(b)))
  .sort((a,b)=>asText(b.created_at).localeCompare(asText(a.created_at)));
}
function billingDateInRange(value,start,end){
 return /^\d{4}-\d{2}-\d{2}$/.test(String(value||""))&&value>=start&&value<=end;
}
function renderPaymentHistory(){
 const startInput=$("#billing-export-start"),endInput=$("#billing-export-end");
 const first=dateKey(new Date(state.month.getFullYear(),state.month.getMonth(),1));
 const last=dateKey(new Date(state.month.getFullYear(),state.month.getMonth()+1,0));
 if(!startInput.value)startInput.value=first;
 if(!endInput.value)endInput.value=last;
 const start=startInput.value,end=endInput.value;
 const matches=start&&end&&start<=end?visiblePaymentBatches().filter(batch=>
  billingDateInRange(batch.paid_on,start,end)||billingDateInRange(batch.received_on,start,end)): [];
 $("#payment-history-scope").textContent=start&&end&&start<=end?
  start+" 至 "+end+" 的付款／收款日期（付款日期或老師登錄收款日期符合區間即顯示）":
  "請選擇有效的開始與結束日期";
 $("#payment-batch-history").innerHTML=paymentHistoryHTML(matches);
}
function periodPreferenceKey(){
 return "tutor_v3_period_"+(state.mode==="live"?activeUser?.id||"guest":"demo")+"_"+state.role;
}
function getPeriodPreference(){
 try{const p=JSON.parse(localStorage.getItem(periodPreferenceKey())||"{}");
  return p&&typeof p==="object"?p:{};}catch{return {}}
}
function rememberPeriodPreference(){
 const p={studentId:$("#period-student").value,start:$("#period-start").value,end:$("#period-end").value};
 if(!visibleStudents().some(x=>x.id===p.studentId)||!p.start||!p.end||p.start>p.end)return;
 try{localStorage.setItem(periodPreferenceKey(),JSON.stringify(p))}catch{}
}
let directReceiptKey=null;
function familyPaymentLabel(student){
 if(!student)return "未選擇孩子";
 return [student.name||"孩子",student.subject,workspaceTitle(student.teacher_id)].filter(Boolean).join(" · ");
}
function periodStudents(){
 if(state.role!=="teacher"&&state.role!=="parent")return [];
 return visibleStudents().filter(s=>!s.is_qa||state.role==="teacher"&&state.showQaAccounting&&!directReceiptKey);
}
function openPeriodModal(studentId=null,start=null,end=null,direct=false){
 if(state.role!=="teacher"&&state.role!=="parent")return;
 directReceiptKey=direct&&state.role==="teacher"?uid():null;
 const st=periodStudents(),parent=state.role==="parent";
 if(!st.length){toast(parent?"目前沒有可回報的課費，請核對孩子和老師的連結。":"目前沒有可結算的學生，測試資料不計入正式收款。");return}
 if(studentId&&!st.some(s=>s.id===studentId)){toast("這份課費不在目前選擇的範圍，請重新核對。");return}
 $("#period-heading").textContent=state.role==="parent"?"回報指定期間已付款":"查詢指定期間收款";
 $("#period-help").textContent=parent?"只回報已付給老師的款項，平台不會扣款。先確認孩子、老師和課程期間。":"選擇學生與日期，查看期間內的家長付款回報及收款狀態。";
 // Never silently reuse a previous child or a partial date range for a family payment.
 const last=parent||directReceiptKey?{}:getPeriodPreference();
 const currentMonth=dateKey(state.month).slice(0,7);
 const validSavedDates=last.start?.slice(0,7)===currentMonth&&last.end?.slice(0,7)===currentMonth&&last.start<=last.end;
 const choose=(parent?visibleStudents().length:st.length)>1&&!studentId&&(parent||!!directReceiptKey);
 $("#period-student").innerHTML=(choose?'<option value="">'+(parent?"請選擇孩子與老師":"請選擇學生")+'</option>':"")+
  st.map(x=>'<option value="'+esc(x.id)+'">'+esc(parent?familyPaymentLabel(x):x.name)+'</option>').join("");
 $("#period-student").value=choose?"":studentId||(st.some(x=>x.id===last.studentId)?last.studentId:st[0].id);
 $("#period-start").value=start||(validSavedDates?last.start:dateKey(new Date(state.month.getFullYear(),state.month.getMonth(),1)));
 $("#period-end").value=end||(validSavedDates?last.end:dateKey(new Date(state.month.getFullYear(),state.month.getMonth()+1,0)));
 $("#period-paid-on").value=dateKey(tick());
 $("#period-paid-on").max=dateKey(tick());
 $("#period-note").value="";
 $("#receipt-method-label").hidden=!directReceiptKey;
 $("#period-note").closest("label").hidden=!!directReceiptKey;
 $("#period-paid-on").closest("label").firstChild.textContent=directReceiptKey?"實際收款日期":"實際付款日期";
 $("#period-paid-amount").closest("label").firstChild.textContent=directReceiptKey?"實際收款金額（NT$）":"實際支付金額（NT$）";
 if(directReceiptKey){
  $("#period-heading").textContent="登記已收款項";
  $("#period-help").textContent="僅供記帳，不會扣款。可收部分金額，依上課日期由早到晚沖抵，已回報待確認的金額不會列入。";
  $("#receipt-method").value="現金";
 }
 $("#parent-payment-fields").classList.toggle("hidden",!parent&&!directReceiptKey);
 $("#period-paid-on").required=parent||!!directReceiptKey;
 $("#period-paid-amount").required=parent||!!directReceiptKey;
 $("#period-submit").textContent=directReceiptKey?"確認登記收款":parent?"確認這段期間已付款":"關閉區間查詢";
 $("#period-start").max="9999-12-31";
 renderPeriodPreview(true);
 showModal("period-modal");
}
function filteredBatches(studentId,start,end){
 return visiblePaymentBatches().filter(b=>b.student_id===studentId&&b.period_start<=end&&b.period_end>=start);
}
function periodFormRows(){
 const studentId=$("#period-student").value,start=$("#period-start").value,end=$("#period-end").value;
 const student=periodStudents().find(s=>s.id===studentId);
 if(!student)return {valid:false,message:state.role==="parent"?"請先選擇孩子與老師，再確認課費。":"請先選擇學生。",rows:[],total:0};
 if(!start||!end||start>end)return {valid:false,message:"請選擇正確的課程起訖日期。",rows:[],total:0};
 if((parseDate(end)-parseDate(start))/86400000>730)return {valid:false,message:"每次最多結算約兩年的課程，請縮小日期區間。",rows:[],total:0};
 const lessons=state.lessons.filter(l=>l.owner_id===student.teacher_id&&inOfficialAccounting(l));
 const rows=eligiblePeriodLessons({lessons,batches:state.paymentBatches,items:state.paymentBatchItems,requests:state.requests,corrections:state.paymentCorrections,correctionItems:state.paymentCorrectionItems,studentId,start,end,qaTags:officialQaTags()});
 return {valid:true,student,studentId,start,end,rows,total:amount(rows.reduce((sum,r)=>sum+r.allocation.available,0))};
}
function renderPeriodPreview(resetAmount=false){
 const r=periodFormRows(),parent=state.role==="parent"||!!directReceiptKey;
 if(!r.valid){
  $("#period-overview").textContent=r.message;$("#period-lesson-list").innerHTML="";
  $("#period-paid-amount").value="";
  $("#period-submit").disabled=parent;return;
 }
 if(!parent)rememberPeriodPreference();
 if(parent){
  const hours=r.rows.reduce((n,x)=>n+num(x.lesson.hours),0);
  $("#period-overview").innerHTML='<div>'+esc(state.role==="parent"?familyPaymentLabel(r.student):r.student.name)+'</div><strong>'+money(r.total)+'</strong><div class="period-summary-metrics"><span>'+r.rows.length+' 堂可結算</span><span>'+hours.toFixed(1)+' 小時</span><span>'+esc(r.start)+' ～ '+esc(r.end)+'</span></div>';
  $("#period-lesson-list").innerHTML=r.rows.length?r.rows.map(({lesson,allocation})=>
    learningPaymentLine(lesson,allocation.available)).join(""):
   '<div class="empty">這段期間沒有可付款的課程；已收款或待老師確認的款項不會重複列入。</div>';
  if(resetAmount||!$("#period-paid-amount").value)$("#period-paid-amount").value=r.total>0?r.total.toFixed(2):"";
  $("#period-submit").disabled=r.total<=0;
 }else{
  const batches=filteredBatches(r.studentId,r.start,r.end);
  $("#period-overview").innerHTML='<strong>'+batches.length+' 筆付款紀錄</strong><div class="period-summary-metrics"><span>'+esc(r.start)+' ～ '+esc(r.end)+'</span><span>待確認 '+batches.filter(b=>b.status==="pending").length+' 筆</span></div>';
  $("#period-lesson-list").innerHTML=paymentHistoryHTML(batches);
  $("#period-submit").disabled=false;
 }
}
async function submitPeriod(ev){
 ev.preventDefault();
 if(state.role==="teacher"&&!directReceiptKey){closeModal("period-modal");return}
 const r=periodFormRows();if(!r.valid||r.total<=0){toast(r.message||"沒有可付款的課程");return}
 const paid=amount($("#period-paid-amount").value),paidOn=$("#period-paid-on").value,note=$("#period-note").value.trim();
 if(!Number.isFinite(paid)||paid<=0||paid>r.total+0.005){toast("請填寫大於零且不超過未付款餘額的金額");return}
 if(!paidOn||paidOn>dateKey(tick())){toast("實際付款日期不能是未來日期");return}
 const key=state.role==="teacher"?directReceiptKey:null,method=$("#receipt-method").value;
 const student=r.student;
 if(!confirm(key?"確認 "+paidOn+" 已收到 "+student.name+" 的"+method+" "+money(paid)+"？僅記帳，不會扣款。":"確認回報 "+familyPaymentLabel(student)+"\n課程期間 "+r.start+" 至 "+r.end+"\n實際在 "+paidOn+" 支付 "+money(paid)+"？老師仍需核對入帳。"))return;
 const assignments=allocateOldestFirst(r.rows,paid);
 const ok=await persist(async()=>{
  if(state.mode==="demo"){
   const batchId=uid();state.paymentBatches.push({id:batchId,parent_id:key?null:"demo-parent",receipt_method:key?method:null,teacher_id:student.teacher_id,student_id:student.id,
    period_start:r.start,period_end:r.end,paid_on:paidOn,paid_amount:paid,note:key?"老師登記・"+method:note,status:key?"confirmed":"pending",received_on:key?paidOn:null,created_at:new Date().toISOString()});
   state.paymentBatchItems.push(...assignments.map(i=>({batch_id:batchId,lesson_id:i.lesson_id,allocated_amount:i.allocated_amount})));
  }else{
   if(key)assertResult(await client.rpc("record_teacher_receipt",{
    p_teacher_id:student.teacher_id,p_student_id:student.id,p_period_start:r.start,p_period_end:r.end,
    p_paid_on:paidOn,p_paid_amount:paid,p_method:method,p_key:key
   }));
   else assertResult(await client.rpc("submit_range_payment",{
    p_teacher_id:student.teacher_id,p_student_id:student.id,p_period_start:r.start,p_period_end:r.end,
    p_paid_on:paidOn,p_paid_amount:paid,p_note:note
   }));
  }
 });
 if(ok){closeModal("period-modal");toast(key?"已登記收款 "+money(paid):"已回報期間付款，等待老師核對收款")}
}
function openReceiptModal(id){
 if(state.role!=="teacher")return;
 const batch=visiblePaymentBatches().find(b=>b.id===id&&b.status==="pending");if(!batch){toast("找不到待核對的付款批次");return}
 state.receiptBatch=id;
 const student=state.students.find(s=>s.id===batch.student_id);
 $("#receipt-details").innerHTML='<strong>'+money(batch.paid_amount)+'</strong><p>學生：'+esc(student?.name||"學生")+'</p>'+
  '<p>課程期間：'+esc(batch.period_start)+' ～ '+esc(batch.period_end)+'</p>'+
  '<p>家長實際付款日期：'+esc(batch.paid_on)+'</p>'+
  '<p>核對課程：'+batchLessons(batch).length+' 堂</p>';
 $("#receipt-date").value=dateKey(tick());$("#receipt-date").max=dateKey(tick());
 closeModal("period-modal");showModal("receipt-modal");
}
async function reviewPeriodBatch(id,confirmPayment,receivedOn=null){
 const batch=visiblePaymentBatches().find(b=>b.id===id&&b.status==="pending");
 if(!batch||state.role!=="teacher"){toast("無法處理這筆付款");return}
 const ok=await persist(async()=>{
  if(state.mode==="demo"){
   batch.status=confirmPayment?"confirmed":"declined";batch.received_on=confirmPayment?receivedOn:null;batch.confirmed_at=confirmPayment?new Date().toISOString():null;
   for(const {lesson} of batchLessons(batch)){
    if(!confirmPayment||!lesson)continue;
    const l=lessonBalance(lesson);
    if(l.confirmed>=l.total-0.005){lesson.status="老師已收到";lesson.received_date=receivedOn}
   }
  }else assertResult(await client.rpc("review_range_payment",{p_batch_id:id,p_confirm:confirmPayment,p_received_on:receivedOn}));
 });
 if(ok){closeModal("receipt-modal");toast(confirmPayment?"已確認這段期間收款":"已退回付款回報，課程餘額已恢復")}
}
async function submitReceipt(ev){
 ev.preventDefault();const date=$("#receipt-date").value;
 if(!date||date>dateKey(tick())){toast("請輸入真實收到款項的日期");return}
 await reviewPeriodBatch(state.receiptBatch,true,date);
}


function lessonLocked(lesson){
 return !isVirtualOccurrence(lesson)&&isPaymentLocked(lesson,state.paymentBatches,state.paymentBatchItems,state.requests,state.paymentCorrections,state.paymentCorrectionItems);
}
function renderLessonStars(){
 for(const key of ["focus","mood"]){
  const selected=state.lessonRatings[key];
  $("#lesson-"+key+"-stars").innerHTML=[1,2,3,4,5].map(n=>
   '<button type="button" class="rating-star'+(selected!=null&&n<=selected?' active':'')+
   '" data-lesson-star="'+key+'" data-star-value="'+n+
   '" aria-label="'+(key==="focus"?"專注度":"學生心情")+n+'星" aria-pressed="'+(selected===n)+'">★</button>').join("");
 }
}
function refreshLessonLearningCopyWarning(){
 const text=($("#lesson-content").value||"")+" "+($("#lesson-feedback").value||"");
 // Advisory only: do not censor student-visible study notes or change stored data.
 const hasFinanceQaCopy=/(?:收款|付款|鐘點費|學費|帳務|QA)/i.test(text);
 $("#lesson-learning-finance-warning").classList.toggle("hidden",state.role!=="teacher"||!hasFinanceQaCopy);
}
function lessonLearningPayload(){
 return {
  p_lesson_content:$("#lesson-content").value.trim(),
  p_focus_rating:state.lessonRatings.focus,
  p_mood_rating:state.lessonRatings.mood,
  p_remarks:$("#lesson-feedback").value.trim()
 };
}
async function saveOnlyLessonLearning(){
 const lesson=resolveLesson(state.activeLesson);
 if(!lesson||state.role!=="teacher"||lesson.type!=="lesson"||isVirtualOccurrence(lesson))return;
 const payload=lessonLearningPayload();
 const ok=await persist(async()=>assertResult(await client.rpc("update_lesson_learning",{
  p_lesson_id:lesson.id,p_expected_updated_at:lesson.updated_at,...payload
 })));
 if(ok){closeModal("lesson-modal");toast("課後紀錄已更新；原有收款、時數及金額不變")}
}
function previewLessonFee(){
 const lesson=resolveLesson(state.activeLesson);
 const output=$("#lesson-fee-preview");
 if(!lesson||state.role!=="teacher"){output.textContent="";return}
 const hours=Number($("#lesson-actual-hours").value);
 output.textContent=hours>0&&hours<=16?hours+" 小時 × NT$ "+lesson.hourly_rate+(lesson.visit_fee?" ＋ 交通費 NT$ "+lesson.visit_fee:"")+"　應收 NT$ "+(Math.round(hours*Number(lesson.hourly_rate)*100)/100+Number(lesson.visit_fee||0)):"請確認計費時數";
}
function setLessonEditorMode(editing){
 if(editing){
  const quick=document.getElementById?.("lesson-quick");
  if(quick)quick.hidden=true;
 }
 previewLessonFee();
 const lesson=resolveLesson(state.activeLesson);
 $("#complete-receive").hidden=!lesson||lesson.type!=="planned"||lessonLocked(lesson);
 if(!lesson||state.role!=="teacher")return;
 const inactive=lesson.type==="leave"||lesson.type==="moved";
 $("#lesson-teacher-readonly").classList.toggle("hidden",editing);
 $("#lesson-time-editor").classList.toggle("hidden",!editing||inactive);
 $("#lesson-learning-editor").classList.toggle("hidden",!editing||inactive);
 $("#lesson-teacher-actions").classList.toggle("hidden",!editing);
 if(!editing){
  const d=actualDefaults(lesson);
  $("#lesson-readonly-actual").textContent=lesson.type==="lesson"?
   "實際上課："+d.actualStart+"–"+d.actualEnd+"；計費時數 "+d.actualHours+" 小時":
   "課程狀態："+statusLabel(lesson)+"；目前僅供查看。";
  $("#lesson-readonly-learning").textContent=lesson.lesson_content?
   "上課內容："+lesson.lesson_content:"上課內容：尚未記錄";
  $("#lesson-readonly-remarks").textContent=lesson.remarks?
   "課後備註："+lesson.remarks:"課後備註：尚未記錄";
 }
}
function quickLesson(id){
 const row=resolveLesson(id),uid=activeUser?.id,stamp=authDataGeneration,workspace=myWorkspace()?.id;
 const valid=()=>!!uid&&uid===activeUser?.id&&stamp===authDataGeneration&&authPhase==="ready"&&state.mode==="live"&&
  state.role==="teacher"&&!isTeamWorkspace()&&!!workspace&&myWorkspace()?.id===workspace;
 const student=()=>visibleStudents().find(s=>s.id===row?.student_id&&(!s.workspace_id||s.workspace_id===workspace));
 if(!valid()||row?.owner_id!==uid||row.type!=="planned"||!student()||student().is_archived||lessonLocked(row)){
  toast("請從個人課表選擇在用學生的預排課程");return;
 }
 closeModal("lesson-modal");
 let freshTeam=null;
 async function syncTeam(day){
  const [taught,studied]=await Promise.all([
   client.from("v5_team_lessons").select("id,subject,lesson_start,lesson_end,status").eq("teacher_user_id",uid)
    .lte("lesson_start",day+"T23:59:59+08:00").gte("lesson_end",day+"T00:00:00+08:00"),
   enabledRoles().includes("student")?client.rpc("v5_my_team_student_lessons"):{data:[]}
  ]);
  if(taught.error||studied.error||!Array.isArray(taught.data)||!Array.isArray(studied.data))throw Error("團隊課表暫時無法確認");
  freshTeam=[...taught.data.map(l=>asCourse(l,"teacher")),...studied.data.map(l=>asCourse(l,"student"))];
 }
 openAfterClass({row,person:student(),student,valid,db:client,syncTeam,
  current:()=>{const fresh=resolveLesson(id);return fresh&&!lessonLocked(fresh)?fresh:null},
  calendar:day=>{
   const rows=visibleLessons();
   const extra=day&&/^\d{4}-\d{2}-\d{2}$/.test(day)?expandSchedules({schedules:state.schedules,
    exceptions:state.exceptions,lessons:rows,allowedStudents:visibleStudents().map(s=>s.id),
    month:parseDate(day),today:dateKey(tick())}):[];
   return [...rows,...extra,...(freshTeam||[...teamTeaching,...teamStudy]),...busyCourses()];
  },
  refresh:()=>refreshLive({withHistory:false}),
  render:()=>{render();refreshDaySheet();document.dispatchEvent(new CustomEvent("homework-updated"))},
  canReceive:key=>{const l=resolveLesson(key);return l&&l.type==="lesson"&&(state.showQaAccounting||inOfficialAccounting(l))&&!lessonLocked(l)},
  receive:()=>openPeriodModal(row.student_id,row.lesson_date,row.lesson_date,true)});
}
function openLessonPopup(id){
 if(String(id).startsWith("team:")){
  const lesson=calendarLessons().find(l=>l.id===id);
  if(lesson){state.selected=lesson.lesson_date;renderFullCalendar();$("#agenda-list").scrollIntoView({block:"nearest"})}
  return;
 }
 const lesson=resolveLesson(id);
 if(!lesson){toast("找不到這堂課，請重新整理月曆");return}
 closeModal("day-modal");
 state.activeLesson=id;
 const d=actualDefaults(lesson);
 const teacher=state.role==="teacher",locked=lessonLocked(lesson),inactive=lesson.type==="leave"||lesson.type==="moved";
 const quick=document.getElementById?.("lesson-quick");
 if(quick){
  quick.hidden=!(teacher&&state.mode==="live"&&!isTeamWorkspace()&&lesson.type==="planned"&&!locked&&!studentFor(lesson)?.is_archived&&myWorkspace());
  quick.onclick=quick.hidden?null:()=>quickLesson(id);
 }
 $("#lesson-modal-heading").textContent=(studentFor(lesson)?.name||lesson.student||"學生")+" · "+(lesson.subject||"課程");
 $("#lesson-modal-date").textContent=prettyDate(lesson.lesson_date)+" · "+statusLabel(lesson);
 $("#lesson-planned-time").textContent=d.scheduledStart+" – "+d.scheduledEnd+"（"+(durationHours(d.scheduledStart,d.scheduledEnd)||0)+" 小時）";
 $("#lesson-status-hint").textContent=lesson.type==="lesson"?"已完成上課，可查看實際紀錄":lesson.type==="leave"?"本堂已請假／停課":lesson.type==="moved"?"本堂已改期":"原本預定的課程";
 $("#lesson-actual-start").value=d.actualStart;
 $("#lesson-actual-end").value=d.actualEnd;
 $("#lesson-actual-hours").value=String(d.actualHours);
 $("#lesson-content").value=lesson.lesson_content||"";
 $("#lesson-feedback").value=lesson.remarks||"";
 refreshLessonLearningCopyWarning();
 state.lessonRatings={focus:lesson.focus_rating??null,mood:lesson.mood_rating??null};
 renderLessonStars();
 $("#lesson-learning-editor").classList.toggle("hidden",!teacher||inactive);
 $("#lesson-learning-lock-note").classList.toggle("hidden",!teacher||!locked);
 $("#lesson-learning-save").classList.toggle("hidden",!teacher||!locked||lesson.type!=="lesson");
 state.actualHoursManual=false;
 $("#lesson-lock-hint").classList.toggle("hidden",!locked);
 $("#lesson-teacher-actions").classList.toggle("hidden",!teacher);
 $("#lesson-parent-actions").classList.toggle("hidden",teacher);
 $("#lesson-parent-note-wrap").classList.toggle("hidden",teacher||inactive);
 $("#lesson-parent-note").value="";
 $("#lesson-time-editor").classList.toggle("hidden",inactive||(state.role==="parent"&&lesson.type!=="lesson"));
 $("#lesson-actual-heading").textContent=teacher?"實際上課時間":"實際時間更正建議";
 $("#lesson-save").textContent=lesson.type==="leave"?"恢復原安排":lesson.type==="lesson"?"儲存實際上課紀錄":lesson.type==="moved"?"查看改期安排":"確認完成上課";
 $("#lesson-save").disabled=locked||lesson.type==="moved";
 $("#lesson-student-leave").classList.toggle("hidden",inactive||locked);
 $("#lesson-teacher-leave").classList.toggle("hidden",inactive||locked);
 $("#lesson-move").classList.toggle("hidden",inactive||locked||lesson.type==="lesson");
 $("#lesson-edit-plan").classList.toggle("hidden",!teacher||inactive||locked||lesson.type!=="planned"||isVirtualOccurrence(lesson));
 $("#lesson-cancel").classList.toggle("hidden",!teacher||inactive||locked||(lesson.type==="lesson"&&!lesson.schedule_id));
 $("#lesson-parent-correct").classList.toggle("hidden",inactive||locked||lesson.type!=="lesson"||isVirtualOccurrence(lesson));
 $("#lesson-parent-leave").classList.toggle("hidden",inactive||locked);
 ["lesson-actual-start","lesson-actual-end","lesson-actual-hours"].forEach(id=>$("#"+id).disabled=inactive||locked);
 $("#lesson-teacher-readonly").classList.add("hidden");
 if(teacher)setLessonEditorMode(false);
 showModal("lesson-modal");
}
function lessonFormValues(){
 const start=$("#lesson-actual-start").value,end=$("#lesson-actual-end").value,hours=$("#lesson-actual-hours").value;
 return validateActual(start,end,hours);
}
function syncActualHoursFromTime(){
 if(state.actualHoursManual)return;
 const h=durationHours($("#lesson-actual-start").value,$("#lesson-actual-end").value);
 if(h!==null)$("#lesson-actual-hours").value=String(h);
 previewLessonFee();
}
async function saveLessonOutcome(ev){
 ev.preventDefault();
 const lesson=resolveLesson(state.activeLesson);
 if(!lesson||state.role!=="teacher")return;
 if(lesson.type==="leave"){closeModal("lesson-modal");await restoreLesson(lesson.id);return}
 if(lesson.type==="moved"||lessonLocked(lesson)){toast("請先處理已取消或已進入帳務流程的課程");return}
 let values;try{values=lessonFormValues()}catch(e){toast(e.message);return}
 const feedback=lessonLearningPayload();
 const patch={type:"lesson",actual_start_time:values.actual_start_time,actual_end_time:values.actual_end_time,
  actual_hours:values.actual_hours,hours:values.hours,total_amount:Math.round(values.hours*Number(lesson.hourly_rate)*100)/100+Number(lesson.visit_fee||0),
  lesson_content:feedback.p_lesson_content,focus_rating:feedback.p_focus_rating,
  mood_rating:feedback.p_mood_rating,remarks:feedback.p_remarks};
 const scheduledEnd=String(lesson.end_time||values.actual_end_time).slice(0,5);
 const endAt=Date.parse(lesson.lesson_date+"T"+scheduledEnd+":00+08:00");
 if(lesson.type!=="lesson"&&(!Number.isFinite(endAt)||Date.now()<endAt)){
  if(!confirm("尚未到預定下課時間。確認已經上完課？\n"+lesson.lesson_date+" "+lesson.start_time+"–"+scheduledEnd+"（台灣時間）\n完成後將新增應收 NT$ "+patch.total_amount+"，不會自動扣款。"))return;
 }
 const ok=await updateLesson(lesson.id,patch,lesson.type==="lesson"?"實際時數已更新":"已完成上課，費用會依實際計費時數計算");
 if(ok){
  closeModal("lesson-modal");
  if(ev.submitter?.id==="complete-receive")openPeriodModal(lesson.student_id,lesson.lesson_date,lesson.lesson_date,true);
 }
}
async function markLessonLeave(source){
 const lesson=resolveLesson(state.activeLesson);
 if(!lesson||state.role!=="teacher"||lesson.type==="moved"||lessonLocked(lesson))return;
 const label=source==="teacher"?"老師停課":"學生請假";
 if(!confirm("確認將 "+prettyDate(lesson.lesson_date)+" 的課程標記為「"+label+"」？本堂不再計入實際上課時數與應收費用，固定課表不受影響。"))return;
 let ok=false;
 if(isVirtualOccurrence(lesson)){
  ok=await persist(async()=>{await upsertException(lesson,source==="teacher"?"teacher_leave":"student_leave",null,"課後補登 "+label)});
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
  if(state.mode==="demo")state.requests.push({id:uid(),effective_date:state.exceptions.find(e=>e.schedule_id===data.schedule_id&&e.original_date===data.scheduled_date)?.moved_to||data.scheduled_date,created_at:new Date().toISOString(),...data});
  else assertResult(await client.from("family_requests").insert(data));
 });
 if(ok){closeModal("lesson-modal");toast("已提交"+(kind==="leave"?"請假":"時間更正")+"申請，等待老師確認")}
}

function refreshDaySheet(){
 if(!$("#day-modal").open)return;
 const date=state.selected,items=calendarLessons().filter(l=>l.lesson_date===date).sort((a,b)=>asText(a.start_time).localeCompare(asText(b.start_time)));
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
  .flatMap(v=>findTimeConflicts(visibleLessons().concat(typeof asCourse==="function"?[...teamTeaching,...teamStudy,...(typeof busyCourses==="function"?busyCourses():[])]:[]).filter(l=>!editedRule||l.schedule_id!==editedRule.id),v).map(existing=>({day:v.lesson_date,lesson:existing}))).slice(0,6);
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
  row.leave_on=action==="reschedule"?null:lesson.lesson_date;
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
  const overlap=findTimeConflicts(visibleLessons().concat(typeof asCourse==="function"?[...teamTeaching,...teamStudy,...(typeof busyCourses==="function"?busyCourses():[])]:[]),{...lesson,lesson_date:day},lesson.id);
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
  googlePending=false;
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
 "student-ledger","student-next","billing-student-summary","billing-summary","payment-batch-history",
 "student-billing-summary","student-billing-list","shared-course-error",
 "agenda-list","calendar-grid","day-modal-lessons","invite-content","mini-calendar",
 "month-lesson-list","month-lesson-preview","next-lesson","period-overview",
 "period-student","receipt-details","recent-lessons","requests-list","calendar-requests-list",
 "home-focus","metrics","money-reminder","student-calendar-grid",
 "student-calendar-list-view","student-day-lessons","student-calendar-overview",
 "student-recent-changes","calendar-recent-changes",
 "schedule-rules-list","student-grid","student-invite-teacher-content",
 "teacher-student-summary","teacher-student-list","managed-student-accounts","managed-guardian-accounts",
 "lesson-content","lesson-feedback","lesson-focus-stars","lesson-mood-stars",
 "profile-display-name","workspace-name","invite-edit-email"
];
function clearUserSessionState(){
 document.getElementById?.("after-class")?.close?.();
 state.courseFocus="";
 if(typeof clearDaily==="function")clearDaily();
 if(typeof renderLessonDesk==="function")renderLessonDesk(null);
 if(typeof showPath==="function")showPath(null);
 document.getElementById?.("teacher-pages")?.close?.();
 document.querySelector?.("dialog.rp-pilot[open]")?.close?.();
 document.querySelector?.("dialog.pt-desk[open]")?.close?.();
 if(document.getElementById?.("join-review")){
  for(const id of ["invite-share","join-review"])document.getElementById(id)?.close?.();
  $("#join-result").textContent="";$("#join-confirm").onclick=null;$("#invite-recipient").textContent="";$("#invite-link").value="";$("#invite-qr").replaceChildren();
 }
 if(typeof resetJourney==="function"&&typeof beginJourney==="function")resetJourney();
 authDataGeneration++;
 workspaceAccessGeneration++;
 billingExportSelection.clear();
 state.billingHistoryScope="";
 correctionBatchId=null;correctionRequest=null;closeModal("correction-modal");
 v4ConnectionUI.clear();
 v4ContactsUI.clear();
 v5PlanUI.clear();
 v5TeamUI.clear();v5LearningUI.clear();v5BillingUI.clear();v56FamilyUI.clear();
 v5TeamStudentAuthUI.clear();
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
 const returnedWithCode=typeof window!=="undefined"&&new URLSearchParams(window.location?.search||"").has("code");
 const callbackIssue=captureOAuthCallbackError();
 if(callbackIssue)oauthCallbackIssue=callbackIssue;
 const bootGeneration=authDataGeneration;
 let verifiedSessionUserId=null,needsJourneyForSession=false;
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
   const teamStudentLinks=await v5TeamStudentAuthUI.readMyLinks();
   if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   const isTeamStudent=teamStudentLinks.length>0;
   const isStudent=isTeamStudent||state.studentLinks.some(l=>l.user_id===activeUser.id)||
     state.studentInvites.some(i=>i.email===activeUser.email?.toLowerCase());
   const roleKey=ROLE_STORAGE+"_"+activeUser.id;
   const pendingKey=ROLE_PENDING_STORAGE+"_"+activeUser.id;
   const cached=localStorage.getItem(roleKey);
   const pending=localStorage.getItem(pendingKey)==="1";
   const remote=profile?.last_role;
   // A pending invitation suggests a role. Only an existing membership counts as onboarding.
   needsJourneyForSession=!profile?.roles_configured&&!myWorkspace()&&!guardian&&!isTeamStudent&&
    !state.studentLinks.some(l=>l.user_id===activeUser.id)&&!remote;
   if(!profile?.roles_configured){
    const initial=normalizedRoles([
      ...(myWorkspace()?["teacher"]:[]),
      ...(guardian||invited?["parent"]:[]),
      ...(isStudent?["student"]:[])]);
    state.enabledRoles=initial;
    // Leave the fallback local so a later invitation can establish the first role.
    if(initial.length&&!needsJourneyForSession){
     const {error}=await client.from("profiles")
       .update({enabled_roles:state.enabledRoles,roles_configured:true})
       .eq("id",activeUser.id).select("id").single();
     if(error)throw error;
     if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
    }
   }else state.enabledRoles=normalizedRoles(profile.enabled_roles);
   // A verified Team student link enables Student mode, but never grants
   // any access by a frontend role flag. Backend RPCs re-check the link.
   if(isTeamStudent&&!state.enabledRoles.includes("student")){
    state.enabledRoles=normalizedRoles([...state.enabledRoles,"student"]);
    const {error}=await client.from("profiles")
      .update({enabled_roles:state.enabledRoles,roles_configured:true})
      .eq("id",activeUser.id).select("id").single();
    if(error)throw error;
    if(activeUser?.id!==initializingUserId||authDataGeneration!==initializingGeneration)return;
   }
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
   if(returnedWithCode&&!oauthCallbackIssue)oauthCallbackIssue="Google 未能完成這次登入。請在同一個分頁重新選擇帳號，並確認瀏覽器允許網站儲存登入資訊。";
   clearUserSessionState();
   authPhase="signedOut";
  }
  render();
  if(activeUser){
   void refreshSystemAdminShortcut();
   void v4ConnectionUI.refresh();void v4ContactsUI.refresh();
   void v5TeamStudentAuthUI.refresh();
   if(state.role==="teacher")refreshWorkspacePanels();
   if(typeof beginJourney==="function"){void loadTeaching();if(needsJourneyForSession)launchJourney(activeUser.id);else if(typeof nextInvite==="function")nextInvite()}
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
let logoutPending=false,googlePending=false;
let emailRegistering=false;
function canRegister(config){
 return !!config&&validateV4Backend(config)&&(
  (config.environment==="local"&&config.isolated===true)||
  (window.location.hostname===V4_PRODUCTION_HOST&&config.emailSignup===true));
}
function emailMode(register){
 emailRegistering=register;
 const password=$("#email-login-password");
 password.value="";
 password.autocomplete=register?"new-password":"current-password";
 password.minLength=register?12:8;
 password.placeholder=register?"設定至少 12 個字元的密碼":"輸入密碼";
 $("#email-login-email").placeholder=register?"請輸入本人或受邀信箱":"輸入已建立的帳號 Email";
 $("#email-login-submit").textContent=register?"免費建立帳號":"使用 Email 登入";
 $("#email-mode").textContent=register?"已有帳號？返回登入":"第一次使用？免費註冊";
 $("#email-login-error").hidden=true;
 $("#email-login-hint").textContent=register?"有邀請請用受邀信箱。完成驗證後即可選擇身分，不需信用卡。":"請使用已有的帳號登入。若收到邀請，請用受邀信箱。";
}
let challengeId=null,challengeToken="",challengeRequired=false;
function prepareEmailChallenge(config){
 if(!config?.turnstileSiteKey||window.location.hostname!==V4_PRODUCTION_HOST||!validateV4Backend(config))return;
 challengeRequired=true;
 const box=$("#email-challenge"),retry=$("#challenge-retry");
 box.hidden=false;
 const failed=()=>{
  challengeToken="";
  retry.hidden=false;
  return true;
 };
 function mount(){
  try{
   challengeId=window.turnstile.render(box,{sitekey:config.turnstileSiteKey,size:"flexible",
    callback:value=>{challengeToken=value;retry.hidden=true},
    "expired-callback":()=>{challengeToken=""},
    "error-callback":failed,"timeout-callback":failed});
  }catch{failed()}
 }
 function load(){
  retry.hidden=true;
  if(window.turnstile)return mount();
  const script=document.createElement("script");
  script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async=true;
  script.onload=mount;
  script.onerror=failed;
  document.head.appendChild(script);
 }
 retry.onclick=()=>{
  if(challengeId!==null)window.turnstile.remove(challengeId);
  challengeId=null;challengeToken="";load();
 };
 load();
}
async function emailPasswordLogin(event){
 event.preventDefault();
 if(emailLoginBusy||logoutPending||googlePending||authPhase==="checking"||authPhase==="ready")return;
 const emailInput=$("#email-login-email"),passwordInput=$("#email-login-password");
 const status=$("#email-login-error"),button=$("#email-login-submit");
 const email=emailInput.value.trim().toLowerCase(),password=passwordInput.value;
 status.hidden=true;status.textContent="";
 if(!email||!password){status.textContent="請輸入 Email 和密碼。";status.hidden=false;return}
 if(challengeRequired&&!challengeToken){
  status.textContent="請先完成安全驗證。若無法載入，請重新整理或改用 Google 登入。";
  status.hidden=false;return;
 }
 const options=challengeRequired?{captchaToken:challengeToken}:{};
 emailLoginBusy=true;button.disabled=true;
 try{
  const db=await ensureClient();
  // A deliberate login unlocks the explicit-logout gate for either provider.
  allowGoogleLogin();signOutRequested=false;oauthCallbackIssue="";
  authPhase="checking";renderAuthUI();
  if(emailRegistering&&!canRegister(V4_CONFIG))throw Error("signup_unavailable");
  const {data,error}=emailRegistering?
   await db.auth.signUp({email,password,options:{...options,emailRedirectTo:oauthRedirectUrl()}}):
   await db.auth.signInWithPassword({email,password,...(challengeRequired?{options}:{})});
  if(emailRegistering&&!error&&!data?.session){
   emailMode(false);
   authPhase="signedOut";renderAuthUI();
   $("#email-login-hint").textContent="請在這個瀏覽器開啟驗證信。若已註冊，請直接登入。沒有收到信時，請檢查垃圾郵件。";
   showModal("account-modal");
   return;
  }
  if(error||!data?.session?.user)throw new Error("invalid_credentials");
  if(emailRegistering)emailMode(false);
  passwordInput.value="";
  state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
  // Password login obtains a session without OAuth redirect: reuse role/RLS bootstrap.
  await initializeLive();
 }catch{
  passwordInput.value="";
  markLogout();activeUser=null;clearUserSessionState();
  authPhase="signedOut";render();
  status.textContent=emailRegistering?"註冊未完成，請確認信箱、密碼或稍後再試。":"登入未完成，請確認 Email、密碼與帳號驗證狀態。";
  status.hidden=false;
  showModal("account-modal");
 }finally{
  passwordInput.value="";
  emailLoginBusy=false;button.disabled=false;
  if(challengeRequired){
   challengeToken="";
   try{window.turnstile.reset(challengeId)}catch{$("#challenge-retry").hidden=false}
  }
 }
}
async function googleLogin(){
 if(logoutPending||googlePending||emailLoginBusy||authPhase==="checking"||authPhase==="ready")return;
 googlePending=true;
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
  googlePending=false;
  markLogout();activeUser=null;clearUserSessionState();
  console.error(err);
  authPhase="signedOut";
  render();
  toast("這次沒有完成 Google 登入，請再試一次。");
  showModal("account-modal");
 }
}
async function signOut(){
 if(logoutPending)return;
 logoutPending=true;googlePending=false;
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
  logoutPending=false;renderAuthUI();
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
  if(ev.target.closest("[data-v5-student-action]")){await v5TeamStudentAuthUI.handleClick(ev.target);return}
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
  // Reselecting the current tab returns to its start without rebuilding an unfinished form.
  if(ev.target.closest('.mobile-nav button[aria-current="page"]')){
   window.scrollTo?.({top:0,behavior:"instant"});return;
  }
  const teamNav=ev.target.closest("[data-team-section]");
  if(teamNav){
   if(document.body.classList.contains("preview-readonly")&&previewBackendUnavailable()){
    if(TEAM_SECTIONS.has(teamNav.dataset.teamSection)){
     previewShellMode="team";state.teamSection=teamNav.dataset.teamSection;state.view="settings";render();
    }
   }else setTeamSection(teamNav.dataset.teamSection);
   return;
  }
  const nav=ev.target.closest("[data-view]");if(nav){if(nav.hasAttribute("data-current-month"))state.month=tick();setView(nav.dataset.view);if(nav.dataset.date){state.selected=nav.dataset.date;state.month=parseDate(state.selected);render()}return}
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
   if(kind==="open-lesson"||kind==="complete"||kind==="edit"||kind==="leave-request"){openLessonPopup(id);if(kind==="complete"&&state.role==="teacher"&&state.activeLesson===id)setLessonEditorMode(true);return}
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
   if(kind==="accept-invite"||kind==="accept-student-invite"){
    const role=kind==="accept-invite"?"parent":"student";
    if(state.mode==="demo"){
     if(role==="parent")await acceptInvite(id);else await acceptStudentInvite(id);
    }else if(role===state.role&&unlinkedInvites().some(i=>i.id===id&&i.role===role)){
     sessionStorage.setItem(joinKey,JSON.stringify({role,id,at:Date.now()}));
     nextInvite();
    }
   }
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
 $("#lesson-actual-hours").addEventListener("input",()=>{state.actualHoursManual=true;previewLessonFee()});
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
 $("#direct-receipt").onclick=()=>openPeriodModal(null,null,null,true);
 $("#batch-action").onclick=()=>openPeriodModal();
 $("#period-form").addEventListener("submit",submitPeriod);
 $("#receipt-form").addEventListener("submit",submitReceipt);
 for(const id of ["period-student","period-start","period-end"]){
  $("#"+id).addEventListener("change",()=>{
   if(id==="period-student")$("#period-note").value="";
   renderPeriodPreview(true);
  });
 }
 $("#period-paid-amount").addEventListener("input",()=>{
  const r=periodFormRows(),value=amount($("#period-paid-amount").value);
  $("#period-submit").disabled=!r.valid||r.total<=0||!Number.isFinite(value)||value<=0||value>r.total+0.005;
 });
 $("#jump-today").onclick=()=>{state.month=new Date(tick().getFullYear(),tick().getMonth(),1);state.selected=dateKey(tick());render();applyPreviewReadOnlyControls()};
 for(const event of ["input","change"])$("#record-form").addEventListener(event,previewRecord);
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
  if(!state.editing)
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
 document.addEventListener("submit",e=>{if(e.target.id==="invite-form")saveInvite(e);if(e.target.id==="student-invite-form")saveStudentInvite(e);if(e.target.id==="v4-parent-request-form")void v4ConnectionUI.handleSubmit(e);if(e.target.id==="v4-account-contact-form")void v4ContactsUI.handleSubmit(e);if(["v5-team-project-form","v5-team-invite-form","v5-team-assign-form","v5-team-transfer-form"].includes(e.target.id))void v5TeamUI.handleSubmit(e);if(["v5-learning-student-form","v5-learning-enroll-form","v5-learning-lesson-form"].includes(e.target.id)||e.target?.dataset?.v5LearningEditStudent||e.target?.dataset?.v5LearningEditLesson)void v5LearningUI.handleSubmit(e);if(e.target.id==="v5-team-student-invite-form")void v5TeamStudentAuthUI.handleSubmit(e);if(["v5-payment-report-form","v5-advance-report-form","v56-family-bridge-form"].includes(e.target.id))void v5BillingUI.handleSubmit(e)});
 $("#invite-edit-form").addEventListener("submit",submitInviteEdit);
 $("#space-toggle").onclick=()=>{
  if(!isTeamWorkspace())return setWorkspaceMode("team");
  setWorkspaceMode("personal");setView("home");
 };
 $("#start-practice").onclick=practiceLesson;
 $("#workspace-start").onclick=()=>showWorkspaceForm($("#start-fields").hidden);
 $("#workspace-name").oninput=()=>$("#space-error").textContent="";
 $("#workspace-name").onkeydown=ev=>{
  if(ev.key==="Enter"&&!ev.isComposing){ev.preventDefault();(myWorkspace()?$("#workspace-rename"):$("#workspace-create")).click()}
 };
 $("#workspace-create").onclick=()=>saveMyWorkspace(false);
 $("#workspace-rename").onclick=()=>saveMyWorkspace(true);
 $("#parent-teacher-select").onchange=()=>{
  state.parentTeacherFilter=$("#parent-teacher-select").value;
  if(state.childFocus&&!visibleStudents().length)state.childFocus="";
  render();
  void loadSharedCourseHistory().then(()=>{if(state.role==="parent"&&authPhase==="ready")renderRecentChanges()});
 };
 $("#profile-button").onclick=()=>activeUser?(isTeamWorkspace()?setTeamSection("settings"):setView("settings")):showModal("account-modal");
 $("#account-action").onclick=()=>activeUser?(isTeamWorkspace()?setTeamSection("settings"):setView("settings")):showModal("account-modal");
 $("#google-login").onclick=googleLogin;
 $("#email-login-form").addEventListener("submit",emailPasswordLogin);
 $("#email-mode").addEventListener("click",()=>{
  if(!emailLoginBusy&&canRegister(window.V4_BACKEND)){
   emailMode(!emailRegistering);
   $("#email-login-email").focus();
  }
 });
 window.V4_CONFIG_READY?.then(config=>{
  $("#email-mode").hidden=!canRegister(config);
  prepareEmailChallenge(config);
 });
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
function moveMonth(offset){state.month=new Date(state.month.getFullYear(),state.month.getMonth()+offset,1);state.selected=dateKey(state.month);render();applyPreviewReadOnlyControls()}
function main(){
 if(document.getElementById?.("join-review")){
  captureAttendance();captureJoin();
  window.addEventListener("hashchange",()=>{if(location.hash.startsWith("#attend-")){captureAttendance();nextInvite()}});
  window.addEventListener("hashchange",()=>{if(location.hash.startsWith("#join-")){captureJoin();nextInvite()}});
  $("#last-slot").onclick=openLastSlot;
  for(const b of document.querySelectorAll("[data-mins]"))b.onclick=()=>{setMinutes(Number(b.dataset.mins));previewRecord()};
  document.addEventListener("click",e=>{
   const b=e.target.closest("[data-resend]");
   if(!b)return;
   const role=b.dataset.resend;
   deliverInvite(role,inviteRows(role).find(i=>i.id===b.dataset.invitation));
  });
 }
 let lastCheck=Date.now();
 document.addEventListener("visibilitychange",()=>{
  if(document.hidden||Date.now()-lastCheck<30000||!activeUser||authPhase!=="ready")return;
  lastCheck=Date.now();
  void loadTeaching();
  void v5TeamStudentAuthUI.refresh();
 });
 state.mode="live";localStorage.setItem(MODE_STORAGE,"live");
 registerHistoryGuards();
 for(const k of LIVE_FIELDS)state[k]=[];
 bindHelp();bindEvents();render();
 showModal("account-modal");
 window.addEventListener("private-trials",e=>startPrivateTrials(e.detail||""));
 window.addEventListener("hashchange",captureTrialLink);
 initializeLive().then(()=>{
  if(location.hash.startsWith("#trial-"))return captureTrialLink();
  const studio=new URLSearchParams(location.search).get("studio");
  if(/^[a-z][a-z0-9-]{2,39}$/.test(studio||"")){
   void import("./teacher-pages.js").then(async m=>m.teamBrandPublic(await sharedPageClient(),studio)).catch(()=>toast("暫時無法讀取團隊介紹"));
   return;
  }
  const handle=new URLSearchParams(location.search).get("teacher");
  if(/^[a-z][a-z0-9-]{2,39}$/.test(handle||""))void launchPages(false,handle);
 });
}

function visibleVisits(rows,focusId=null){
 const allowed=visibleFamilyRows(rows);
 return focusId?allowed.filter(r=>r.id===focusId):allowed;
}
function visitEvents(rows,role){
 return visibleVisits(rows).filter(r=>r.rev&&(role==='teacher'?r.decision!=='待確認':true))
  .sort((a,b)=>String(b.changed||b.day).localeCompare(String(a.changed||a.day)));
}
function visitTitle(r,role){
 if(r.decision==='待確認')return role==='student'&&r.guardian?'等待家長確認':'請確認上課約定';
 return '上課約定 · '+r.decision;
}
let visitPoll=0,visitRequest=0;
function checkVisits(){
 const notice=document.getElementById('visit-notice');
 if(!notice)return;
 const uid=activeUser?.id,role=state.role,request=++visitRequest;
 clearTimeout(visitPoll);notice.hidden=true;
 if(!uid||authPhase!=='ready'||state.mode!=='live'||!['parent','student','teacher'].includes(role)||isTeamWorkspace())return;
 const current=()=>request===visitRequest&&uid===activeUser?.id&&role===state.role;
 async function poll(){
  if(!current())return;
  try{
   if(document.hidden)return;
   const {data,error}=await client.rpc('visit_agreement',{persona:role});
   if(!current()||error||!Array.isArray(data))return;
   const events=visitEvents(data,role).filter(r=>{
    try{return localStorage.getItem('visit:'+uid+':'+role+':'+r.id)!==(r.changed||r.rev)}catch{return true}
   });
   notice.hidden=!events.length;
   if(events.length){
    notice.textContent=(role==='parent'?events[0].name+' · ':'')+visitTitle(events[0],role)+'　·　'+events.length+' 筆更新 →';
    notice.onclick=()=>{if(current())visitDesk(false,events[0].id)};
   }
  }catch{}finally{if(current())visitPoll=setTimeout(poll,60000)}
 }
 void poll();
}
// The invitation is a local message draft, separate from private trial records.
// Only controlled choices and parsed times may enter the shared text.
const trialSubjects=['國文','英文','數學','理化','物理','化學','生物','地球科學','自然','社會','歷史','地理','公民','程式設計','日文','韓文','華語','音樂','美術','運動','全科','作業輔導','其他科目'];
const trialMinutes=[30,45,60,75,90,120,150,180];
const trialAreas={
 '臺北市':'中正區 大同區 中山區 松山區 大安區 萬華區 信義區 士林區 北投區 內湖區 南港區 文山區',
 '新北市':'板橋區 三重區 中和區 永和區 新莊區 新店區 土城區 蘆洲區 樹林區 汐止區 三峽區 淡水區 瑞芳區 五股區 泰山區 林口區 深坑區 石碇區 坪林區 三芝區 石門區 八里區 平溪區 雙溪區 貢寮區 金山區 萬里區 烏來區 鶯歌區',
 '基隆市':'仁愛區 信義區 中正區 中山區 安樂區 暖暖區 七堵區',
 '桃園市':'桃園區 中壢區 平鎮區 八德區 楊梅區 蘆竹區 大溪區 龍潭區 龜山區 大園區 觀音區 新屋區 復興區',
 '新竹市':'東區 北區 香山區',
 '新竹縣':'竹北市 竹東鎮 新埔鎮 關西鎮 湖口鄉 新豐鄉 芎林鄉 橫山鄉 北埔鄉 寶山鄉 峨眉鄉 尖石鄉 五峰鄉',
 '苗栗縣':'苗栗市 頭份市 竹南鎮 後龍鎮 通霄鎮 苑裡鎮 卓蘭鎮 大湖鄉 公館鄉 銅鑼鄉 南庄鄉 頭屋鄉 三義鄉 西湖鄉 造橋鄉 三灣鄉 獅潭鄉 泰安鄉',
 '臺中市':'中區 東區 南區 西區 北區 西屯區 南屯區 北屯區 豐原區 大里區 太平區 清水區 沙鹿區 大甲區 東勢區 梧棲區 烏日區 神岡區 大肚區 大雅區 后里區 霧峰區 潭子區 龍井區 外埔區 和平區 石岡區 大安區 新社區',
 '彰化縣':'彰化市 員林市 和美鎮 鹿港鎮 溪湖鎮 二林鎮 田中鎮 北斗鎮 花壇鄉 芬園鄉 大村鄉 永靖鄉 伸港鄉 線西鄉 福興鄉 秀水鄉 埔心鄉 埔鹽鄉 大城鄉 芳苑鄉 竹塘鄉 社頭鄉 二水鄉 田尾鄉 埤頭鄉 溪州鄉',
 '南投縣':'南投市 埔里鎮 草屯鎮 竹山鎮 集集鎮 名間鄉 鹿谷鄉 中寮鄉 魚池鄉 國姓鄉 水里鄉 信義鄉 仁愛鄉',
 '雲林縣':'斗六市 斗南鎮 虎尾鎮 西螺鎮 土庫鎮 北港鎮 古坑鄉 大埤鄉 莿桐鄉 林內鄉 二崙鄉 崙背鄉 麥寮鄉 東勢鄉 褒忠鄉 臺西鄉 元長鄉 四湖鄉 口湖鄉 水林鄉',
 '嘉義市':'東區 西區',
 '嘉義縣':'太保市 朴子市 布袋鎮 大林鎮 民雄鄉 溪口鄉 新港鄉 六腳鄉 東石鄉 義竹鄉 鹿草鄉 水上鄉 中埔鄉 竹崎鄉 梅山鄉 番路鄉 大埔鄉 阿里山鄉',
 '臺南市':'中西區 東區 南區 北區 安平區 安南區 永康區 歸仁區 新化區 左鎮區 玉井區 楠西區 南化區 仁德區 關廟區 龍崎區 官田區 麻豆區 佳里區 西港區 七股區 將軍區 學甲區 北門區 新營區 後壁區 白河區 東山區 六甲區 下營區 柳營區 鹽水區 善化區 大內區 山上區 新市區 安定區',
 '高雄市':'鹽埕區 鼓山區 左營區 楠梓區 三民區 新興區 前金區 苓雅區 前鎮區 旗津區 小港區 鳳山區 林園區 大寮區 大樹區 大社區 仁武區 鳥松區 岡山區 橋頭區 燕巢區 田寮區 阿蓮區 路竹區 湖內區 茄萣區 永安區 彌陀區 梓官區 旗山區 美濃區 六龜區 甲仙區 杉林區 內門區 茂林區 桃源區 那瑪夏區',
 '屏東縣':'屏東市 潮州鎮 東港鎮 恆春鎮 萬丹鄉 長治鄉 麟洛鄉 九如鄉 里港鄉 鹽埔鄉 高樹鄉 萬巒鄉 內埔鄉 竹田鄉 新埤鄉 枋寮鄉 新園鄉 崁頂鄉 林邊鄉 南州鄉 佳冬鄉 琉球鄉 車城鄉 滿州鄉 枋山鄉 三地門鄉 霧臺鄉 瑪家鄉 泰武鄉 來義鄉 春日鄉 獅子鄉 牡丹鄉',
 '宜蘭縣':'宜蘭市 羅東鎮 蘇澳鎮 頭城鎮 礁溪鄉 壯圍鄉 員山鄉 冬山鄉 五結鄉 三星鄉 大同鄉 南澳鄉',
 '花蓮縣':'花蓮市 鳳林鎮 玉里鎮 新城鄉 吉安鄉 壽豐鄉 光復鄉 豐濱鄉 瑞穗鄉 富里鄉 秀林鄉 萬榮鄉 卓溪鄉',
 '臺東縣':'臺東市 成功鎮 關山鎮 卑南鄉 鹿野鄉 池上鄉 東河鄉 長濱鄉 太麻里鄉 大武鄉 綠島鄉 海端鄉 延平鄉 金峰鄉 達仁鄉 蘭嶼鄉',
 '澎湖縣':'馬公市 湖西鄉 白沙鄉 西嶼鄉 望安鄉 七美鄉',
 '金門縣':'金城鎮 金沙鎮 金湖鎮 金寧鄉 烈嶼鄉 烏坵鄉',
 '連江縣':'南竿鄉 北竿鄉 莒光鄉 東引鄉'
};
function trialInviteText({subject,minutes,city,area,slots},now=Date.now()){
 if(!trialSubjects.includes(subject)||!trialMinutes.includes(minutes))throw Error('請選擇科目與試教長度。');
 if(!Object.hasOwn(trialAreas,city)||!trialAreas[city].split(' ').includes(area))throw Error('請選擇試教縣市和行政區。');
 if(!Array.isArray(slots)||!slots.length||slots.length>3)throw Error('請提供 1 到 3 個可試教的時間。');
 const starts=[],periods=[];
 for(const slot of slots){
  const start=Date.parse(slot+':00+08:00');
  const local=ms=>new Date(ms+28800000).toISOString();
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(slot)||!Number.isFinite(start)||local(start).slice(0,16)!==slot||start<=now)
   throw Error('請為時段 '+(starts.length+1)+' 選擇未來的日期與時間。');
  const finish=local(start+minutes*60000);
  if(finish.slice(0,10)!==slot.slice(0,10))throw Error('試教請在同一天內結束。');
  if(starts.some(t=>Math.abs(start-t)<minutes*60000))throw Error('時段重疊了，請調整或移除其中一個。');
  starts.push(start);
  const weekday='日一二三四五六'[new Date(start+28800000).getUTCDay()];
  periods.push(starts.length+'. '+slot.slice(0,10).replaceAll('-','/')+'（週'+weekday+'）'+slot.slice(11)+'–'+finish.slice(11,16));
 }
 return ['您好！想和您約一堂'+subject+'試教，方便嗎？',
  '實體上課 · '+city+area+' · '+minutes+' 分鐘','可選時段（台灣時間）',...periods,
  '請回覆方便的時段，或告訴我其他合適的時間。等我回覆確認後才算約好，確切地點再私下討論。'].join('\n');
}
function trialInviteEditor(parent,node,valid){
 const box=node(parent,'details');box.className='trial-compose';
 node(box,'summary','邀約試教 · 複製訊息給對方');
 node(box,'p','挑 1 到 3 個方便的時間，複製給家長或學生。請先核對課表，這裡不會保留時段。');
 function dropdown(parent,title,values,placeholder){
  const field=node(node(parent,'label',title),'select');
  if(placeholder)field.add(new Option(placeholder,''));
  for(const value of values)field.add(new Option(value,value));
  return field;
 }
 const grid=node(box,'div');grid.className='trial-grid';
 const subject=dropdown(grid,'試教科目',trialSubjects,'選擇科目');
 const minutes=dropdown(grid,'時長（分鐘）',trialMinutes);minutes.value='60';
 const city=dropdown(grid,'實體試教縣市',Object.keys(trialAreas),'選擇縣市');
 const area=dropdown(grid,'行政區',[],'先選縣市');area.disabled=true;
 city.oninput=()=>{
  area.disabled=!city.value;
  area.replaceChildren(new Option(city.value?'選擇行政區':'先選縣市',''));
  if(city.value)for(const option of trialAreas[city.value].split(' '))area.add(new Option(option,option));
 };
 const times=node(box,'div'),fields=[];
 const plus=node(box,'button','＋ 加一個時段');plus.type='button';plus.className='trial-add';
 const preview=node(node(box,'label','邀約預覽'),'textarea');
 preview.readOnly=true;preview.rows=7;preview.placeholder='選好地點和時間後，這裡會顯示要傳給對方的訊息。';
 const hint=node(box,'p');hint.setAttribute('role','status');
 const copy=node(box,'button','複製試教邀約');copy.type='button';copy.className='trial-copy';
 node(box,'small','只會複製文字。請自行貼到原本的對話或信件，關閉後不保留這份邀約。');
 function update(){
  copy.disabled=true;
  try{
   preview.value=trialInviteText({subject:subject.value,minutes:Number(minutes.value),city:city.value,area:area.value,slots:fields.map(f=>f.value)});
   hint.textContent='請核對以上時間，等雙方確認後再記為「已約試教」。';
   copy.disabled=false;
  }catch(error){preview.value='';hint.textContent=error.message}
 }
 function addSlot(){
  if(fields.length>=3)return;
  const row=node(times,'div');row.className='trial-slot';
  const input=node(node(row,'label','時段 '+(fields.length+1)+'（台灣時間）'),'input');
  input.type='datetime-local';
  fields.push(input);
  if(fields.length>1){
   const remove=node(row,'button','移除');remove.type='button';remove.className='trial-remove';
   remove.setAttribute('aria-label','移除時段 '+fields.length);
   remove.onclick=()=>{
    row.remove();fields.splice(fields.indexOf(input),1);
    fields.forEach((field,i)=>{
     field.parentNode.firstChild.textContent='時段 '+(i+1)+'（台灣時間）';
     field.parentNode.nextElementSibling?.setAttribute('aria-label','移除時段 '+(i+1));
    });
    plus.hidden=false;update();plus.focus();
   };
  }
  plus.hidden=fields.length===3;update();
  if(fields.length>1)input.focus();
 }
 plus.onclick=addSlot;
 box.oninput=update;
 copy.onclick=async()=>{
  if(!valid())return;
  update();
  if(copy.disabled)return;
  const message=preview.value;
  try{
   await navigator.clipboard.writeText(message);
   if(valid()&&message===preview.value)hint.textContent='已複製，尚未送出。請貼到與對方的對話中。';
  }catch{
   if(!valid()||message!==preview.value)return;
   preview.focus();preview.select();hint.textContent='無法自動複製，請長按或按 Ctrl+C 複製預覽文字。';
  }
 };
 addSlot();
}
function visitDesk(trials,focusId=null){
 const d=document.querySelector('#connect-now'),persona=state.role,uid=activeUser?.id;
 const child=state.childFocus,teacher=state.parentTeacherFilter;
 if(!uid||d.open)return;
 const title=trials?'詢問與試教':'上課約定';
 d.setAttribute('aria-label',title);
 d.innerHTML='<section class="travel"><button class="connect-close">關閉</button><small>實體家教 ／ '+title+'</small><h2></h2><p></p><div role="status"></div><div class="visit-list"></div></section>';
 d.querySelector('button').onclick=()=>d.close();
 d.querySelector('h2').textContent=trials?'試教聯絡簿':'確認地區與交通費';
 d.querySelector('p').textContent=trials?'先私下約好時間，再記錄進度。只有你看得到這份筆記，儲存不會通知對方或加入課表。':'未來 180 天的單堂預排課。改課後請重新約定。有連結家長時由家長確認。老師可在同意後選擇納入交通費，完成上課才計入應收，不會自動扣款。';
 const list=d.querySelector('.visit-list'),status=d.querySelector('[role=status]');
 const valid=()=>d.open&&d.contains(list)&&persona===state.role&&uid===activeUser?.id&&
  (persona!=='parent'||child===state.childFocus&&teacher===state.parentTeacherFilter);
 const node=(parent,tag,text='')=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n};
 if(trials){
  const panel=d.querySelector('section');
  panel.classList.add('trial-desk');
  const head=node(panel,'div');head.className='trial-head';
  head.append(d.querySelector('.connect-close'),d.querySelector('small'),d.querySelector('h2'));
  panel.prepend(head);
  trialInviteEditor(panel,node,valid);
  panel.append(status,list);
  node(panel,'small','最多保留 100 筆私人紀錄。試教不占學生名額，轉正式後使用 1 個名額。');
  d.onclose=()=>{if(!d.open&&d.contains(panel))panel.remove()};
 }
 let busy=false;
 async function load(args={}){
  if(!valid()||busy)return;
  busy=true;status.textContent='正在同步…';
  try{
   const {data:rows,error}=await client.rpc(trials?'private_trials':'visit_agreement',trials?args:{persona,...args});
   if(!valid())return;
   if(error||!Array.isArray(rows))throw Error();
   const data=trials?rows:visibleVisits(rows,focusId);
   list.replaceChildren();
   status.textContent=data.length?data.length+' 筆'+(args.lid||args.stage?' · 已更新':''):trials?'還沒有詢問紀錄':focusId?'目前範圍找不到這堂課的約定，請關閉後再確認課表。':'目前沒有待處理的單堂課';
   if(trials)data.unshift({});
   else{
    for(const r of visitEvents(data,persona)){
     try{localStorage.setItem('visit:'+uid+':'+persona+':'+r.id,r.changed||r.rev)}catch{}
    }
    checkVisits();
    if(['納入','撤銷'].includes(args.answer)){
     await refreshLive();if(!valid())return;
     render();
    }
   }
   for(const r of data){
    const card=node(list,'article');card.className='travel-result';
    const teacherLabel=persona==='parent'?workspaceTitle(visibleStudents().find(s=>s.id===r.student_id)?.teacher_id):'';
    node(card,'strong',trials?r.label||'新增詢問':[r.day,r.time,r.name,r.subject,teacherLabel].filter(Boolean).join(' · '));
    if(r.accepted&&r.decision!=='同意'&&!(persona==='student'&&r.guardian))node(card,'p','仍生效的約定 ／ '+[r.accepted.mode,r.accepted.area,'另收 NT$'+r.accepted.extra].filter(Boolean).join(' ／ '));
    if(!trials&&r.rev){
     const label=persona==='student'?'':r.decision==='待確認'?'新提案':'本次約定';
     node(card,'p',[label,r.mode,r.area,persona==='student'&&r.guardian?'':'另收 NT$'+r.extra,r.decision].filter(Boolean).join(' ／ '));
     if(persona==='parent'&&r.decision==='待確認')node(card,'small','同意只確認上課安排與交通費，不會自動扣款。');
    }
    if(r.fee>0&&persona!=='student')node(card,'p','已選擇納入 NT$'+r.fee+'，完成上課後列入應收。');
    if(!trials&&persona==='teacher'&&r.decision==='同意'&&r.extra>0){
     const answer=r.fee?'撤銷':'納入';
     const choice=node(card,'button',r.fee?'撤銷交通費':'納入交通費 NT$'+r.extra);
     choice.type='button';choice.className='visit-choice';
     choice.onclick=()=>load({lid:r.id,rev:r.rev,answer});
     if(r.fee){node(card,'small','變更提案前請先撤銷交通費。');continue}
    }
    if(trials&&r.stage==='已轉正式'){
     node(card,'p',r.converted?'已轉正式 · 不會重複建立學生':'先前手動標記為已轉正式');
     if(r.converted&&visibleStudents().some(x=>x.id===r.converted&&!x.is_archived)){
      node(card,'button','管理學生與邀請').onclick=()=>{d.close();openStudentManager(r.converted)};
     }
     continue;
    }
    if(!trials&&persona!=='teacher'){
     if(r.decision==='待確認'){
      if(persona==='student'&&r.guardian)node(card,'p','等待家長確認');
      else for(const answer of ['同意','需調整'])node(card,'button',answer).onclick=()=>load({lid:r.id,rev:r.rev,answer});
     }
     continue;
    }
    const f=node(card,'form');
    function field(name,type,value,options,parent=f){
     const control=node(node(parent,'label',name),options?'select':'input');
     if(options)for(const opt of options)control.add(new Option(opt,opt));
     else control.type=type;
     control.value=value??'';
     return control;
    }
    if(trials){
     const label=r.id?null:field('學生暱稱（只有你看得到）','text','');
     if(label){label.maxLength=32;label.required=true;label.placeholder='例如：小安・國二數學';label.autocomplete='off'}
     const date=field('試教日期','date',r.day);
     const phase=field('私人進度','',r.stage||'詢問',['詢問','已約試教','試教完成','未合作']);
     const guide=node(f,'small');guide.className='trial-next';
     phase.onchange=()=>{
      guide.textContent=({
       '詢問':'還沒約好？用上方的邀約訊息，等對方回覆後再確認時間。',
       '已約試教':'請填入雙方確認的日期。確切時間與地點請在原本的對話中確認。',
       '試教完成':'決定合作後，請轉為正式學生，再分別邀請學生與家長。',
       '未合作':'只保留這筆私人紀錄，不會建立學生。'
      })[phase.value];
     };
     phase.onchange();
     if(r.id){
      if(r.stage!=='未合作'){
       const more=node(card,'details');node(more,'summary','轉為正式學生');
       node(more,'p','請核對學生姓名，這個名字會顯示在課程與邀請中。轉正式後再分別邀請學生與家長。');
       const enroll=node(more,'form');
       const name=field('學生姓名','text',r.label,null,enroll),course=field('授課科目','text','',null,enroll),rate=field('正式鐘點費（元）','number','',null,enroll);
       name.required=course.required=rate.required=true;name.maxLength=32;course.maxLength=60;
       rate.min=0;rate.step='0.01';rate.max=100000;
       const submit=node(enroll,'button','確認轉正式');submit.className='primary-button';
       const hint=node(more,'p');hint.setAttribute('role','status');
       enroll.onsubmit=async ev=>{
        ev.preventDefault();if(!valid()||busy)return;
        if(!name.value.trim()||!course.value.trim()){hint.textContent='請輸入姓名和科目。';return}
        busy=true;submit.disabled=true;let created=false;
        try{
         const {data:id,error}=await client.rpc('convert_trial',{item:r.id,student_name:name.value.trim(),course:course.value.trim(),rate:Number(rate.value)});
         if(error||!id)throw error||Error();
         created=true;if(!valid())return;
         await refreshLive();if(!valid())return;
         render();void v5PlanUI.refresh();
         busy=false;await load();status.textContent='已建立正式學生，可繼續邀請或排課。';
        }catch(error){
         if(valid())hint.textContent=created?'已轉正式，請重新整理學生名單。':/duplicate name/.test(error?.message)?'已有同名學生，請先確認名單。':/名額|quota|上限|限制/.test(error?.message)?'學生名額已滿，請先至學生管理查看。':'轉換未確認，請重新開啟紀錄核對。';
        }finally{busy=false;submit.disabled=false}
       };
      }
      const remove=node(f,'button','移除紀錄');remove.type='button';
      remove.onclick=()=>{if(confirm('只移除此筆試教紀錄？'))load({item:r.id,stage:'移除'})};
     }
     f.onsubmit=e=>{
      e.preventDefault();
      if(label&&!label.value.trim()){status.textContent='請填寫方便自己辨認的學生暱稱。';label.focus();return}
      load({item:r.id||null,label:label?.value.trim()||null,stage:phase.value,trial_day:date.value||null});
     };
    }else{
     const mode=field('方式','',r.mode||'到府',['到府','老師教室','約定場所','遠距自理']);
     const area=field('行政區（勿填門牌）','text',r.area);area.maxLength=16;
     const extra=field('另收交通費（元）','number',r.extra||0);extra.required=true;extra.min=0;extra.max=10000;
     mode.onchange=()=>{area.disabled=extra.disabled=mode.value==='遠距自理'};mode.onchange();
     f.onsubmit=e=>{e.preventDefault();if(!r.rev||confirm('送出新提案？對方同意前，原先確認的約定仍有效。'))load({lid:r.id,rev:r.rev,proposal:{mode:mode.value,area:area.disabled?'':area.value.trim(),extra:extra.disabled?0:Number(extra.value)}})};
    }
    node(f,'button',trials?'儲存私人紀錄':'送出約定').className='primary-button';
   }
  }catch{if(valid())status.textContent='無法同步，請核對內容及名額，關閉後重新開啟以確認最新狀態。'}
  finally{busy=false}
 }
 d.showModal();void load();
}
function travelPlanner(){
 const d=document.querySelector('#connect-now');
 if(d.open)return;
 d.setAttribute('aria-label','交通與時薪試算');
 d.innerHTML=`<section class="travel"><button type="button" class="connect-close">關閉</button>
 <small>實體家教 ／ 行程規劃</small><h2>這堂課來得及嗎？</h2>
 <form><label>上課方式<select name="mode"><option>到府</option><option>老師教室</option><option>約定場所</option><option>遠距自理</option></select></label>
 <label>開始時間<input required type="time" name="start" value="19:00"></label>
 <label>日期<input required type="date" name="day"></label>
 <label>上課分鐘<input required name="duration" type="number" min="1" max="960" value="90"></label>
 <label>鐘點費（元）<input required name="rate" type="number" min="0" max="100000" value="700"></label>
 <label>另收交通費（元）<input required name="extra" type="number" min="0" max="10000" value="100"></label>
 <label>交通支出（元）<input required name="cost" type="number" min="0" max="10000" value="0"></label>
 <label>前後各預留（分）<input required name="buffer" type="number" min="0" max="180" value="30"></label></form>
 <div class="travel-result" role="status"></div><p>只比對目前畫面已載入的預排課，請再核對其他行程。試算不寫入課表或帳務。遠距聯絡方式由雙方私下約定。</p></section>`;
 d.querySelector('button').onclick=()=>d.close();
 const f=d.querySelector('form'),e=f.elements,out=d.querySelector('.travel-result');
 e.day.value=new Date(Date.now()+28800000).toISOString().slice(0,10);
 f.onsubmit=ev=>ev.preventDefault();
 function recalc(){
  for(const k of ['extra','cost','buffer'])e[k].disabled=e.mode.selectedIndex===3;
  if(!f.checkValidity()){out.textContent='請確認欄位與數值範圍。';return}
  const num=k=>e[k].disabled?0:Number(e[k].value);
  const stamp=(day,time)=>Date.parse(day+'T'+time.slice(0,5)+':00+08:00');
  const start=stamp(e.day.value,e.start.value),end=start+num('duration')*60000;
  const total=Math.round(num('rate')*num('duration')/60)+num('extra'),gap=num('buffer')*60000;
  const hourly=Math.round((total-num('cost'))*60/(num('duration')+2*num('buffer')));
  const clashes=visibleLessons().filter(l=>l.type==='planned'&&l.start_time&&l.end_time&&stamp(l.lesson_date,l.start_time)<end+gap&&stamp(l.end_date||l.lesson_date,l.end_time)>start-gap);
  out.textContent='每堂 NT$'+total+'　·　有效時薪 NT$'+hourly+'\n'+(clashes.length?'有 '+clashes.length+' 堂可能衝突，請調整時間。':'載入的預排課未發現衝突');
  out.classList.toggle('warn',clashes.length>0);
 }
 f.oninput=recalc;recalc();d.showModal();
}

function bindHelp(){
for(const box of document.querySelectorAll('.local-help')){
 const q=document.createElement('input');q.type='search';q.placeholder='搜尋登入、邀請、改期、名額…';q.setAttribute('aria-label','搜尋自助說明');box.append(q);
 const list=document.createElement('div');box.append(list);
 const items=[
 ['如何分享老師介紹','從個人首頁開啟「教學品牌頁」，先預覽再選公開連結。介紹網址可以被轉傳，請勿填學生資料或住址。加入課程仍須另外接受私人邀請。'],
 ['如何加入團隊或代課','使用受邀信箱登入，切換老師模式接受團隊邀請。加入後請管理者指派專案。授課安排與師資介紹的展示權限分開處理。'],
 ['個人與團隊資料','切換教學空間不會搬移學生或收款紀錄。團隊簡介需另行提供，不會複製個人聯絡方式。'],
 ['帳號登入失敗','請先確認是用 Google 還是 Email 註冊。使用原來的登入方式，並核對 Google 選擇的信箱。'],
 ['沒有收到學生或家長邀請','用受邀的完整信箱登入，到「今天」查看課程邀請。若邀請已過期，請老師核對學生後重發。請勿轉寄邀請。'],
 ['學生名額已滿','在學生管理確認使用中名單。僅封存已停止上課的學生，保留歷史資料，無須刪除帳號。'],
 ['請假、改期與補課','先確認是單堂還是整組固定課。查看課表異動紀錄，等對方確認後再核對新日期和費用。'],
 ['教材權限與作業','切換到老師授權的 Google 帳號。仍無法開啟時，請老師核對原檔共用權限。作業顯示等待掃描時請稍後重新整理，不必重複繳交。'],
 ['交通費與上課約定','首頁開啟「上課約定」。已連結家長時由家長回覆。改課後請老師重新送出，老師可在上課約定選擇納入或撤銷交通費，完成上課才計入應收。'],
 ['試教和招生','老師可到「招生」的「詢問與試教」複製合適的試教時段，貼到原本的對話。雙方確認後再記錄試教。私人暱稱不會傳給對方。系統沒有開放公開媒合，確認合作後可從試教紀錄轉正式，再寄出邀請。'],
 ['實體上課與簽到','提前私下確認地點。課前 15 分鐘起可使用老師提供的簽到碼。過期請老師重新產生，已成功則不用重掃。'],
 ['學費與付款紀錄','學費由老師與家庭直接結算。若金額不符，請核對日期、堂數、費率與收款紀錄，不要重複付款。'],
 ['安全、騷擾或帳號異常','請停止聯絡並保留必要紀錄，勿轉帳或傳送密碼。緊急危險請聯絡當地緊急服務。']
 ];
 function filterHelp(){
  list.replaceChildren();
  for(const [title,body] of items){
   if(!(title+body).toLowerCase().includes(q.value.trim().toLowerCase()))continue;
   const item=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('p');
   s.textContent=title;p.textContent=body;item.append(s,p);list.append(item);
   item.ontoggle=()=>{
    if(item.open)contact.href='mailto:zhichiang@rapid4grad.com?subject='+encodeURIComponent('好好上課｜'+title)+'&body='+encodeURIComponent('使用身分：\n卡住的步驟：\n已試過的方式：\n請勿提供密碼、住址或學生資料。');
   };
  }
  if(!list.childElementCount)list.textContent='沒有相符項目，請換個關鍵字。';
 }
 q.oninput=()=>{contact.href=base;filterHelp()};
 const contact=document.createElement('a');contact.href='mailto:zhichiang@rapid4grad.com?subject='+encodeURIComponent('好好上課｜使用協助');contact.textContent='仍未解決？寄信給客服';box.append(contact);const base=contact.href;filterHelp();
 const tip=document.createElement('p');tip.textContent='請勿附上學生姓名、住址、密碼或付款資料。';box.append(tip);
}
}
main();
