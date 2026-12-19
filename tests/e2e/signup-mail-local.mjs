import {chromium,expect} from '@playwright/test';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
assert.equal(process.env.V4_E2E_LOCAL,'1');
assert.equal(process.env.GOTRUE_MAILER_AUTOCONFIRM,'false');
const email=randomUUID()+'@local.invalid';
const role=process.argv[2];
assert.ok(['student','parent'].includes(role));
const teacher=randomUUID(),workspace=randomUUID(),student=randomUUID(),invite=randomUUID();
function sql(input){
 return execFileSync(process.execPath,['../role-tools/sql.mjs'],{input,encoding:'utf8',stdio:'pipe'}).trim();
}
const table=role==='student'?'student_invites':'guardian_invites';
const linked=()=>sql("select exists(select from public."+(role==='student'?'student_links':'student_guardians')+" where student_id='"+student+"')");
const messages=[];
const smtp=createServer(socket=>{
 let raw='',body=null;
 socket.on('error',()=>{});
 socket.write('220 local.invalid SMTP\r\n');
 socket.on('data',chunk=>{
  raw+=chunk;
  while(raw.includes('\r\n')){
   const i=raw.indexOf('\r\n'),line=raw.slice(0,i);raw=raw.slice(i+2);
   if(body!==null){
    if(line!=='.'){body+=line+'\r\n';continue}
    messages.push(body);body=null;
   }else if(/^DATA$/i.test(line)){body='';socket.write('354 Continue\r\n');continue}
   else if(/^QUIT/i.test(line)){socket.end('221 Bye\r\n');return}
   else if(/^RCPT/i.test(line)&&!line.includes('<'+email+'>')){socket.end('550 Unknown\r\n');return}
   socket.write('250 OK\r\n');
  }
 });
});
await new Promise(resolve=>smtp.listen(59025,'127.0.0.1',resolve));
let browser,stage='launch';
try{
 stage='invite fixture';
 sql(`insert into auth.users(id,email) values('${teacher}','${teacher}@local.invalid');
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured)
 values('${teacher}','QA','teacher',array['teacher'],true) on conflict(id) do nothing;
 insert into public.workspaces(id,owner_id) values('${workspace}','${teacher}');
 insert into public.students(id,teacher_id,workspace_id,name,hourly_rate) values('${student}','${teacher}','${workspace}','QA',400);
 insert into public.${table}(id,teacher_id,student_id,email) values('${invite}','${teacher}','${student}','${email}');
 select true`);
 stage='browser';
 browser=await chromium.launch({executablePath:process.env.TMPDIR+'/chromium',args:['--disable-gpu']});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.route('**/*',r=>/^http:\/\/127\.0\.0\.1:(3000|54321|59991)\//.test(r.request().url())?r.continue():r.abort());
 context.setDefaultTimeout(7500);
 const page=await context.newPage();
 stage='signup';
 await page.goto('http://127.0.0.1:3000/v2/index.html#join-'+role+'-'+invite);
 await page.click('#email-mode');
 await page.fill('#email-login-email',email);
 await page.fill('#email-login-password',randomUUID()+'Aa1');
 await page.click('#email-login-submit');
 stage='pending';
 await expect(page.locator('#email-login-hint')).toContainText('驗證信');
 await expect(page.locator('#first-journey')).toHaveCount(0);
 assert.equal(messages.length,1);
 stage='mail';
 const decoded=messages[0].replace(/=\r\n/g,'').replace(/=([0-9A-F]{2})/g,(_,x)=>String.fromCharCode(parseInt(x,16))).replaceAll('&amp;','&');
 const link=new URL(decoded.match(/href="([^"]+)"/i)[1]);
 assert.equal(link.origin,'http://127.0.0.1:59991');
 assert.equal(link.pathname,'/verify');
 assert.equal(link.searchParams.get('type'),'signup');
 const tab=await context.newPage();
 stage='confirmation';
 await tab.goto(link.href);
 await expect(tab.locator('#first-journey')).toBeVisible({timeout:10000});
 assert.equal(new URL(tab.url()).pathname,'/v2/index.html');
 assert.equal(new URL(tab.url()).searchParams.has('code'),false);
 stage='preferences';
 await expect(tab.locator('#first-journey input[value="'+role+'"]')).toBeChecked();
 await expect(tab.locator('#first-journey input:checked')).toHaveCount(1);
 const configured=()=>sql("select exists(select from public.profiles p join auth.users u on u.id=p.id where u.email='"+email+"' and p.roles_configured)");
 assert.equal(configured(),'f');
 await tab.click('#first-journey .primary-button');
 await tab.click('#first-journey .primary-button');
 await expect(tab.locator('#first-journey')).not.toBeVisible();
 stage='review';
 await expect(tab.locator('#join-confirm')).toBeVisible();
 assert.equal(configured(),'t');
 assert.equal(linked(),'f');
 await tab.click('#join-confirm');
 await expect(tab.locator('#join-review')).not.toBeVisible();
 assert.equal(linked(),'t');
 stage='returning';
 await tab.reload();
 await expect(tab.locator('#journey-actions')).toBeVisible();
 await expect(tab.locator('#first-journey')).toHaveCount(0);
 await expect(tab.locator('#join-review')).not.toBeVisible();
 assert.equal(messages.length,1);
 console.log('PASS local GoTrue SMTP, new tab confirmation and explicit invite acceptance',role);
}catch(e){console.error('FAIL',stage,e.name,'messages',messages.length);process.exitCode=1}
finally{await browser?.close();smtp.close()}
