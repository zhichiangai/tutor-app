import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const app=read("v2/app.js"),html=read("v2/index.html"),css=read("v2/style.css");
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
