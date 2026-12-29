import {chromium,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
assert.equal(process.env.V4_E2E_LOCAL,'1');
const fixture=JSON.parse(readFileSync(process.env.RAP12_FIXTURE_FILE,'utf8'));
assert.equal(fixture.apiUrl,'http://127.0.0.1:54321');
assert.equal(fixture.baseUrl,'http://127.0.0.1:3000');
// Use the same visible navigation as each role. Buttons are rebuilt on every
// view change, including after reconnecting or accepting an invitation.
async function openView(page,view){
 await expect(page.locator('#connection-status')).toContainText('已登入');
 const nav=page.locator('nav button[data-view="'+view+'"]:visible');
 await nav.click();
 await expect(nav).toHaveAttribute('aria-current','page');
}
async function openAction(page,view,name){
 await openView(page,view);
 const actions=page.locator(view==='admissions'?'#admission-options':'#journey-actions');
 await actions.getByText(name,{exact:true}).click();
}
function invitationFromMail(role,recipient,invite){
 const props=new Map([['RENEWAL_QA_ENABLED','true'],['EVENT_QA_ENABLED','true'],
  ['RENEWAL_QA_RECIPIENT',recipient],['RENEWAL_QA_KEY','f'.repeat(48)]]);
 const messages=[];
 const ctx={
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  v4InspectSender_:()=>({senderAvailable:true,remainingRecipients:100,sender:'tutor-notify@rapid4grad.com'}),
  GmailApp:{sendEmail:(to,subject,body)=>{assert.equal(to,recipient);messages.push(body)}},
  UrlFetchApp:{fetch:(_,opts)=>{
   const {action,channel}=JSON.parse(opts.payload);
   assert.equal(channel,'event');
   const result=action==='claim'?{attempt:randomUUID(),recipient,kind:role}:action==='check'?{recipient,role,invite}:true;
   return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({result})};
  }}
 };
 vm.runInNewContext(readFileSync(new URL('./RenewalQA.gs',import.meta.url),'utf8'),ctx);
 ctx.processEventQA();
 assert.equal(messages.length,1);
 const url=new URL(messages[0].split('\n').at(-1));
 assert.equal(url.origin,'https://tutor.rapid4grad.com');
 assert.equal(url.pathname,'/v2/index.html');assert.equal(url.search,'');
 return fixture.baseUrl+url.pathname+url.hash;
}
const browser=await chromium.launch({executablePath:process.env.TMPDIR+'/chromium',args:['--disable-gpu']});
try{
 const accounts={};
 const firstDay=new Date(Date.now()+86400000*3).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 for(const values of [['student'],['parent'],['teacher'],['teacher','student'],['manager']]){
  const email=randomUUID()+'@local.invalid',password=randomUUID()+'Aa1';
  if(values.length===1)accounts[values[0]]={email,password};
  const role=values[0]==='manager'?'teacher':values[0];
  for(const first of [true,false]){
   const page=await browser.newPage({viewport:{width:first?390:1440,height:844}});
   page.setDefaultTimeout(8000);
   await page.goto(fixture.baseUrl+'/v2/index.html');
   if(first){
    await page.click('#email-mode');
    await expect(page.locator('#email-login-password')).toHaveAttribute('autocomplete','new-password');
    await expect(page.locator('#email-login-submit')).toHaveText('免費建立帳號');
   }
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
    await expect(page.locator('.teacher-steps .current')).toHaveText('新增學生');
    await page.locator('#account-action').click();
    await expect(page.locator('#workspace-rename')).toBeVisible();
    await page.locator('.side-nav [data-view="home"]').click();
    await page.locator('#top-add').click();
    await page.locator('#student-name').fill('Synthetic learner');
    await page.locator('#student-form [type=submit]').click();
    await expect(page.locator('#record-modal')).toBeVisible();
    const day=firstDay;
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
    await expect(page.locator('#lesson-desk .ld-lead')).toContainText('QA lesson');
    await openAction(page,'students','邀請學生或家長');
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
 await openAction(teacher,'admissions','教學品牌頁');
 const editor=teacher.locator('#teacher-pages');
 const handle='qa-'+randomUUID().slice(0,8);
 for(const [field,value] of Object.entries({slug:handle,title:'QA 教學室',subjects:'幾何',bio:'<b>練習</b>'}))
  await editor.locator('[name='+field+']').fill(value);
 const visitor=await browser.newPage({viewport:{width:320,height:740}});
 await visitor.goto(fixture.baseUrl+'/v2/index.html');
 const faq=visitor.locator('#account-modal .local-help');
 await faq.locator(':scope > summary').click();
 await faq.getByRole('searchbox').fill('交通費');
 await faq.locator('details summary').first().click();
 await expect(faq.locator('a')).toHaveAttribute('href',/mailto:.*body=/);
 console.log('self-service lookup and email routing PASS');
 const publicUrl=fixture.baseUrl+'/v2/index.html?teacher='+handle;
 const directory=visitor.locator('#teacher-pages');
 for(const [mode,text] of [['draft','私人草稿'],['link','可分享'],['draft','私人草稿']]){
  await editor.locator('select').selectOption(mode);
  await editor.getByRole('button',{name:'儲存設定',exact:true}).click();
  await expect(editor.locator('form [role=status]')).toContainText(text);
  await visitor.goto(publicUrl);
  if(mode==='draft')await expect(directory).toContainText('尚未公開');
  else{
   await expect(directory.locator('article')).toContainText('<b>練習</b>');
   await expect(directory.locator('article b')).toHaveCount(0);
   await expect(directory).not.toContainText(accounts.teacher.email);
   // A signed-out visitor may read an explicitly shared card. The logout
   // lock must survive across pages and keep private views inaccessible.
   await visitor.evaluate(()=>localStorage.setItem('tutor_v4_explicit_logout','1'));
   await visitor.reload();
   await expect(directory).toBeVisible();
   await expect(directory.locator('article')).toContainText('QA 教學室');
   await directory.locator('.page-close').click();
   await expect(visitor.locator('#account-modal')).toBeVisible();
   await visitor.goto(fixture.baseUrl+'/v2/index.html?studio='+handle);
   await expect(directory).toBeVisible();
   await expect(directory).toContainText('尚未公開');
   await expect(visitor.locator('body')).toHaveClass(/login-required/);
   assert.equal(await visitor.evaluate(()=>localStorage.getItem('tutor_v4_explicit_logout')),'1');
   console.log('signed-out visitor, locked account and separate Team slug PASS');
  }
  await expect(directory.getByText('搜尋其他老師')).toHaveCount(0);
  await expect(editor.locator('option[value=listed]')).toHaveCount(0);
  await expect(visitor.locator('#find-teachers')).toHaveCount(0);
 }
 await visitor.close();await editor.locator('.page-close').click();
 console.log('teacher draft, link, closed directory and unpublish PASS');
 await openAction(teacher,'students','教材與檔案');
 const library=teacher.locator('.material-hub');
 for(const family of [false,true]){
  await library.locator('select').selectOption({index:1});
  await library.getByLabel('教材名稱').fill(family?'家庭共讀':'個別練習');
  await library.locator('input[type=url]').fill('https://drive.google.com/file/d/fixture'+Number(family)+'/view');
  await library.locator('input[type=checkbox]').setChecked(family);
  await library.getByText('分享教材',{exact:true}).click();
  await expect(library.locator('article')).toHaveCount(family?2:1);
 }
 await expect(library.getByRole('link',{name:/開啟我的 Google Drive/})).toHaveAttribute('href','https://drive.google.com/drive/my-drive');
 await library.getByText('查看學生作業與既有附件').click();
 await expect(library.getByLabel('選擇附件')).toHaveCount(0);
 await expect(library.locator('.file-panel [role=status]')).toHaveText('目前沒有檔案');
 const bridge=process.env.QA_FILE_BRIDGE==='1'?await import('./qa-files-1225.mjs'):null;
 const uploadFixture=async(page,hub,button)=>{
  await bridge.wire(page);
  const target=hub.locator('.file-panel select');
  if(!await target.inputValue())await target.selectOption({index:1});
  await hub.getByLabel('選擇附件').setInputFiles({name:'QA.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await hub.getByText(button,{exact:true}).click();
  await expect(hub.getByText('等待掃描與加密備份')).toBeVisible();
  await bridge.fixtureScan();
  await hub.getByText('重新整理檔案').click();
  await expect(hub.getByText('等待掃描與加密備份')).toHaveCount(0);
 };

 await library.getByText('關閉').click();
 console.log('teacher private and family links PASS');
 for(const role of ['student','parent']){
  await openAction(teacher,'students','邀請學生或家長');
  await teacher.selectOption('#connect-now select',{index:1});
  if(role==='student'){
   await teacher.fill('#connect-now input',accounts.student.email);
   await teacher.getByText('建立站內邀請',{exact:true}).click();
  }else{
   await teacher.fill('#connect-now input',accounts.student.email);
   await teacher.locator('#connect-now').getByText('邀請家長',{exact:true}).click();
   await expect(teacher.locator('#connect-now input')).toHaveValue('');
   await expect(teacher.locator('#connect-now')).toContainText('課程與付款');
   await teacher.fill('#connect-now input',accounts.parent.email);
   await teacher.locator('#connect-now').getByText('建立家長邀請',{exact:true}).click();
  }
  await expect(teacher.locator('#invite-share')).toBeVisible();
  const link=await teacher.inputValue('#invite-link');
  assert.equal(new URL(link).origin,fixture.baseUrl);
  assert.match(new URL(link).hash,new RegExp('^#join-'+role+'-[a-f0-9-]{36}$'));
  assert.ok(!link.includes('@'));
  const mailLink=invitationFromMail(role,accounts[role].email,new URL(link).hash.slice(('#join-'+role+'-').length));
  assert.equal(mailLink,link);
  const newcomer=await browser.newPage({viewport:{width:360,height:820}});
  newcomer.setDefaultTimeout(8000);
  await newcomer.goto(mailLink);
  await newcomer.click('#email-mode');
  await newcomer.fill('#email-login-email',randomUUID()+'@local.invalid');
  await newcomer.fill('#email-login-password',randomUUID()+'Aa1');
  await newcomer.click('#email-login-submit');
  await expect(newcomer.locator('#first-journey')).toBeVisible();
  await expect(newcomer.locator('#first-journey input:checked')).toHaveCount(0);
  await expect(newcomer.locator('#first-journey')).not.toContainText('已為你預選');
  await newcomer.close();
  console.log(role,'wrong new account no suggested role PASS');
  await teacher.click('#invite-share form button');
  await teacher.reload();
  const wrong=await browser.newPage();
  await wrong.goto(mailLink);
  await signIn(wrong,accounts[role==='student'?'parent':'student']);
  await expect(wrong.locator('#join-result')).toContainText('查不到');
  await expect(wrong.locator('#join-confirm')).toBeHidden();
  await wrong.close();
  const person=await browser.newPage({viewport:{width:320,height:780}});
  await person.goto(mailLink);
  await signIn(person,accounts[role]);
  await expect(person.locator('#join-confirm')).toBeVisible();
  // Check the same private invitation via the new fifth tab without accepting on entry.
  await person.click('#join-dismiss');
  const findTab=role==='student'?'student-teachers':'find-teacher';
  await openView(person,findTab);
  if(role==='parent'){
   await person.getByRole('button',{name:'使用邀請碼或連結',exact:true}).click();
   const code=person.locator('#v4-manual-link');
   await expect(code).toBeFocused();
   await code.fill('example-draft');
   await person.locator('.mobile-nav [data-view="find-teacher"]').click();
   await expect(code).toHaveValue('example-draft');
   await expect.poll(()=>person.evaluate(()=>window.scrollY)).toBe(0);
  }
  await person.locator('#journey-actions').getByRole('button',{name:'查看課程邀請',exact:true}).click();
  const invites=person.locator(role==='student'?'#student-invites':'#invite-content');
  await expect(invites).not.toContainText(accounts[role].email);
  await invites.getByRole('button',{name:'查看邀請',exact:true}).click();
  await expect(person.locator('#join-confirm')).toBeEnabled();
  await person.click('#join-confirm');
  await expect(person.locator('#course-strip')).toContainText(role==='student'?'QA lesson':'QA 預約');
  if(role==='parent'){
   await openAction(person,'students','上課約定');
   await expect(person.locator('.visit-list')).toContainText('另收 NT$80');
   await expect(person.locator('#visit-notice')).toBeHidden();
   await person.locator('.visit-list button').getByText('同意').click();
   await expect(person.locator('.visit-list button')).toHaveCount(0);
   await person.locator('#connect-now .connect-close').click();
   await openAction(teacher,'calendar','上課約定');
   await expect(teacher.locator('.visit-list')).toContainText('同意');
   const feeCard=teacher.locator('.visit-list article').filter({hasText:'QA 預約'});
   await feeCard.getByText('納入交通費 NT$80').click();
   await expect(feeCard).toContainText('已選擇納入 NT$80');
   if(bridge)await bridge.checkFee();
   await feeCard.getByRole('button',{name:'撤銷交通費',exact:true}).click();
   await expect(feeCard).toContainText('納入交通費 NT$80');
   console.log('opt in, completed amount, correction, revoke PASS');
   await teacher.locator('#connect-now .connect-close').click();
   await openAction(teacher,'calendar','上課約定');
   const edit=teacher.locator('.visit-list article').filter({hasText:'QA 預約'});
   await edit.locator('select').selectOption('遠距自理');
   await edit.getByText('送出約定').click();
   await expect(edit).toContainText('仍生效的約定');
   await teacher.locator('#connect-now .connect-close').click();
   await openAction(person,'calendar','上課約定');
   await expect(person.locator('.visit-list')).toContainText('遠距自理 ／ 另收 NT$0');
   await person.locator('.visit-list button').getByText('需調整').click();
   await expect(person.locator('.visit-list button')).toHaveCount(0);
   await expect(person.locator('.visit-list')).toContainText('仍生效的約定');
   await person.locator('#connect-now .connect-close').click();
   console.log('guardian acceptance, teacher readback and pending change PASS');
  }
  if(role==='student'){
   await openView(person,'student-teachers');
   const find=person.locator('#journey-actions');
   await find.getByRole('button',{name:'連結認識的老師',exact:true}).click();
   const connect=person.locator('#connect-now');
   await expect(connect.locator('textarea')).toHaveValue(new RegExp('@local[.]invalid'));
   await expect(connect).toContainText('「學生」按「邀請學生或家長」');
   await expect(connect).not.toContainText('老師在首頁');
   await connect.locator('.connect-close').click();
   await find.getByRole('button',{name:'查看課程邀請',exact:true}).click();
   await expect(person.locator('nav [data-view="student-learning"]:visible')).toHaveAttribute('aria-current','page');
   await expect(person.locator('#student-learning-panel #current-teachers')).toBeVisible();
   await expect(person.locator('#student-learning-panel #student-invites')).toBeVisible();
   await openAction(person,'student-learning','我的教材');
  }else{
   await openAction(person,'students','連結認識的老師');
   await expect(person.locator('nav [data-view="find-teacher"]:visible')).toHaveAttribute('aria-current','page');
   await expect(person.locator('#view-find-teacher #v4-connection-card')).toBeVisible();
   await expect(person.locator('#view-find-teacher #v4-account-contact-card')).toBeVisible();
   await person.locator('#journey-actions').getByRole('button',{name:'查看課程邀請',exact:true}).click();
   await expect(person.locator('#guardian-invite-card')).toBeVisible();
   await expect(person.locator('nav [data-view="students"]:visible')).toHaveAttribute('aria-current','page');
   await expect(person.locator('#view-students #view-progress')).toBeVisible();
   await expect(person.locator('#journey-actions').getByText('作業進度',{exact:true})).toBeVisible();
   await openAction(person,'students','孩子的教材');
  }
  const shared=person.locator('.material-hub');
  await expect(shared.getByText('家庭共讀')).toBeVisible();
  await expect(shared.locator('article')).toHaveCount(role==='student'?2:1);
  await expect(shared.locator('form')).toHaveCount(0);
  await shared.locator('.file-toggle').click();
  if(bridge&&role==='student'){
   await expect(shared.getByRole('button',{name:'下載檔案',exact:true})).toHaveCount(0);
   await uploadFixture(person,shared,'繳交作業');
   const result=person.waitForEvent('download',{timeout:7000});
   await shared.getByRole('button',{name:'下載檔案',exact:true}).last().click();
   assert.equal((await result).suggestedFilename(),'QA.png');
   console.log('teacher Drive links, student homework, download (fixture storage and scan) PASS');
  }else await expect(shared.locator('.file-panel [role=status]')).toHaveText('目前沒有檔案');
  await expect(shared.locator('input[type=file]')).toHaveCount(role==='student'?1:0);
  await expect(shared.locator('input[type=checkbox]')).toHaveCount(0);
  await shared.getByText('關閉').click();
  console.log(role,'materials scope PASS');
  if(role==='student'){
   await openAction(teacher,'admissions','開放預約時段');
   const offer=teacher.locator('#connect-now');
   await offer.locator('input[type=text]').fill('QA 預約');
   const date=offer.locator('input[type=date]');
   const tomorrow=await date.inputValue();
   await date.fill(firstDay);
   await offer.getByText('開放此時段').click();
   await expect(offer.locator('[role=status]')).toContainText('時段衝突');
   await date.fill(tomorrow);
   await offer.getByText('開放此時段').click();
   await expect(offer.locator('.slot-list')).toContainText('可預約');
   await offer.locator('.connect-close').click();
   person.on('dialog',d=>d.accept());
   const mockTimes='**/rpc/my_open_times*',mockChoose='**/rpc/choose_time*';
   let stage=0;
   await person.route(mockTimes,route=>route.fulfill({json:[{slot_id:'queue',student_id:'mine',subject:'候補驗收',
    display_name:'QA',day:firstDay,starts:'14:00',ends:'15:00',availability:['waiting','open','reserved'][stage],
    queue_position:stage===0?2:1,priority_until:stage===1?firstDay+'T12:30:00+08:00':null}]}));
   await person.route(mockChoose,route=>{
    assert.deepEqual(route.request().postDataJSON(),{sid:'queue',student:'mine',action:'withdraw'});
    stage=2;return route.fulfill({json:'withdrawn'});
   });
   await openAction(person,'student-calendar','預約課程');
   const queue=person.locator('#connect-now');
   await expect(queue.locator('article')).toContainText('候補第 2 位');
   stage=1;
   await queue.getByRole('button',{name:'更新時段'}).click();
   await expect(queue.locator('article')).toContainText('12:30');
   await queue.getByRole('button',{name:'放棄優先名額'}).click();
   await expect(queue.locator('article')).toContainText('候補優先');
   await queue.locator('.connect-close').click();
   await person.unroute(mockTimes);await person.unroute(mockChoose);
   console.log('student waitlist position, deadline, withdrawal (mock RPC) PASS');
   await openAction(person,'student-calendar','預約課程');
   const book=person.locator('#connect-now');
   await expect(book.locator('.slot-list')).toContainText('QA 預約');
   await book.getByRole('button',{name:'確認預約'}).click();
   await expect(book.locator('.slot-list')).toContainText('已預約');
   await book.locator('.connect-close').click();
   await openView(person,'student-today');
   await expect(person.locator('#course-strip')).toContainText('QA 預約');
   await teacher.reload();
   await expect(teacher.locator('#course-strip')).toContainText('QA 預約');
   await openAction(teacher,'admissions','開放預約時段');
   const bookedSlot=offer.locator('.slot-list article').filter({hasText:'QA 預約'});
   await bookedSlot.getByText('停止開放').click();
   await expect(bookedSlot).toContainText('已預約的課程會保留');
   await bookedSlot.getByText('取消',{exact:true}).click();
   await bookedSlot.getByText('停止開放').click();
   await bookedSlot.getByText('確認停止').click();
   await expect(bookedSlot).toHaveCount(0);
   await offer.locator('.connect-close').click();
   await teacher.reload();
   await expect(teacher.locator('#course-strip')).toContainText('QA 預約');
   await openAction(teacher,'admissions','詢問與試教');
   await teacher.locator('.visit-list input[type=text]').fill('QA 試教');
   await teacher.locator('.visit-list .primary-button').click();
   await expect(teacher.locator('.visit-list')).toContainText('QA 試教');
   await teacher.locator('#connect-now .connect-close').click();
   await openAction(teacher,'calendar','上課約定');
   const visit=teacher.locator('.visit-list article').filter({hasText:'QA 預約'});
   await visit.locator('input[type=text]').fill('大安區');
   await visit.locator('input[type=number]').fill('80');
   await visit.getByText('送出約定').click();
   await expect(visit).toContainText('待確認');
   await teacher.locator('#connect-now .connect-close').click();
   await person.locator('#ops-inbox').click();
   await expect(person.locator('#ops-messages')).toContainText('請確認上課約定');
   await person.locator('#ops-messages').getByText('查看上課約定').click();
   await expect(person.locator('.visit-list')).toContainText('大安區');
   await person.locator('#connect-now .connect-close').click();
   console.log('private trial, teacher proposal and student read PASS');
   await openAction(teacher,'billing','交通與時薪試算');
   const trip=teacher.locator('.travel');
   await expect(trip).toContainText('每堂 NT$1150');
   await trip.locator('select').selectOption({index:3});
   await expect(trip).toContainText('每堂 NT$1050');
   await trip.getByText('關閉',{exact:true}).click();
   await openAction(teacher,'calendar','課堂與簽到');
   const room=teacher.locator('#connect-now article').filter({hasText:'QA 預約'});
   await expect(room).toBeVisible();
   await expect(room.locator('input[type=url],a')).toHaveCount(0);
   await teacher.locator('#connect-now .connect-close').click();
   await openAction(person,'student-calendar','課堂與簽到');
   await expect(book).toContainText('QA 預約');
   await expect(book.locator('a:visible')).toHaveCount(0);
   await expect(book.locator('input')).toHaveCount(0);
   await book.locator('.connect-close').click();
   console.log('attendance only, no video links PASS');
   await openAction(teacher,'billing','課程套票');
   await offer.locator('input:not([type])').fill('QA 月票');
   await offer.getByText('登記套票').click();
   await expect(offer).toContainText('可用 10 堂');
   await offer.getByText('預留一堂').click();
   await expect(offer).toContainText('可用 9 堂 · 預留 1 堂');
   await offer.locator('.connect-close').click();
   console.log('teacher slot to student booking and both calendars PASS');
  }
  await openAction(person,role==='student'?'student-learning':'billing','課程套票');
  await expect(person.locator('#connect-now')).toContainText('可用 9 堂 · 預留 1 堂');
  await expect(person.locator('#connect-now button')).toHaveCount(1);
  await person.locator('#connect-now .connect-close').click();
  console.log(role,'read-only passes PASS');
  const view=role==='student'?'student-learning':'students';
  await openView(person,view);
  const report=person.locator('.learning-report:visible');
  await expect(report).toContainText('這個月尚無已完成');
  await expect(report.locator('select')).toBeVisible();
  assert.ok(await report.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await person.goto(link);
  await expect(person.locator('#join-result')).toContainText('已完成連結');
  await person.close();
  console.log(role,'simulated mail link, wrong account, login, acceptance, replay PASS');
 }
 // Only the disposable WSL kit has the private database socket for moving a lesson into the attendance window.
 if(/^\/home\/ubuntu\/tutor-qa-1218\/temp\/qa\.\w{8}$/.test(process.env.QA_DIR||'')){
  const {execFileSync}=await import('node:child_process');
  execFileSync(process.execPath,['../role-tools/sql.mjs'],{input:`
   do $$ declare t timestamp:=now() at time zone 'Asia/Taipei'; n int;
   begin
    if inet_server_addr() is not null or current_setting('data_directory')<>'${process.env.QA_DIR}/db' then raise exception 'local only';end if;
    update public.lesson_records set lesson_date=t::date,start_time=to_char(least(t,t::date+time '23:58'),'HH24:MI'),
      end_time=to_char(least(t+interval '45 min',t::date+time '23:59'),'HH24:MI')
      where subject='QA 預約' and type='planned';
    get diagnostics n=row_count;
    if n<>1 then raise exception 'fixture mismatch';end if;
   end;$$;`});
  await teacher.route('**/qrcode.min.js',r=>r.abort());
  await teacher.reload();
  await openAction(teacher,'calendar','課堂與簽到');
  const card=teacher.locator('#connect-now article').filter({hasText:'QA 預約'});
  await card.getByText('產生簽到連結與 QR Code').click();
  await expect(card).toContainText('仍可複製連結');
  const field=card.getByLabel('學生簽到連結');
  const old=await field.inputValue();
  await card.getByText('重新產生並停用舊連結').click();
  await expect(field).toHaveValue(/#attend-/);
  const current=await field.inputValue();
  assert.notEqual(old,current);
  assert.ok(current.startsWith(fixture.baseUrl+'/v2/index.html#attend-'));
  await card.getByText('複製簽到連結').click();
  await expect(card).toContainText(/已複製簽到連結|已選取，請手動複製/);
  const attendee=await browser.newPage({viewport:{width:320,height:780}});
  await attendee.goto(fixture.baseUrl+'/v2/index.html');
  await signIn(attendee,accounts.student);
  const dialog=attendee.locator('#connect-now');
  await expect(card.locator('[role=timer]')).toContainText(/剩餘 \d\d:\d\d/);
  for(const [index,url] of [old,current,current].entries()){
   await attendee.goto(url);
   if(index===2){
    await expect(dialog).toContainText('您已完成簽到');
    await expect(dialog.getByText('確認本人簽到')).toHaveCount(0);
   }else if(url===old){
    await expect(dialog).toContainText('簽到碼失效');
   }else{
    await dialog.getByText('確認本人簽到').click();
    await expect(dialog).toContainText('簽到完成');
    await expect(card).toContainText('已簽到',{timeout:15000});
    await expect(field).toHaveCount(0);
   }
   await dialog.locator('.connect-close').click();
  }
  await attendee.close();
  console.log('attendance QR fallback, replacement, student confirmation, teacher readback and replay PASS');
 }
 await teacher.reload();
 await openAction(teacher,'admissions','詢問與試教');
 const trial=teacher.locator('.visit-list article').filter({hasText:'QA 試教'});
 await trial.getByText('轉為正式學生').click();
 await trial.getByLabel('授課科目').fill('QA 數學');
 await trial.getByLabel('正式鐘點費（元）').fill('0');
 await trial.getByText('確認轉正式').click();
 await expect(trial).toContainText('已轉正式');
 await expect(trial.getByText('確認轉正式')).toHaveCount(0);
 if(bridge)await bridge.checkTrial();
 console.log('trial conversion, seat limit and repeat submit PASS');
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
 // Real dialog and HTTP requests in Chromium, synthetic OAuth and Calendar API.
 const cal=await browser.newPage({viewport:{width:390,height:844}});
 cal.setDefaultTimeout(8000);
 await cal.goto(fixture.baseUrl+'/v2/index.html');
 let marker,deleted=0;
 const eid='aa'+'a'.repeat(64);
 await cal.route('https://www.googleapis.com/**',async route=>{
  const req=route.request(),method=req.method();
  if(method==='POST')marker=req.postDataJSON().description;
  if(method==='DELETE'){
   assert.equal(req.headers()['if-match'],'rev1');
   assert.ok(req.url().endsWith('/events/'+eid));
   deleted++;
  }
  const start=firstDay+'T13:00',end=firstDay+'T14:00';
  const event={id:eid,summary:'好好上課 · 課程',etag:'rev1',
   start:{dateTime:start+':00+08:00'},end:{dateTime:end+':00+08:00'},
   extendedProperties:{private:{marker,baseline:start+'/'+end}}};
  await route.fulfill({json:{id:'isolated',description:marker,items:[event]}});
 });
 await cal.evaluate(async()=>{
  window.google={accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:'fixture'})}),hasGrantedAllScopes:()=>true}}};
  const {openCalendar}=await import('/v2/calendar-sync.js');
  window.filtered=true;
  await openCalendar({uid:'fixture',role:'parent',clientId:'fixture',valid:()=>true,lessons:()=>[],reviewMissing:()=>!window.filtered});
 });
 const dialog=cal.locator('#connect-now');
 const compare=dialog.getByText('連線並比對',{exact:true});
 await compare.click();
 await expect(dialog).toContainText('清除篩選');
 const remove=dialog.getByText('僅移除此筆 Google 行程',{exact:true});
 await expect(remove).toHaveCount(0);
 await cal.evaluate(()=>{window.filtered=false});
 await compare.click();
 await expect(remove).toBeVisible();
 cal.once('dialog',d=>d.dismiss());
 await remove.click();assert.equal(deleted,0);
 cal.once('dialog',d=>d.accept());
 await remove.click();
 await expect(dialog).toContainText('已更新');
 assert.equal(deleted,1);
 console.log('calendar filtered parent, dismiss, conditional removal (mock Google) PASS');
 const ops=await browser.newPage({viewport:{width:360,height:820}});
 ops.setDefaultTimeout(7000);
 await ops.route('**/api/center-health',r=>r.fulfill({body:'ready'}));
 await ops.route('**/v5-admin.html',r=>r.fulfill({contentType:'text/html',
  body:readFileSync('v2/v5-admin.html','utf8').replace(/<script[^>]*>[\s\S]*?<\/script>/g,'')}));
 await ops.goto(fixture.baseUrl+'/v2/v5-admin.html#health');
 await ops.evaluate(async()=>{
  const {renderOps,route}=await import('/v2/ops-ui.js');
  document.getElementById('console').classList.remove('hidden');
  window.onhashchange=()=>route(true);
  renderOps({checked_at:new Date().toISOString(),workspaces:[],accounts:[],backups:[],
   health:{expectedTables:99,review:2,lateGrants:1,pendingCancel:0,scheduled:2,late:1}});
 });
 const view=ops.locator('#view');
 await expect(view).toContainText('2 筆 · 先核對寄件備份');
 await expect(view).toContainText('1 筆待查，共 2 筆');
 await view.locator('a[href="#backup"]').click();
 await expect(view).toContainText('0 ／ 99 張');
 await expect(view).toContainText('表數不符');
 await expect(view.locator('.recovery-grid .pending')).toHaveCount(4);
 await ops.evaluate(async()=>{
  const {renderOps}=await import('/v2/ops-ui.js');
  const now=new Date().toISOString(),old=new Date(Date.now()-3*86400000).toISOString();
  const proof={status:'verified',snapshot_at:old,verified_at:now};
  renderOps({checked_at:now,workspaces:[],accounts:[],backups:[],health:{expectedTables:107},
   recovery:{drive:proof,archive:proof,restore:{...proof,status:'failed'}}});
 });
 await expect(view.locator('.recovery-grid .verified')).toHaveCount(1);
 await expect(view.locator('.recovery-grid .verified')).toContainText('Windows 月封存');
 await expect(view).toContainText('請核對快照日期');
 await expect(view).toContainText('驗證失敗');
 await expect.poll(()=>ops.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(view).toContainText('目前無最新快照可比對');
 const matched=await ops.evaluate(async()=>{
  const {matchesAccount,renderOps}=await import('/v2/ops-ui.js');
  const timestamp=new Date(Date.now()-3600000).toISOString(),now=new Date().toISOString();
  const proof={status:'verified',snapshot_at:timestamp,verified_at:now};
  renderOps({checked_at:now,workspaces:[],accounts:[],backups:[{created_at:timestamp,bytes:1024,table_count:109}],health:{expectedTables:109},
   recovery:{drive:proof,archive:proof,restore:{...proof,snapshot_at:new Date(Date.now()-86400000).toISOString()}}});
  const d={code:'abcdef01',tester:'D',email:'t•••@example.invalid'};
  return ['D','rap48-d-student1','test+rap48-d-student1@example.invalid','rap48-a-manager','t•••@example.invalid'].map(q=>matchesAccount(d,q));
 });
 assert.deepEqual(matched,[true,true,true,false,true]);
 await expect(view.locator('.recovery-grid .verified')).toHaveCount(3);
 await expect(view.locator('.recovery-grid .pending')).toContainText('前期已核對');
 await expect(view).toContainText('尚未核對最新快照');
 console.log('admin health and backup (mock counts) PASS');
 if(bridge){
  await bridge.operator(ops);
  await expect(view).toContainText('已備份 1');
  await ops.locator('#menu').click();
  await ops.locator('#rail a[href="#health"]').click();
  await expect(view).toContainText('搜尋與新申請');
  console.log('browser admin capacity with isolated database PASS');
 }
}finally{await browser.close()}
