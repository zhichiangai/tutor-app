import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const app=read("v2/app.js").replace(/\r\n/g, "\n"),html=read("v2/index.html"),css=read("v2/style.css");
const adminHtml=read("v2/v5-admin.html"),admin=read("v2/v5-admin-ui.js"),team=read("v2/v5-team.js");

test("admin workspace picker supports search while preserving selectable workspace",()=>{
 assert.match(adminHtml,/id=["']workspace-search["']/);
 assert.match(admin,/workspace-search/);
 assert.match(admin,/renderWorkspaceOptions/);
 assert.match(admin,/filtered=state\.workspaces\.filter/);
});
test("Team controls require confirmed membership or management access",()=>{
 assert.match(team,/hasAccess\(\)/);
 assert.match(app,/const teamAllowed=eligible&&v5TeamUI\.hasAccess\?\.\(\)===true/);
 assert.match(app,/classList\.toggle\("hidden",!teamAllowed\)/);
 assert.match(app,/next==="team"&&v5TeamUI\.hasAccess\?\.\(\)!==true/);
 assert.match(app,/function setWorkspaceMode\(next\)\{[\s\S]*?teamAccessLoadedFor="";\s*setView\("settings"\);/);
 const sectionSwitch=app.match(/function setTeamSection\(section\)\{[\s\S]*?\n\}/)?.[0]||"";
 assert.match(sectionSwitch,/v5LearningUI\.clear\(\);v5BillingUI\.clear\(\);/);
 assert.doesNotMatch(sectionSwitch,/v5TeamUI\.clear\(\)|teamAccessLoadedFor=""/);
 assert.match(app,/then\(completed=>\{\s*if\(!completed\|\|accessCheck!==workspaceAccessGeneration/);
 assert.match(team,/if\(stamp!==generation\|\|getUser\(\)\?\.id!==id\|\|!valid\(\)\)return false/);
 assert.match(team,/return stamp===generation&&getUser\(\)\?\.id===id&&valid\(\)/);
});
test("calendar exposes all four role choices and merged view is read-only",()=>{
 for(const pair of ['["all","全部"]','["teacher","老師"]','["parent","家長"]','["student","學生"]'])assert.ok(app.includes(pair),pair);
 assert.match(app,/function calendarLessons\(\)/);
 assert.match(app,/calendarRoles=\[\.\.\.new Set/);
 assert.match(app,/rowHTML\(l,true,state\.calendarRoleFilter==="all"\)/);
 assert.match(app,/function rowHTML\(l,full=false,readOnly=false\)/);
 assert.match(html,/全部角色合併檢視為唯讀/);
});
test("mobile settings entry is de-duplicated and reading-size preference persists",()=>{
 assert.match(css,/#account-action\{display:none\}/);
 assert.match(html,/data-font-size="standard"/);
 assert.match(html,/data-font-size="large"/);
 assert.match(app,/localStorage\.setItem\("tutor-font-size"/);
 assert.match(css,/html\[data-font-size="large"\]/);
 assert.match(app,/\$\$\("\[data-font-size\]"\)\.forEach/);
});
test("recurring schedule sheet is tall, scrollable, and closes on downward swipe",()=>{
 assert.match(css,/#schedule-modal\{[^}]*height:75dvh/);
 assert.match(css,/schedule-modal \.modal-inner\{height:100%;max-height:75dvh;overflow-y:auto/);
 assert.match(app,/schedule-modal \.modal-head/);
 assert.match(app,/endY-startY>90/);
});
test("billing period records support selectable custom-date PDF and Excel export",()=>{
 assert.match(html,/id="billing-export-start"/);
 assert.match(html,/id="billing-export-end"/);
 assert.match(app,/data-billing-export-id/);
 assert.match(app,/billingDateInRange\(batch\.paid_on,start,end\)\|\|billingDateInRange\(batch\.received_on,start,end\)/);
 assert.match(app,/visiblePaymentBatches\(\)\.filter\(batch=>chosen\.has\(batch\.id\)/);
 assert.match(app,/application\/vnd\.ms-excel/);
 assert.match(app,/列印／儲存 PDF/);
 assert.match(app,/ss:AutoFitHeight="1"/);
 assert.match(app,/size:A4 landscape/);
 assert.match(app,/老師收款日期/);
});

test("calendar merges the enabled role views and restores the active role",()=>{
 const source=app.match(/function calendarLessons\(\)\{[\s\S]*?\n\}/);
 assert.ok(source,"calendar merger exists");
 const teacher={id:"shared-lesson",student_id:"teacher-student",lesson_date:"2026-02-10",type:"lesson"};
 const parent={...teacher,student_id:"parent-student"};
 const student={id:"student-lesson",student_id:"student-self",lesson_date:"2026-02-12",type:"planned"};
 const state={calendarRoleFilter:"all",role:"teacher"};
 const ctx={
  state,
  enabledRoles:()=>["teacher","parent","student"],
  visibleLessons(){return state.role==="teacher"?[teacher]:state.role==="parent"?[parent]:[]},
  studentCalendarLessons(){return [student]}
 };
 const merged=vm.runInNewContext(source[0]+"\ncalendarLessons();",ctx);
 assert.equal(ctx.state.role,"teacher");
 assert.equal(merged.length,2);
 assert.deepEqual(Array.from(merged,row=>[row.id,...row.calendarRoles]),[
  ["shared-lesson","teacher","parent"],["student-lesson","student"]
 ]);
 ctx.state.calendarRoleFilter="student";
 const filtered=vm.runInNewContext(source[0]+"\ncalendarLessons();",ctx);
 assert.deepEqual(Array.from(filtered,row=>row.id),["student-lesson"]);
});

test("selected billing export applies date range and preserves payment direction in PDF and Excel",()=>{
 const source=app.match(/function exportSelectedBilling\(format\)\{[\s\S]*?\n\}\nfunction renderBilling\(\)\{/);
 assert.ok(source,"billing exporter exists");
 const exporter=source[0].replace(/\nfunction renderBilling\(\)\{$/,"");
 const chosen={id:"selected",student_id:"student-1",paid_on:"2026-02-08",received_on:"2026-02-12",
  period_start:"2026-01-26",period_end:"2026-02-05",paid_amount:1000,status:"confirmed"};
 const unselected={id:"unselected",student_id:"student-2",paid_on:"2026-02-10",received_on:null,
  period_start:"2026-02-01",period_end:"2026-02-01",paid_amount:250,status:"pending"};
 function run(format){
  let file={parts:[],options:null},html="",download="";
  const inputs={"#billing-export-start":{value:"2026-02-10"},"#billing-export-end":{value:"2026-02-15"}};
  const selectedInputs=[{dataset:{billingExportId:chosen.id}}];
  const link={click(){download=this.download},remove(){}};
  const popup={document:{write(value){html=value},close(){}},focus(){},print(){}};
  const ctx={
   state:{role:"teacher",students:[{id:"student-1",name:"測試學生"}],
    paymentCorrections:[{batch_id:chosen.id,amount:100}]},
   $:selector=>inputs[selector],
   $$:selector=>selector==="#payment-batch-history [data-billing-export-id]:checked"?selectedInputs:[],
   visiblePaymentBatches:()=>[chosen,unselected],
   billingDateInRange(value,start,end){return /^\d{4}-\d{2}-\d{2}$/.test(String(value||""))&&value>=start&&value<=end},
   num:value=>Number(value)||0,isQaBatch:()=>false,paymentBatchStatus:()=>"老師已確認收款",
   toast:message=>{throw new Error(message)},
   Blob:class{constructor(parts,options){file={parts,options}}},
   URL:{createObjectURL:()=>"blob:test",revokeObjectURL(){}},
   document:{body:{append(){}},createElement:()=>link},window:{open:()=>popup},setTimeout:callback=>callback()
  };
  vm.runInNewContext(exporter+"\nexportSelectedBilling("+JSON.stringify(format)+");",ctx);
  if(format==="excel"){
   const workbook=file.parts.join("");
   assert.match(workbook,/測試學生/);assert.doesNotMatch(workbook,/unselected/);
   assert.match(workbook,/2026-02-12/);assert.match(workbook,/老師收款/);
   assert.match(workbook,/>900</);assert.match(workbook,/ss:AutoFitHeight="1"/);
   assert.equal(download,"好好上課_收款明細（老師）_2026-02-10_2026-02-15.xls");
   assert.match(file.options.type,/application\/vnd\.ms-excel/);
  }else{
   assert.match(html,/測試學生/);assert.doesNotMatch(html,/Student 2/);
   assert.match(html,/2026-02-12/);assert.match(html,/老師收款/);
   assert.match(html,/A4 landscape/);
  }
 }
 run("excel");run("pdf");
});
