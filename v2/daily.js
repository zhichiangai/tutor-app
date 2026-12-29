import {homeworkSummary} from "./homework.js";
const byId=id=>document.getElementById(id);
const paths={
 home:"M3 11 12 3l9 8v10H3z M9 21v-8h6v8",
 calendar:"M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h1 M14 14h1 M8 17h1",
 "find-teacher":"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M12 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0M6.5 14q3.5-4 7 0",
 learning:"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
 billing:"M5 3h14v18l-4-2-3 2-3-2-4 2z M9 8h6 M9 12h6",
 students:"M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M5 20v-1a7 6 0 0 1 14 0v1z",
 work:"M8 4H4v17h16V4h-4 M8 3h8v4H8z M8 14l3 3 5-6",
 admissions:"M3 9h6l11-5v16L9 15H3z M6 15l2 6h4l-2-6 M9 9v6",
 settings:"M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M12 2v2M12 20v2M2 12h2M20 12h2"
};
const svg=d=>'<svg aria-hidden="true" viewBox="0 0 24 24" class="daily-icon"><path d="'+d+'"/></svg>';
const names={home:"今天",calendar:"課表","find-teacher":"找老師",students:"學生",billing:"收款",admissions:"招生",settings:"設定",
 "student-today":"今天","student-calendar":"課表","student-learning":"我的課","student-work":"作業","student-teachers":"找老師"};
const hints={home:"",calendar:"點選日期查看安排，請假、改期及補課都在這裡。","student-learning":"依老師和科目查看課後回饋與教材。",
 admissions:"從分享介紹、安排試教，到建立正式學生。",students:"",billing:"課費依上課月份統計，付款紀錄另依實際收付日期查詢。"};
export function dailyNavigation(state,identified,team){
 const role=state.role,view=state.view,parent=role==="parent";
 document.body.dataset.daily=identified&&!team?view:"";
 const routes={...names,...(parent?{billing:"課費",students:"孩子"}:{})};
 for(const b of document.querySelectorAll(".side-nav [data-view],.mobile-nav [data-view]")){
  const v=b.dataset.view;
  const key=({"student-today":"home","student-calendar":"calendar","student-learning":"learning","student-work":"work","student-teachers":"find-teacher"})[v]||v;
  if(!paths[key]||b.dataset.daily===routes[v])continue;
  b.dataset.daily=routes[v];
  b.innerHTML=svg(paths[key]);b.append(document.createTextNode(routes[v]));
  b.setAttribute("aria-label",v==="students"&&parent?"我的孩子":routes[v]);
 }
 if(team)for(const b of document.querySelectorAll(".nav-team[data-team-section]")){
  const key=({learning:"calendar",projects:"students",settings:"settings",billing:"billing"})[b.dataset.teamSection];
  if(!paths[key]||b.dataset.daily)continue;
  const label=b.lastChild.textContent.trim();
  b.dataset.daily=label;
  b.innerHTML=svg(paths[key]);b.append(document.createTextNode(label));
 }
 const settings=byId("account-action");
 settings.setAttribute("aria-current",(team?state.teamSection==="settings":view==="settings")?"page":"false");
 if(!settings.querySelector("svg"))settings.innerHTML=svg(paths.settings);
 // Move the existing forms as a unit. A role switch must not leave a second copy of an invite.
 const holder=byId(parent?"family-connections":"class-connections");
 for(const id of ["v4-connection-card","v4-account-contact-card"]){
  const form=byId(id);
  if(holder&&form&&form.parentNode!==holder)holder.append(form);
 }
 if(!identified||team)return;
 if(role==="teacher"||parent)for(const nav of document.querySelectorAll(".side-nav,.mobile-nav")){
  const students=nav.querySelector('[data-view="students"]'),billing=nav.querySelector('[data-view="billing"]');
  if(!students||!billing)continue;
  if(students.nextElementSibling!==billing)nav.insertBefore(students,billing);
 }
 const page=byId("greeting-title");
 const title={home:parent?"孩子的上課安排":"今天的行程",admissions:"招生與試教","find-teacher":"找老師",calendar:"我的課表",
 "student-today":"今天的學習","student-teachers":"找老師","student-learning":"我的課","student-work":"我的作業"};
 page.textContent=title[view]||byId("breadcrumb-name").textContent;
 byId("greeting-copy").textContent=hints[view]||"";
 if(view==="find-teacher"||view==="student-teachers"){
  byId("greeting-copy").textContent="已經認識老師？用私人邀請連結課程。";
 }
}
export function courseChoices(courses,selected,choose,team=false){
 const root=byId("current-teachers");
 root.replaceChildren();
 if(!courses.length)return;
 const multiple=courses.length>1||team||!!selected;
 const list=multiple?[{id:"",subject:"全部課程"},...courses]:courses;
 for(const [i,course] of list.entries()){
  const item=document.createElement(multiple?"button":"article");
  if(multiple){
   item.type="button";
   item.setAttribute("aria-pressed",String(course.id===(selected||"")));
   item.onclick=()=>{choose(course.id);root.children[i]?.focus({preventScroll:true})};
  }
  const icon=document.createElement("span");
  icon.innerHTML=svg(course.id?paths.learning:paths.students);
  const info=document.createElement("div"),title=document.createElement("strong"),sub=document.createElement("small");
  title.textContent=course.subject||"家教課程";
  sub.textContent=course.id?[course.teacher_name||course.workspace_name||"授課老師",course.name].filter(Boolean).join(" · "):team?"個人家教與團隊":courses.length+" 門個人家教課";
  info.append(title,sub);
  item.append(icon,info);
  root.append(item);
 }
}
export function dailyFamily(state,people,change,teacherName){
 const root=byId("daily-children");
 root.replaceChildren();root.hidden=true;
 if(state.role!=="parent"||state.view==="settings"||state.mode!=="live"||!document.body.dataset.daily)return;
 const current=state.childFocus||"";
 const missing=!!current&&!people.some(p=>p.id===current);
 if(!people.length&&!missing)return;
 root.hidden=false;
 const label=document.createElement("label");
 label.htmlFor="daily-child-select";label.textContent=missing?"請重新選擇孩子":"查看範圍";
 const select=document.createElement("select");
 select.id=label.htmlFor;select.setAttribute("aria-label","選擇孩子");
 select.add(new Option("全部孩子（"+people.length+"）",""));
 if(missing){
  const stale=new Option("連結已變更，請重新選擇",current);stale.disabled=true;select.add(stale);
 }
 for(const p of people){
  const title=[p.name,p.subject,teacherName(p.teacher_id)].filter(Boolean).join(" · ");
  select.add(new Option(title,p.id));
 }
 select.value=current;
 select.onchange=()=>{change(select.value);byId("daily-child-select")?.focus({preventScroll:true})};
 root.append(label,select);
}
let active=null,epoch=0;
function workCount(n=0){
 for(const b of document.querySelectorAll('nav [data-view="student-work"]')){
  if(n>0){
   b.dataset.pending=n>99?"99+":String(n);
   b.setAttribute("aria-description",n+" 份待交作業");
  }else{
   delete b.dataset.pending;b.removeAttribute("aria-description");
  }
 }
}
const ids=["daily-work","teacher-assignments","student-workbook"];
function resetWork(){
 ++epoch;
 for(const id of ids){const root=byId(id);root.replaceChildren();root.hidden=true}
 active=null;
}
export function clearDaily(){
 resetWork();workCount();
 for(const id of ["daily-children","current-teachers","admission-options","calendar-requests-list"]){
  byId(id)?.replaceChildren();
 }
}
export function dailyHomework(ctx,force=false){
 const key=ctx&&[ctx.uid,ctx.role,ctx.view,ctx.ready].join("/");
 if(!force&&active?.key===key)return;
 if(!ctx?.ready||ctx.role!=="student"||ctx.uid!==active?.ctx.uid)workCount();
 resetWork();
 if(!ctx)return;
 active={key,ctx};
 const {role,view,ready,openWork,client,setView}=ctx;
 if(role==="student"&&view==="student-work"){
  const zone=byId("student-workbook"),host=document.createElement("div");zone.hidden=false;zone.append(host);
  void openWork(host);return;
 }
 if(!ready||!["home","student-today"].includes(view))return;
 const student=role==="student",ticket=epoch;
 const root=byId(student?"daily-work":"teacher-assignments");
 function show(title,details){
  if(ticket!==epoch)return;
  const b=document.createElement("button"),label=document.createElement("strong"),desc=document.createElement("span");
  b.type="button";label.textContent=title;desc.textContent=details;b.append(label,desc);
  b.onclick=()=>student?setView("student-work"):openWork();
  root.hidden=false;root.replaceChildren(b);
 }
 homeworkSummary(client,role).then(data=>{
  const date=data.next?new Date(data.next.due_at).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}):"";
  if(student&&ticket===epoch)workCount(data.pending);
  if(student)show(data.pending?"待交作業 "+data.pending+" 份":"我的作業",
    data.next?data.next.title+" · "+date+(data.overdue?" 已逾期，可補交":" 前繳交"):
    data.submitted?data.submitted+" 份已繳交，等待老師查看":"目前沒有待交的作業");
  else if(data.submitted)show("待批閱作業",data.submitted+" 份作業等你查看");
 }).catch(()=>{
  if(student&&ticket===epoch)workCount();
  show(student?"我的作業":"作業管理","摘要暫時無法載入，點此再查詢");
 });
}
document.addEventListener("student-work-count",e=>{
 if(active?.ctx.role==="student"&&active.ctx.view==="student-work")workCount(e.detail);
});
document.addEventListener("homework-updated",()=>{
 if(active&&active.ctx.view!=="student-work")dailyHomework(active.ctx,true);
});
document.addEventListener("visibilitychange",()=>{
 if(!document.hidden&&active&&["home","student-today"].includes(active.ctx.view))dailyHomework(active.ctx,true);
});

// Join on both teacher and learner. Family, Team and personal rows can coexist.
export function firstLessonStep({ workspace, students, lessons, schedules, uid }) {
 if (!workspace) return 1;
 const ids=new Set(students.filter(s=>s.teacher_id===uid&&!s.is_archived).map(s=>s.id));
 if (!ids.size) return 2;
 const personal=lessons.some(l=>ids.has(l.student_id)&&l.owner_id===uid&&l.source!=="team"&&["planned","lesson"].includes(l.type))
  ||schedules.some(s=>ids.has(s.student_id)&&s.teacher_id===uid&&!s.cancelled_from);
 return personal?0:3;
}
