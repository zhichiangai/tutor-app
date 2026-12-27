// V5 personal vs Team mode is a UI preference, not an RLS grant.
// Uses disposable localhost Auth/PostgREST only. Never contacts Production.
import {test,expect} from '@playwright/test';
import {signInLocalApp,openSettings} from './local-auth.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
if(process.env.V4_E2E_LOCAL!=='1')throw Error('V4_E2E_LOCAL=1 required');
const path=process.env.V4_E2E_FIXTURE_FILE;
if(!path?.startsWith('/'))throw Error('Absolute disposable fixture required');
const f=JSON.parse(readFileSync(path,'utf8'));
assert.equal(f.apiUrl,'http://127.0.0.1:54321');
assert.equal(f.baseUrl,'http://127.0.0.1:3000');
function db(query){
 return execFileSync('docker',['exec','supabase_db_tutor_v4_isolated','psql',
  '-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-At','-c',query],
  {encoding:'utf8'}).trim();
}
function grantTeacherTeam(){
 const workspace=db("select id from public.workspaces where owner_id='"+f.actors.teacher.id+"'");
 assert.match(workspace,/^[a-f0-9-]{36}$/i);
 db("select tutor_private.v5_admin_grant_entitlement('"+workspace+"','team',0,"+
  "'CI operator','Synthetic workspace-mode Team entitlement');");
}
function resetTeacherFree(){
 const workspace=db("select id from public.workspaces where owner_id='"+f.actors.teacher.id+"'");
 assert.match(workspace,/^[a-f0-9-]{36}$/i);
 db("select tutor_private.v5_admin_grant_entitlement('"+workspace+"','free',0,"+
  "'CI operator','Reset synthetic workspace-mode entitlement');");
}
test.afterEach(()=>resetTeacherFree());
async function signIn(page,role){
 const actor=f.actors[role];
 await signInLocalApp(page,{apiUrl:f.apiUrl,anonKey:f.anonKey,email:actor.email,password:actor.password,role});
}
async function chooseWorkspace(page,mode){
 const details=page.locator('#workspace-mode-card .workspace-access');
 if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
 const choice=page.locator('#workspace-mode-card [data-workspace-mode="'+mode+'"]');
 await choice.click();
 await expect(choice).toHaveAttribute('aria-pressed','true');
 if(mode==='team')await expect(page.locator(
  '.side-nav .nav-team[data-team-section="projects"]:visible, '+
  '.mobile-nav .nav-team[data-team-section="projects"]:visible')).toBeVisible();
}
test('teacher changes workspace in Settings and V4 personal navigation remains available',async({page})=>{
 grantTeacherTeam();
 await signIn(page,'teacher');
 await expect(page.locator('body')).toHaveClass(/teacher-personal-workspace/);
 await page.locator('.side-nav .nav-standard[data-view="settings"]').click();
 await expect(page.locator('#workspace-mode-card')).toBeVisible();
 await chooseWorkspace(page,'team');
 await expect(page.locator('body')).toHaveClass(/teacher-team-workspace/);
 await expect(page.locator('.side-nav [data-view="calendar"]')).toBeHidden();
 await expect(page.locator('.side-nav [data-team-section="projects"]')).toBeVisible();
 await expect(page.locator('#view-calendar')).toBeHidden();
 await page.locator('.side-nav [data-team-section="learning"]').click();
 await expect(page.locator('#settings-page-title')).toHaveText('Team 學生與課表');
 await page.locator('.side-nav [data-team-section="billing"]').click();
 await expect(page.locator('#settings-page-title')).toHaveText('Team 帳務');
 await openSettings(page);
 await expect(page.locator('#settings-page-title')).toHaveText('設定');
 await page.reload();
 await expect(page.locator('body')).toHaveClass(/teacher-team-workspace/);
 await page.locator('.side-nav [data-team-section="settings"]').click();
 await chooseWorkspace(page,'personal');
 await expect(page.locator('body')).toHaveClass(/teacher-personal-workspace/);
 await page.locator('.side-nav [data-view="calendar"]').click();
 await expect(page.locator('#view-calendar')).toBeVisible();
 await page.locator('.side-nav [data-view="billing"]').click();
 await expect(page.locator('#view-billing')).toBeVisible();
});
test('parent and student keep legacy role navigation without Team switch',async({browser})=>{
 for(const role of ['parent','student']){
  const page=await browser.newPage();
  try{
   await signIn(page,role);
   // Earlier Team governance tests legitimately enable teacher mode on this
   // synthetic parent account. Select its parent role explicitly before
   // asserting parent-only navigation; mode is not a database permission.
   if(role==='parent'&&
     !(await page.locator('#role-indicator-text').textContent()).includes('家長模式')){
    await page.locator('#role-indicator').click();
    await page.locator('#role-menu [data-role-choice="parent"]').click();
    await expect(page.locator('#role-indicator-text')).toContainText('家長模式');
   }
   await expect(page.locator('body')).not.toHaveClass(/teacher-team-workspace/);
   if(role==='student'){
    await expect(page.locator('body')).toHaveClass(/student-mode/);
    await page.locator('.side-nav [data-view="student-calendar"]').click();
    await expect(page.locator('#view-student')).toBeVisible();
   }else{
    await page.locator('.side-nav .nav-standard[data-view="settings"]').click();
    await expect(page.locator('#workspace-mode-card')).toBeHidden();
    await page.locator('.side-nav [data-view="billing"]').click();
    await expect(page.locator('#view-billing')).toBeVisible();
   }
  }finally{await page.close()}
 }
});

test('320/375/390/430 mobile workspace switch keeps distinct personal and Team tabs',async({browser})=>{
 grantTeacherTeam();
 for(const width of [320,375,390,430]){
  const page=await browser.newPage({viewport:{width,height:760}});
  try{
   await signIn(page,'teacher');
   await page.locator('#account-action').click();
   await expect(page.locator('#workspace-mode-card')).toBeVisible();
   await chooseWorkspace(page,'team');
   await expect(page.locator('.mobile-nav .nav-team[data-team-section="projects"]')).toBeVisible();
   await expect(page.locator('.mobile-nav .nav-standard[data-view="billing"]')).toBeHidden();
   await page.locator('.mobile-nav .nav-team[data-team-section="learning"]').click();
   await expect(page.locator('#settings-page-title')).toHaveText('Team 學生與課表');
   await page.locator('#account-action').click();
   await expect(page.locator('#settings-page-title')).toHaveText('設定');
   await chooseWorkspace(page,'personal');
   await expect(page.locator('.mobile-nav .nav-standard[data-view="calendar"]')).toBeVisible();
   await page.locator('.mobile-nav .nav-standard[data-view="calendar"]').click();
   await expect(page.locator('#view-calendar')).toBeVisible();
  }finally{await page.close()}
 }
});

test('V5.5.1 mobile parent/student role isolation, no Team switch or student financial data',async({browser})=>{
 for(const width of [320,375,390,430]){
  for(const role of ['parent','student']){
   const page=await browser.newPage({viewport:{width,height:760}});
   try{
    await signIn(page,role);
    if(role==='parent'&&
      !(await page.locator('#role-indicator-text').textContent()).includes('家長模式')){
     await page.locator('#role-indicator').click();
     await page.locator('#role-menu [data-role-choice="parent"]').click();
     await expect(page.locator('#role-indicator-text')).toContainText('家長模式');
    }
    await expect(page.locator('body')).not.toHaveClass(/teacher-team-workspace/);
    await expect(page.locator('.mobile-nav .nav-team[data-team-section="projects"]')).toBeHidden();
    await expect(page.locator('.mobile-nav .nav-team[data-team-section="billing"]')).toBeHidden();
    if(role==='parent'){
     await expect(page.locator('.mobile-nav .nav-standard[data-view="billing"]')).toBeVisible();
     await expect(page.locator('.mobile-nav .nav-student[data-view="student-calendar"]')).toBeHidden();
     await page.locator('#account-action').click();
     await expect(page.locator('#workspace-mode-card')).toBeHidden();
     await page.locator('.mobile-nav .nav-standard[data-view="billing"]').click();
     await expect(page.locator('#view-billing')).toBeVisible();
    }else{
     await expect(page.locator('body')).toHaveClass(/student-mode/);
     await expect(page.locator('.mobile-nav .nav-standard[data-view="billing"]')).toBeHidden();
     for(const [view,panel] of [
      ['student-today','student-today-panel'],
      ['student-calendar','student-calendar-panel'],
      ['student-learning','student-learning-panel']
     ]){
      await page.locator('.mobile-nav .nav-student[data-view="'+view+'"]').click();
      await expect(page.locator('#'+panel)).toBeVisible();
      await expect(page.locator('#'+panel)).not.toContainText('NT$');
     }
     await page.locator('#account-action').click();
     await expect(page.locator('#workspace-mode-card')).toBeHidden();
    }
    const widths=await page.evaluate(()=>({
     viewport:document.documentElement.clientWidth,
     page:document.documentElement.scrollWidth
    }));
    expect(widths.page,role+' mobile viewport '+width+' must not overflow horizontally')
     .toBeLessThanOrEqual(widths.viewport);
    // The sign-out action belongs to Settings, never the billing view.
    if(role==='parent')await page.locator('#account-action').click();
    await page.locator('#sign-out').click();
    await expect(page.locator('body')).toHaveClass(/login-required/);
    await expect(page.locator('#workspace-mode-card')).toBeHidden();
   }finally{
    await page.close();
   }
  }
 }
});

// QA-RWD-12: three real locally authenticated roles across all four required
// mobile viewport widths. This is Chromium evidence only, NOT Codex IAB GUI.
const personalTabs={
 teacher:[['home','今天'],['calendar','課表'],['students','學生'],['billing','收款'],['admissions','招生']],
 parent:[['home','今天'],['calendar','課表'],['students','孩子'],['billing','課費'],['find-teacher','找老師']],
 student:[['student-today','今天'],['student-calendar','課表'],['student-work','作業'],['student-learning','我的課'],['student-teachers','找老師']]
};
async function assertFiveTabs(page,role,width){
 const buttons=page.locator('.mobile-nav button:visible');
 await expect(buttons).toHaveCount(5);
 const layout=await buttons.evaluateAll(items=>items.map(el=>{
  const {left,right,width,height}=el.getBoundingClientRect();
  const copy=el.cloneNode(true);
  copy.querySelectorAll('svg,[aria-hidden=true],.sr-only').forEach(item=>item.remove());
  return {view:el.dataset.view,label:copy.textContent.trim(),left,right,width,height};
 }));
 expect(layout.map(item=>[item.view,item.label]),role+' five tabs at '+width).toEqual(personalTabs[role]);
 let end=0;
 for(const item of layout){
  expect(item.left).toBeGreaterThanOrEqual(end-.5);
  expect(item.width).toBeGreaterThanOrEqual(44);
  expect(item.height).toBeGreaterThanOrEqual(44);
  end=item.right;
 }
 expect(end).toBeLessThanOrEqual(width+.5);
 const gear=page.locator('.topbar #account-action');
 await expect(gear).toBeVisible();
 await expect(gear).toHaveAccessibleName('帳號與設定');
}
async function assertMobilePageFits(page,role,width,view){
 const dimensions=await page.evaluate(()=>({
  viewport:document.documentElement.clientWidth,
  scroll:document.documentElement.scrollWidth,
  visibleMain:!document.querySelector('.main-content')?.classList.contains('hidden')
 }));
 expect(dimensions.viewport,role+' '+view+' viewport').toBe(width);
 expect(dimensions.scroll,role+' '+view+' horizontal overflow at '+width)
  .toBeLessThanOrEqual(dimensions.viewport);
 if(['admissions','student-teachers','find-teacher'].includes(view)){
  const notice=page.locator('.private-only:visible');
  await expect(notice).toContainText('公開媒合尚未開放');
  await expect(notice.locator('a,button,input,form')).toHaveCount(0);
 }
 if(!view.startsWith('Team ')){
  const active=page.locator('.mobile-nav button[aria-current="page"]:visible');
  if(view==='settings'){
   await expect(active).toHaveCount(0);
   await expect(page.locator('#account-action')).toHaveAttribute('aria-current','page');
  }else{
   await expect(active).toHaveCount(1);
   await expect(active).toHaveAttribute('data-view',view);
  }
 }
}
test('QA-RWD-12 teacher: four widths, all personal tabs and three Team sections',async({page})=>{
 test.setTimeout(100_000);
 grantTeacherTeam();
 await page.setViewportSize({width:430,height:780});
 await signIn(page,'teacher');
 for(const width of [320,375,390,430]){
  await page.setViewportSize({width,height:780});
  await assertFiveTabs(page,'teacher',width);
  for(const [view,selector] of [
   ['home','#view-home'],['calendar','#calendar-grid'],
   ['students','#view-students'],['billing','#billing-summary'],['admissions','#view-admissions'],
   ['settings','#view-settings']]){
   const tab=view==='settings'?page.locator('#account-action'):page.locator('.mobile-nav .nav-standard[data-view="'+view+'"]');
   await expect(tab).toBeVisible();
   await tab.click();
   await expect(page.locator(selector)).toBeVisible();
   await assertMobilePageFits(page,'teacher',width,view);
  }
  await chooseWorkspace(page,'team');
  await expect(page.locator('body')).toHaveClass(/teacher-team-workspace/);
  for(const section of ['projects','learning','billing']){
   const tab=page.locator('.mobile-nav .nav-team[data-team-section="'+section+'"]');
   await expect(tab).toBeVisible();
   await tab.click();
   await expect(page.locator('#view-settings')).toBeVisible();
   await assertMobilePageFits(page,'teacher',width,'Team '+section);
  }
  await expect(page.locator('.mobile-nav .nav-team[data-team-section="settings"]')).toBeHidden();
  await page.locator('#account-action').click();
  await expect(page.locator('#account-action')).toHaveAttribute('aria-current','page');
  await chooseWorkspace(page,'personal');
  await expect(page.locator('body')).toHaveClass(/teacher-personal-workspace/);
 }
});
test('QA-RWD-12 parent: four widths, five core tabs with no Team privileges',async({page})=>{
 test.setTimeout(90_000);
 await page.setViewportSize({width:430,height:780});
 await signIn(page,'parent');
 if(!(await page.locator('#role-indicator-text').textContent()).includes('家長模式')){
  await page.locator('#role-indicator').click();
  await page.locator('#role-menu [data-role-choice="parent"]').click();
 }
 await expect(page.locator('#role-indicator-text')).toContainText('家長');
 for(const width of [320,375,390,430]){
  await page.setViewportSize({width,height:780});
  await assertFiveTabs(page,'parent',width);
  await expect(page.locator('.mobile-nav .nav-team[data-team-section="billing"]')).toBeHidden();
  for(const [view,selector] of [
   ['home','#view-home'],['calendar','#view-calendar'],['students','#view-students'],
   ['billing','#billing-summary'],['find-teacher','#view-find-teacher'],
   ['settings','#view-settings']]){
   const tab=view==='settings'?page.locator('#account-action'):page.locator('.mobile-nav .nav-standard[data-view="'+view+'"]');
   await expect(tab).toBeVisible();
   await tab.click();
   await expect(page.locator(selector)).toBeVisible();
   if(view==='students')await expect(page.locator('#view-students #view-progress')).toBeVisible();
   if(view==='find-teacher')await expect(page.locator('#view-find-teacher #v4-connection-card')).toBeVisible();
   await assertMobilePageFits(page,'parent',width,view);
  }
  await expect(page.locator('#workspace-mode-card')).toBeHidden();
 }
});
test('QA-RWD-12 student: four widths, learning tabs and no billing/Team UI',async({page})=>{
 test.setTimeout(90_000);
 await page.setViewportSize({width:430,height:780});
 await signIn(page,'student');
 await expect(page.locator('body')).toHaveClass(/student-mode/);
 for(const width of [320,375,390,430]){
  await page.setViewportSize({width,height:780});
  await assertFiveTabs(page,'student',width);
  await expect(page.locator('.mobile-nav .nav-standard[data-view="billing"]')).toBeHidden();
  await expect(page.locator('.mobile-nav .nav-team[data-team-section="billing"]')).toBeHidden();
  for(const [view,selector] of [
   ['student-today','#student-today-panel'],
   ['student-calendar','#student-calendar-panel'],
   ['student-work','#student-work-panel'],
   ['student-learning','#student-learning-panel'],
   ['student-teachers','#student-teachers-panel'],
   ['settings','#view-settings']]){
   const tab=view==='settings'?page.locator('#account-action'):page.locator('.mobile-nav .nav-student[data-view="'+view+'"]');
   await expect(tab).toBeVisible();
   await tab.click();
   await expect(page.locator(selector)).toBeVisible();
   await expect(page.locator('#view-billing')).toBeHidden();
   await expect(page.locator(selector)).not.toContainText('NT$');
   await assertMobilePageFits(page,'student',width,view);
  }
 }
});

// QA-CONSOLE: isolate the reported MutationObserver error from browser tooling.
// Passing in disposable Chromium does not attribute an IAB/Production error.
test('QA-CONSOLE: synthetic three-panel navigation has no MutationObserver Node TypeError',async({page})=>{
 grantTeacherTeam();
 const errors=[];
 const observe=message=>{
  const detail=String(message||'');
  if(/MutationObserver|parameter 1 is not of type.*Node/i.test(detail))
   errors.push(detail.slice(0,700));
 };
 page.on('pageerror',err=>observe(err.stack||err.message));
 page.on('console',msg=>{if(msg.type()==='error')observe(msg.text());});
 await signIn(page,'teacher');
 for(const view of ['calendar','billing','settings']){
  await page.locator('.side-nav .nav-standard[data-view="'+view+'"]').click();
  await expect(page.locator('#view-'+view)).toBeVisible();
 }
 await chooseWorkspace(page,'team');
 await expect(page.locator('body')).toHaveClass(/teacher-team-workspace/);
 await page.locator('.side-nav .nav-team[data-team-section="learning"]').click();
 await expect(page.locator('#view-settings')).toBeVisible();
 await page.locator('.side-nav .nav-team[data-team-section="settings"]').click();
 await chooseWorkspace(page,'personal');
 await expect(page.locator('body')).toHaveClass(/teacher-personal-workspace/);
 expect(errors,'Unexpected MutationObserver DOM exception in isolated Chromium').toEqual([]);
});

// QA-TEAM-01: if the server cannot verify entitlement, Team stays hidden.
test('missing V5 plan RPC fails closed and keeps Team controls hidden',async({page})=>{
 grantTeacherTeam();
 await signIn(page,'teacher');
 await page.route('**/rest/v1/rpc/v5_my_plan',route=>route.fulfill({
  status:404,contentType:'application/json',
  body:JSON.stringify({code:'PGRST202',
   message:'Could not find the function public.v5_my_plan in the schema cache'})
 }));
 await page.locator('.side-nav .nav-standard[data-view="settings"]').click();
 await expect(page.locator('#view-settings')).toBeVisible();
 await expect(page.locator('#workspace-mode-card')).toBeVisible();
 await expect(page.locator('#workspace-mode-card [data-workspace-mode="team"]')).toBeHidden();
 await expect(page.locator('.side-nav [data-team-section="projects"]')).toBeHidden();
 await expect(page.locator('.side-nav [data-team-section="learning"]')).toBeHidden();
 await expect(page.locator('.side-nav [data-team-section="billing"]')).toBeHidden();
 await expect(page.locator('#v5-team-card')).toBeHidden();
 await expect(page.locator('#v5-learning-card')).toBeHidden();
 await expect(page.locator('#v5-billing-card')).toBeHidden();
 await page.locator('.side-nav .nav-standard[data-view="calendar"]').click();
 await expect(page.locator('#view-calendar')).toBeVisible();
});


test('fixed schedule management opens a list before the create/edit form at 320/390/1280',async({browser})=>{
 for(const width of [320,390,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});
  try{
   await signIn(page,'teacher');
   const nav=page.locator(width<=430?
    '.mobile-nav .nav-standard[data-view="calendar"]':
    '.side-nav .nav-standard[data-view="calendar"]');
   await nav.click();
   await expect(page.locator('#view-calendar')).toBeVisible();
   await page.locator('#manage-schedules').click();
   await expect(page.locator('#schedule-modal')).toBeVisible();
   await expect(page.locator('#schedule-form-title')).toHaveText('管理固定課表');
   await expect(page.locator('#schedule-manage-view')).toBeVisible();
   await expect(page.locator('#schedule-editor-fields')).toBeHidden();
   await expect(page.locator('#schedule-save')).toBeHidden();
   await page.locator('#schedule-create-new').click();
   await expect(page.locator('#schedule-form-title')).toHaveText('新增固定課表');
   await expect(page.locator('#schedule-manage-view')).toBeHidden();
   await expect(page.locator('#schedule-editor-fields')).toBeVisible();
   await expect(page.locator('#schedule-save')).toBeVisible();
   await page.locator('#schedule-back-to-list').click();
   await expect(page.locator('#schedule-manage-view')).toBeVisible();
   await expect(page.locator('#schedule-editor-fields')).toBeHidden();
   await page.locator('#schedule-modal [data-close="schedule-modal"]').first().click();
   await expect(page.locator('#schedule-modal')).not.toBeVisible();
  }finally{await page.close()}
 }
});


for(const width of [320,390,768]){
 test('V5.8 student and parent account disclosures are grouped at '+width+'px',async({page})=>{
  test.setTimeout(100_000);
  await page.setViewportSize({width,height:844});
  await signIn(page,'teacher');
  console.log('V58_STUDENT_STAGE login width='+width);
  // The site's mobile-nav breakpoint is wider than 430px; follow actual visibility.
  const mobileNav=page.locator('.mobile-nav .nav-standard[data-view="students"]');
  const nav=(await mobileNav.isVisible())?mobileNav:
   page.locator('.side-nav .nav-standard[data-view="students"]');
  await expect(nav).toBeVisible();
  await nav.click({timeout:10000});
  console.log('V58_STUDENT_STAGE nav width='+width);
  await expect(page.locator('#teacher-student-manager')).toBeVisible({timeout:10000});
  const manage=page.locator('#teacher-student-list [data-action="manage-student"]').first();
  await expect(manage).toBeVisible();
  await manage.click({timeout:10000});
  console.log('V58_STUDENT_STAGE manage width='+width);
  await expect(page.locator('#student-management-modal')).toBeVisible({timeout:10000});
  await expect(page.locator('#student-management-basics-form')).toBeVisible();
  const student=page.locator('#managed-student-disclosure');
  const guardian=page.locator('#managed-guardian-disclosure');
  await expect(student).not.toHaveAttribute('open','');
  await expect(guardian).not.toHaveAttribute('open','');
  await student.locator('summary').click({timeout:10000});
  console.log('V58_STUDENT_STAGE student disclosure width='+width);
  await expect(student).toHaveAttribute('open','');
  await expect(page.locator('#managed-student-invite-form')).toBeVisible();
  await guardian.locator('summary').click({timeout:10000});
  console.log('V58_STUDENT_STAGE guardian disclosure width='+width);
  await expect(guardian).toHaveAttribute('open','');
  await expect(page.locator('#managed-guardian-invite-form')).toBeVisible();
  await page.locator('#student-management-modal [data-close="student-management-modal"]').first().click();
  await expect(page.locator('#student-management-modal')).not.toBeVisible();
 });
}
