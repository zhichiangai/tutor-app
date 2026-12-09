// V3.3 shared course planner smoke/security regressions (no production writes).
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const moduleFns=(path,names)=>new Function(read(path).replace(/^export /gm,"")+"\nreturn {"+names.join(",")+"};")();
const libs={
 ...moduleFns("../v2/scheduling.js",["expandSchedules","isVirtualOccurrence","findTimeConflicts","originalOccurrenceDate","matchesRecurrence"]),
 ...moduleFns("../v2/payment-ledger.js",["lessonAllocation","eligiblePeriodLessons","allocateOldestFirst","amount"]),
 ...moduleFns("../v2/calendar-view.js",["monthAgendaMarkup","monthSummary"]),
 ...moduleFns("../v2/lesson-actual.js",["durationHours","actualDefaults","validateActual","isPaymentLocked"])
};
const source=read("../v2/app.js").replace(/^import .* from "\.\/[^"]+";/gm,"").replace(/\nmain\(\);\s*$/,"");
function harness({onConfirm=()=>true}={}){
 const nodes=new Map(),store=new Map(),shown=[];
 const node=(id)=>{
  if(!nodes.has(id))nodes.set(id,{
   id,value:"",textContent:"",innerHTML:"",style:{},dataset:{},readOnly:false,
   checked:false,disabled:false,open:false,
   classList:{s:new Set(),add(x){this.s.add(x)},remove(x){this.s.delete(x)},
    toggle(x,v){if(v===undefined)v=!this.s.has(x);v?this.s.add(x):this.s.delete(x);return v},
    contains(x){return this.s.has(x)}},
   setAttribute(){},addEventListener(){},showModal(){this.open=true;shown.push(id)},close(){this.open=false}
  });
  return nodes.get(id);
 };
 const document={querySelector:node,querySelectorAll:()=>[],activeElement:null,addEventListener(){}};
 const localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
 const app=new Function("document","localStorage","crypto","confirm","console","setTimeout","FormData","window",...Object.keys(libs),
  source+"\nreturn {state,renderSharedPlanner,sharedCourseStudents,sharedCourseLessons,openSharedCourseForm,submitSharedCourse,"+
  "cancelSharedCourse,setUser(v){activeUser=v},setClient(v){client=v}}")(
  document,localStorage,{randomUUID:()=> "test-id"},onConfirm,console,()=>0,FormData,{},...Object.values(libs));
 return {app,node,shown};
}
test("parent and student have accessible shared planner, single and recurring course actions",()=>{
 const html=read("../v2/index.html");
 for(const id of ["shared-parent-card","shared-student-card","shared-course-modal","shared-course-form","shared-course-date",
  "shared-course-frequency","shared-course-weekdays","shared-course-student"]){
  assert.ok(html.includes('id="'+id+'"'),"Missing "+id);
 }
 const app=read("../v2/app.js");
 for(const action of ["shared-new-lesson","shared-new-schedule","shared-edit-lesson",
  "shared-edit-schedule","shared-cancel-lesson","shared-cancel-future","shared-cancel-all"]){
  assert.ok(app.includes(action),action);
 }
});
test("student uses sanitized personal portal and does not see other student courses",()=>{
 const {app,node}=harness();
 app.state.mode="live";app.state.role="student";
 app.state.month=new Date(2026,10,1);
 app.setUser({id:"student-user",email:"student@test.example"});
 app.state.studentPortal={
  students:[{id:"mine",name:"我是學生",subject:"數學"}],
  lessons:[{id:"own-lesson",student_id:"mine",lesson_date:"2026-11-02",subject:"數學",start_time:"18:00",end_time:"20:00",type:"planned"},
   {id:"not-mine",student_id:"other",lesson_date:"2026-11-03",subject:"英文",start_time:"18:00",end_time:"20:00",type:"planned"}],
  schedules:[],exceptions:[]};
 assert.deepEqual(app.sharedCourseStudents().map(s=>s.id),["mine"]);
 assert.deepEqual(app.sharedCourseLessons().map(l=>l.id),["own-lesson"]);
 app.renderSharedPlanner();
 const html=node("#shared-student-content").innerHTML;
 assert.ok(html.includes("我是學生")&&html.includes("own-lesson"));
 assert.ok(!html.includes("not-mine")&&!html.includes("NT$"));
 assert.ok(node("#shared-parent-card").classList.contains("hidden"));
});
test("linked parent can open a shared lesson form and cannot choose unrelated student",()=>{
 const {app,node,shown}=harness();
 app.state.mode="live";app.state.role="parent";
 app.setUser({id:"parent1"});
 app.state.students=[{id:"student1",teacher_id:"teacher1",name:"小明",subject:"數學",hourly_rate:500},
  {id:"student2",teacher_id:"teacher2",name:"別人家",subject:"數學",hourly_rate:999}];
 app.state.guardians=[{student_id:"student1",teacher_id:"teacher1",guardian_id:"parent1"}];
 app.openSharedCourseForm("new-lesson");
 assert.ok(shown.includes("#shared-course-modal"));
 assert.ok(node("#shared-course-student").innerHTML.includes("student1"));
 assert.ok(!node("#shared-course-student").innerHTML.includes("student2"));
 assert.equal(app.state.sharedCourseDraft.action,"create_lesson");
});
test("shared course submit invokes authenticated RPC without owner or hourly rate",async()=>{
 const {app,node}=harness();
 app.state.mode="live";app.state.role="student";
 app.setUser({id:"user1"});
 app.state.studentPortal={students:[{id:"mine",name:"小明",subject:"數學"}],lessons:[],schedules:[]};
 app.state.sharedCourseDraft={action:"create_lesson",targetId:null,studentId:"mine"};
 node("#shared-course-student").value="mine";
 node("#shared-course-date").value="2026-11-02";
 node("#shared-course-subject").value="數學";
 node("#shared-course-start").value="18:00";
 node("#shared-course-end").value="20:00";
 const calls=[];
 app.setClient({rpc:async(name,args)=>{calls.push({name,args});return {error:null,data:{ok:true}}}});
 await app.submitSharedCourse({preventDefault(){}});
 assert.equal(calls[0].name,"shared_course_action");
 assert.equal(calls[0].args.p_action,"create_lesson");
 assert.equal(calls[0].args.p_student_id,"mine");
 assert.ok(!("hourly_rate" in calls[0].args.p_payload));
 assert.ok(!("owner_id" in calls[0].args.p_payload));
});
test("shared planner and edit guidance hide finance jargon only for student",()=>{
 const lesson={
  id:"synthetic-lesson",student_id:"mine",lesson_date:"2026-11-20",
  subject:"數學",start_time:"18:00",end_time:"19:00",type:"planned",
  updated_at:"2026-11-08T12:00:00+00:00"
 };
 for(const role of ["student","parent"]){
  const {app,node}=harness();
  app.state.mode="live";app.state.role=role;app.state.month=new Date(2026,10,1);
  app.setUser({id:role+"-user",email:role+"@test.example"});
  if(role==="student"){
   app.state.studentPortal={
    students:[{id:"mine",name:"模擬學生",teacher_id:"teacher-user",subject:"數學"}],
    lessons:[lesson],schedules:[],exceptions:[]
   };
  }else{
   app.state.students=[{id:"mine",teacher_id:"teacher-user",name:"模擬學生",subject:"數學"}];
   app.state.guardians=[{student_id:"mine",teacher_id:"teacher-user",guardian_id:"parent-user"}];
   app.state.lessons=[lesson];
   app.state.schedules=[];
   app.state.exceptions=[];
  }
  app.renderSharedPlanner();
  const planner=node(role==="student"?"#shared-student-content":"#shared-parent-content").innerHTML;
  app.openSharedCourseForm("new-lesson");
  const editor=node("#shared-course-note").textContent;
  if(role==="student"){
   assert.match(planner,/這份課表與老師及家長同步/);
   assert.match(editor,/如需更動科目，請先與老師確認/);
   for(const forbidden of [/鐘點費/,/收款/,/已付款/,/計費/,/金額/,/帳務/]){
    assert.doesNotMatch(planner,forbidden,"student planner displays finance copy");
    assert.doesNotMatch(editor,forbidden,"student editor displays finance copy");
   }
  }else{
   assert.match(planner,/鐘點費與收款仍由老師管理/);
   assert.match(editor,/科目更動不會自動換算鐘點費/);
  }
 }
});

test("student cancellation confirmation contains only course guidance; parent text remains unchanged",async()=>{
 const lesson={
  id:"synthetic-lesson",student_id:"mine",lesson_date:"2026-11-20",
  subject:"數學",start_time:"18:00",end_time:"19:00",type:"planned",
  updated_at:"2026-11-08T12:00:00+00:00"
 };
 for(const role of ["student","parent"]){
  const confirmations=[];
  const {app}=harness({onConfirm:message=>{confirmations.push(message);return false;}});
  app.state.mode="live";app.state.role=role;
  app.setUser({id:role+"-user",email:role+"@test.example"});
  if(role==="student"){
   app.state.studentPortal={students:[{id:"mine",name:"模擬學生",subject:"數學"}],
    lessons:[lesson],schedules:[],exceptions:[]};
  }else{
   app.state.students=[{id:"mine",teacher_id:"teacher-user",name:"模擬學生",subject:"數學"}];
   app.state.guardians=[{student_id:"mine",teacher_id:"teacher-user",guardian_id:"parent-user"}];
   app.state.lessons=[lesson];
  }
  await app.cancelSharedCourse("lesson","synthetic-lesson");
  assert.equal(confirmations.length,1,"cancel must show one confirmation without writing");
  if(role==="student"){
   assert.match(confirmations[0],/原有課程紀錄會保留/);
   assert.doesNotMatch(confirmations[0],/帳務|收款|金額|學費|鐘點費/);
  }else assert.match(confirmations[0],/帳務歷史保留/);
 }
});

test("server migration checks student/guardian linkage and financial locks",()=>{
 const sql=read("../supabase/migrations/20261021030000_v33_shared_course_management.sql");
 for(const fragment of ["public.student_guardians","public.student_links","v_st.teacher_id=v_actor",
  "public.payment_batch_items","public.family_requests","v_l.type<>'planned'",
  "raise exception '不支援的操作'","revoke all on function public.shared_course_action",
  "insert into tutor_private.shared_course_events"]){
  assert.ok(sql.includes(fragment),fragment);
 }
 const portal=sql.slice(sql.indexOf("create or replace function public.student_portal_data()"));
 for(const secret of ["'hourly_rate'","'total_amount'","'payment_date'","'received_date'"]){
  assert.ok(!portal.includes(secret),"Student portal leaked "+secret);
 }
});


test("student invitation compatibility links and revokes by real schema column",()=>{
 const sql=read("../supabase/migrations/20261021031000_v33_student_invitation_compat.sql");
 assert.ok(sql.includes("student_links(invitation_id,teacher_id,student_id,user_id)"));
 assert.ok(sql.includes("student_invitations"));
 assert.ok(sql.includes("trg_revoke_shared_student_invite"));
 const app=read("../v2/app.js");
 assert.ok(app.includes("joined.has(i.student_id)"));
 assert.ok(app.includes("linked=links.some(l=>l.student_id===i.student_id"));
});


test("virtual recurring lessons send their parent-rule revision to the shared RPC",async()=>{
 const {app,node}=harness();
 const updated="2026-10-21T06:00:00.123456+00:00";
 app.state.mode="live";app.state.role="student";app.state.month=new Date(2026,9,1);
 app.setUser({id:"student-user"});
 app.state.studentPortal={
  students:[{id:"mine",name:"學生",teacher_id:"teacher",subject:"數學"}],
  lessons:[],
  schedules:[{id:"rule-a",student_id:"mine",teacher_id:"teacher",subject:"數學",
    starts_on:"2026-10-19",ends_on:"2026-12-31",cancelled_from:null,
    weekdays:[1],every_weeks:1,start_time:"18:00",end_time:"20:00",
    updated_at:updated}],
  exceptions:[]};
 const lesson=app.sharedCourseLessons().find(x=>x.virtual_occurrence&&x.scheduled_date==="2026-10-26");
 assert.ok(lesson,"weekly occurrence must be expanded");
 app.openSharedCourseForm("edit-lesson",lesson.id);
 assert.equal(app.state.sharedCourseDraft.action,"change_occurrence");
 assert.equal(app.state.sharedCourseDraft.expectedUpdatedAt,updated);
 node("#shared-course-student").value="mine";
 node("#shared-course-date").value="2026-10-27";
 node("#shared-course-subject").value="數學";
 node("#shared-course-start").value="18:00";
 node("#shared-course-end").value="20:00";
 const calls=[];
 app.setClient({rpc:async(name,args)=>{calls.push({name,args});return {data:{ok:true},error:null}}});
 await app.submitSharedCourse({preventDefault(){}});
 const result=calls.find(x=>x.name==="shared_course_action");
 assert.ok(result,"rescheduling should reach server");
 assert.equal(result.args.p_payload.expected_updated_at,updated);
 assert.equal(result.args.p_payload.original_date,"2026-10-26");
 assert.equal(result.args.p_payload.moved_to,"2026-10-27");
});

test("missing concurrency revision is blocked before RPC call",async()=>{
 const {app,node}=harness();
 app.state.mode="live";app.state.role="student";
 app.setUser({id:"student-user"});
 app.state.studentPortal={students:[{id:"mine",name:"學生"}],schedules:[],lessons:[]};
 app.state.sharedCourseDraft={action:"update_lesson",targetId:"lesson-x",studentId:"mine",expectedUpdatedAt:null};
 node("#shared-course-student").value="mine";
 let called=0;
 app.setClient({rpc:async()=>{called++;return {data:{ok:true},error:null}}});
 await app.submitSharedCourse({preventDefault(){}});
 assert.equal(called,0);
});
