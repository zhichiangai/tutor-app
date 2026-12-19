import {chromium,expect} from '@playwright/test';
const browser=await chromium.launch({executablePath:process.env.TMPDIR+'/chromium',args:['--disable-gpu']});
try{
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:780},serviceWorkers:'block'});
  page.on('pageerror',e=>console.log(e.message,e.stack?.slice(0,180)));
  page.on('dialog',d=>d.accept());
  let denied=false;
  await page.route('**/*',r=>{
   const path=new URL(r.request().url()).pathname.slice(1);
   if(['v5-admin.html','v5-admin-ui.js','admin-capacity.js','ops-ui.js','ops-finance.js','ops.css'].includes(path))
    return r.fulfill({path,contentType:path.endsWith('css')?'text/css':path.endsWith('html')?'text/html':'text/javascript'});
   if(path==='v4-config.js')return r.fulfill({contentType:'text/javascript',body:`
    window.V4_CONFIG_READY={environment:'preview',isolated:true,projectRef:'fixture'};
    window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{access_token:'fixture'}}})}})};`});
   if(path==='api/v5-admin'){
    if(denied)return r.fulfill({status:403,json:{}});
    if(r.request().method()==='POST')return r.fulfill({status:409,json:{}});
    return r.fulfill({json:{scope:new URL(r.request().url()).searchParams.get('center'),date:'2026-12-18',checked_at:new Date().toISOString(),audit:[],news:[],costs:[],calendar:[],backups:[],users:1000,orders:[],tickets:[],accounts:Array.from({length:1000},(_,i)=>({id:String(i),code:'fixture-'+i,roles:i===2?['teacher','student']:[],learning:i===2?['alpha']:[],configured:i!==2,tester:i===2?'A':null,email:'a•••@example.test'})),workspaces:['alpha','beta'].map((name,i)=>({
     workspace_id:name,workspace_name:name,plan:'free',student_used:2+i,student_limit:2,
     teacher_used:1,teacher_limit:1,extra_student_seats:0,qa_deleted_eligible:0
    }))}});
   }
   return r.fulfill({body:'',contentType:'text/javascript'});
  });
  const start=Date.now();
  await page.goto('https://console-fixture.vercel.app/v5-admin.html');
  const el=id=>page.locator('#'+id);
  await expect(el('console')).toBeVisible();
  console.log('dashboard-ms',width,Date.now()-start);
  const links=await page.locator('nav a').evaluateAll(a=>a.map(x=>x.hash.slice(1)));
  for(const key of [...new Set(links),'spaces']){
   if(await el('menu').isVisible())await el('menu').click();
   await page.locator('nav a[href="#'+key+'"]').click();
   await expect(page.locator('nav a[aria-current]')).toHaveAttribute('href','#'+key);
   await expect(page.locator('body')).toHaveJSProperty('scrollWidth',width);
   console.log(key);
   if(key==='people'){
    await expect(el('accounts').locator('tbody tr')).toHaveCount(50);
    for(const filter of ['dual','learning','unconfirmed']){
     await el('roleFilter').selectOption(filter);
     await expect(el('accounts').locator('tbody tr')).toHaveCount(1);
     await expect(el('accounts')).toContainText('fixture-2');
    }
    await el('roleFilter').selectOption('');
    await el('lookup').fill('測試 A');
    await expect(el('accounts')).toContainText('fixture-2');
    await el('lookup').fill('fixture-999');
    await expect(el('accounts').locator('tbody tr')).toHaveCount(1);
   }
   if(key==='tools'){
    await page.locator('#sim summary').click();
    for(const name of ['首次付款','續訂','扣款失敗','重送通知','退還最近款項','取消續訂'])
     await page.getByRole('button',{name,exact:true}).click();
    await expect(el('sim')).toContainText('淨額 NT$ 99 · 未訂閱 · 失敗 1 次');
   }
  }
  await expect(el('grant-form')).toBeHidden();
  await el('workspace').selectOption('alpha');
  await el('grant-confirm').fill('SET FREE alpha');
  await el('workspace').selectOption('beta');
  await expect(el('grant-confirm')).toHaveValue('');
  await expect(el('usage-note')).toContainText('額滿');
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth',width);
  await el('grant-reason').fill('test fixture only');
  await el('grant-confirm').fill('SET FREE beta');
  await el('grant-form').locator('button').click();
  await expect(el('status')).toContainText('資料可能已變動');
  await el('filter-usage').selectOption('near');
  await expect(el('matches')).toContainText('查無');
  await expect(el('grant-form')).toBeHidden();
  denied=true;
  await el('reload').click();
  await expect(el('console')).toBeHidden();
  await expect(el('workspace')).toBeEmpty();
  console.log(width,'PASS');
  await page.close();
 }
}finally{await browser.close()}
