import {chromium,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
assert.equal(process.env.V4_E2E_LOCAL,'1');
const fixture=JSON.parse(readFileSync(process.env.RAP12_FIXTURE_FILE,'utf8'));
assert.equal(fixture.apiUrl,'http://127.0.0.1:54321');
assert.equal(fixture.baseUrl,'http://127.0.0.1:3000');
const browser=await chromium.launch({executablePath:process.env.TMPDIR+'/chromium',args:['--disable-gpu']});
try{
 const accounts={};
 for(const values of [['student'],['parent'],['teacher'],['teacher','student'],['manager']]){
  const email=randomUUID()+'@local.invalid',password=randomUUID()+'Aa1';
  const res=await fetch(fixture.apiUrl+'/auth/v1/signup',{method:'POST',headers:{apikey:fixture.anonKey,'content-type':'application/json'},body:JSON.stringify({email,password})});
  assert.equal(res.status,200);
  if(values.length===1)accounts[values[0]]={email,password};
  const role=values[0]==='manager'?'teacher':values[0];
  for(const first of [true,false]){
   const page=await browser.newPage({viewport:{width:first?390:1440,height:844}});
   page.setDefaultTimeout(8000);
   await page.goto(fixture.baseUrl+'/v2/index.html');
   await page.locator('#email-login-email').fill(email);
   await page.locator('#email-login-password').fill(password);
   await page.locator('#email-login-submit').click();
   const modal=page.locator('#first-journey');
   if(first){
    await expect(modal).toBeVisible();
    for(const v of values)await modal.locator('input[value="'+v+'"]').check();
    await modal.locator('.primary-button').click();
    await expect(modal.locator('#first-mode')).toHaveValue(role);
    await modal.locator('.primary-button').click();
   }
   await expect(page.locator('#connection-status')).toContainText('已登入');
   await expect(modal).toHaveCount(0);
   await expect(page.locator('body')).toHaveAttribute('data-tone',role);
   if(values.length===1)await expect(page.locator('#role-indicator')).toBeDisabled();
   else {
    await page.locator('#role-indicator').click();
    await Promise.all([page.waitForResponse(r=>r.url().includes("/rest/v1/profiles")&&r.request().method()==="PATCH"&&r.request().postDataJSON().last_role==="student"&&r.ok()),page.locator('[data-role-choice="student"]').click()]);
    await expect(page.locator('body')).toHaveAttribute('data-tone','student');
    await page.locator('#role-indicator').click();
    await Promise.all([page.waitForResponse(r=>r.url().includes("/rest/v1/profiles")&&r.request().method()==="PATCH"&&r.request().postDataJSON().last_role==="teacher"&&r.ok()),page.locator('[data-role-choice="teacher"]').click()]);
    await expect(page.locator('body')).toHaveAttribute('data-tone','teacher');
   }
   if(!first&&values.join()==='parent'){
    await expect(page.locator('#home-focus')).toBeVisible();
    await expect(page.locator('#home-focus')).toContainText('請先接受老師的邀請');
    await expect(page.locator('#home-focus .home-parent-grid')).toBeHidden();
    await page.getByText('連結孩子・接受邀請').click();
    await expect(page.locator('#guardian-invite-card')).toBeVisible();
   }
   if(!first&&values.join()==='student'){
    await page.getByText('＋ 連結老師').click();
    await expect(page.locator('#connect-now textarea')).toHaveValue(new RegExp('@local[.]invalid'));
    await page.locator('.connect-close').click();
    await page.locator('#ops-inbox').click();
    await expect(page.locator('#ops-hint')).toContainText('每小時');
    await page.locator('#ops-report textarea').fill('synthetic support question');
    await page.locator('#ops-report button').click();
    await expect(page.locator('#ops-messages')).toContainText('synthetic support question');
    await page.locator('#ops-dialog [aria-label="關閉通知"]').click();
    console.log('student inbox PASS');
   }
   if(!first&&values.join()==='teacher'){
    await page.locator('#workspace-start').click();
    await page.locator('#workspace-name').fill('Synthetic school');
    await page.locator('#workspace-create').click();
    await expect(page.locator('#workspace-rename')).toBeVisible();
    await page.locator('.side-nav [data-view="home"]').click();
    await page.locator('#top-add').click();
    await page.locator('#student-name').fill('Synthetic learner');
    await page.locator('#student-form [type=submit]').click();
    await expect(page.locator('#record-modal')).toBeVisible();
    const day=new Date(Date.now()+86400000*2).toISOString().slice(0,10);
    await page.locator('#record-date').fill(day);
    await page.locator('#record-subject').fill('QA lesson');
    await page.locator('#record-start').fill('13:00');
    await page.click('[data-mins="90"]');
    await expect(page.locator('#record-end')).toHaveValue('14:30');
    await page.locator('#record-repeat').selectOption('none');
    await page.locator('#save-record').click();
    await expect(page.locator('#record-modal')).toBeHidden();
    await page.locator('.side-nav [data-view="home"]').click();
    await expect(page.locator('#course-strip')).toContainText('QA lesson');
    await page.locator('#journey-actions').getByText('邀請學生或家長').click();
    await page.locator('#connect-now select').selectOption({index:1});
    await page.locator('#connect-now input').fill('invalid');
    await page.getByText('建立站內邀請').click();
    await expect(page.locator('#connect-now [role=status]')).toContainText('信箱');
    await page.locator('.connect-close').click();
    console.log('teacher setup to first lesson PASS');
   }
   await page.close();
  }
  console.log(values.join('+'),'first and returning PASS');
 }
 // Use independent contexts so a forwarded link cannot borrow the recipient's login.
 const signIn=async (page,account)=>{
  await page.fill('#email-login-email',account.email);
  await page.fill('#email-login-password',account.password);
  await page.click('#email-login-submit');
  await expect(page.locator('#connection-status')).toContainText('已登入');
 };
 const teacher=await browser.newPage({viewport:{width:390,height:844}});
 await teacher.goto(fixture.baseUrl+'/v2/index.html');
 await signIn(teacher,accounts.teacher);
 teacher.on('dialog',d=>d.accept());
 for(const role of ['student','parent']){
  await teacher.locator('#journey-actions').getByText('邀請學生或家長').click();
  await teacher.selectOption('#connect-now select',{index:1});
  if(role==='student'){
   await teacher.fill('#connect-now input',accounts.student.email);
   await teacher.getByText('建立站內邀請',{exact:true}).click();
  }else{
   await teacher.getByText('管理連結與邀請家長').click();
   await teacher.fill('#managed-guardian-email',accounts.parent.email);
   await teacher.click('#managed-guardian-invite-form button');
  }
  await expect(teacher.locator('#invite-share')).toBeVisible();
  const link=await teacher.inputValue('#invite-link');
  assert.equal(new URL(link).origin,fixture.baseUrl);
  assert.match(new URL(link).hash,new RegExp('^#join-'+role+'-[a-f0-9-]{36}$'));
  assert.ok(!link.includes('@'));
  await teacher.click('#invite-share form button');
  await teacher.reload();
  const wrong=await browser.newPage();
  await wrong.goto(link);
  await signIn(wrong,accounts[role==='student'?'parent':'student']);
  await expect(wrong.locator('#join-result')).toContainText('查不到');
  await expect(wrong.locator('#join-confirm')).toBeHidden();
  await wrong.close();
  const person=await browser.newPage({viewport:{width:320,height:780}});
  await person.goto(link);
  await signIn(person,accounts[role]);
  await expect(person.locator('#join-confirm')).toBeVisible();
  await person.click('#join-confirm');
  await expect(person.locator('#course-strip')).toContainText('QA lesson');
  await person.goto(link);
  await expect(person.locator('#join-result')).toContainText('已完成連結');
  await person.close();
  console.log(role,'invite, wrong account, login, acceptance, replay PASS');
 }
 await teacher.close();
 const p=await browser.newPage({viewport:{width:390,height:844}});
 await p.goto(fixture.baseUrl+'/__rap12/');
 await p.locator('button[data-role="studentA1"]').click();
 await expect(p.locator('#student-today-content')).toContainText('RAP12 Shared Math');
 await p.locator('[data-view="student-calendar"]:visible').first().click();
 await expect(p.locator('#student-calendar-overview')).toContainText('1 堂');
 await expect(p.locator('#student-calendar-month-view')).toContainText('RAP12 Shared Math');
 await expect(p.locator('#student-calendar-month-view')).not.toContainText('Private Science');
 console.log('student shared calendar PASS');
}finally{await browser.close()}
