import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const app=read('v2/app.js').replace(/\r\n/g, '\n');
const config=read('v2/v4-config.js');
const html=read('v2/index.html');
const css=read('v2/style.css');

test('payment currency preserves cents without adding .00 to whole amounts', () => {
 const expr=app.match(/^const money = (.+);$/m);
 assert.ok(expr,'money formatter exists');
 const money=vm.runInNewContext(expr[1]);
 assert.equal(money(500),'NT$ 500');
 assert.equal(money('500.50'),'NT$ 500.50');
 assert.equal(money('0.01'),'NT$ 0.01');
});

test('history filters visible payment batches by the chosen payment or receipt date range', () => {
 const source=app.match(/function renderPaymentHistory\(\)\{[\s\S]*?\n\}/);
 assert.ok(source,'history renderer exists');
 const dom={
  '#billing-export-start':{value:''},'#billing-export-end':{value:''},
  '#payment-history-scope':{textContent:''},'#payment-batch-history':{innerHTML:''}
 };
 const batches=[
  {id:'jan-course-feb-payment',period_start:'2026-01-01',period_end:'2026-01-31',paid_on:'2026-02-03',received_on:'2026-02-04'},
  {id:'feb',period_start:'2026-02-09',period_end:'2026-02-09',paid_on:'2026-02-10',received_on:null},
  {id:'outside',period_start:'2026-01-01',period_end:'2026-01-02',paid_on:'2026-03-01',received_on:'2026-03-01'}
 ];
 const ctx={
  state:{month:new Date(2026,1,1)},Date,
  dateKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')},
  visiblePaymentBatches:()=>batches,
  billingDateInRange(value,start,end){return /^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&value>=start&&value<=end},
  paymentHistoryHTML:rows=>rows.map(r=>r.id).join(','),
  $:selector=>dom[selector]
 };
 vm.runInNewContext(source[0]+'\nrenderPaymentHistory();',ctx);
 assert.equal(dom['#billing-export-start'].value,'2026-02-01');
 assert.equal(dom['#billing-export-end'].value,'2026-02-28');
 assert.equal(dom['#payment-batch-history'].innerHTML,'jan-course-feb-payment,feb');
 assert.match(dom['#payment-history-scope'].textContent,/2026-02-01 至 2026-02-28/);
});

test('Preview config fails closed with helpful wording on 503 or network failure', async () => {
 async function run(fetch){
  const window={location:{hostname:'preview-example.vercel.app',protocol:'https:'},fetch};
  vm.runInNewContext(config,{window});
  assert.equal(await window.V4_CONFIG_READY,null);
  return window.V4_CONFIG_ERROR;
 }
 for(const fetch of [async()=>({ok:false,status:503}),async()=>{throw Error('Failed to fetch')}]) {
  const error=await run(fetch);
  assert.match(error,/Preview 尚未設定隔離測試資料庫/);
  assert.doesNotMatch(error,/Failed to fetch/);
 }
});

test('Preview denial can be dismissed read-only, regular unauthenticated login still guards Escape', () => {
 assert.match(html,/id="login-preview-dismiss"/);
 assert.match(html,/id="preview-readonly-banner"/);
 assert.match(css,/preview-readonly \.app-shell\{pointer-events:auto/);
 assert.match(app,/if\(previewBackendUnavailable\(\)\)\{enterPreviewReadOnly\(\)/);
 assert.match(app,/if\(!activeUser\)ev\.preventDefault\(\)/);
 assert.match(app,/\$\("#login-retry"\)\.hidden=!failed\|\|previewUnavailable/);
});

test('teacher period modal excludes tagged QA when hidden and ignores stale month preferences', () => {
 const fn=app.match(/function periodStudents\(\)\{[\s\S]*?\n\}/)[0];
 const rows=[{id:'real'},{id:'qa',is_qa:true}];
 const ctx={visibleStudents:()=>rows,state:{role:'teacher',showQaAccounting:false},directReceiptKey:null};
 const current=()=>vm.runInNewContext(fn+'\nperiodStudents();',ctx).map(x=>x.id);
 assert.deepEqual(current(),['real']);
 ctx.state.showQaAccounting=true;
 assert.deepEqual(current(),['real','qa']);
 ctx.directReceiptKey='receipt';
 assert.deepEqual(current(),['real']);
 ctx.state.role='parent';ctx.directReceiptKey=null;
 assert.deepEqual(current(),['real']);
 ctx.state.role='student';
 assert.equal(current().length,0);
 assert.match(app,/validSavedDates=last\.start\?\.slice\(0,7\)===currentMonth/);
 assert.match(app,/validSavedDates\?last\.start/);
 assert.match(app,/validSavedDates\?last\.end/);
 assert.match(html,/id="payment-history-scope"/);
});

test('Preview allows navigation and month buttons but disables native write controls', () => {
 const source=app.match(/const PREVIEW_SAFE_BUTTONS=[^\n]+\nfunction isPreviewSafeControl\([\s\S]*?\n\}\nfunction applyPreviewReadOnlyControls\([\s\S]*?\n\}/);
 assert.ok(source,'readonly controls implementation exists');
 const controls=[
  {id:'nav',tagName:'BUTTON',safe:true},
  {id:'month',tagName:'BUTTON',safe:true},
  {id:'create',tagName:'BUTTON',safe:false},
  {id:'pay',tagName:'BUTTON',safe:false},
  {id:'amount',tagName:'INPUT',safe:false}
 ].map(p=>({...p,disabled:null,title:'',attributes:{},
   matches(){return this.safe},
   setAttribute(k,v){this.attributes[k]=v},
   removeAttribute(k){delete this.attributes[k]}}));
 const calendarCell={tabIndex:0,attributes:{},setAttribute(k,v){this.attributes[k]=v}};
 const document={
  body:{classList:{contains:()=>true}},
  querySelectorAll(q){return q.includes('[data-day]')?[calendarCell]:controls}
 };
 vm.runInNewContext(source[0]+'\napplyPreviewReadOnlyControls();',{document});
 assert.equal(controls[0].disabled,false);
 assert.equal(controls[1].disabled,false);
 for(const control of controls.slice(2)){
  assert.equal(control.disabled,true,control.id);
  assert.equal(control.attributes['aria-disabled'],'true',control.id);
 }
 assert.equal(calendarCell.tabIndex,-1);
 assert.equal(calendarCell.attributes['aria-disabled'],'true');
});

test('Preview capture gate blocks write clicks and submissions before app handlers', () => {
 assert.match(app,/document\.addEventListener\("click",ev=>\{[\s\S]*?ev\.stopImmediatePropagation\(\);\s*\},true\);/);
 assert.match(app,/document\.addEventListener\("submit",ev=>\{[\s\S]*?ev\.preventDefault\(\);ev\.stopImmediatePropagation\(\);\s*\},true\);/);
 assert.match(app,/function setView\(view\)\{[\s\S]*?applyPreviewReadOnlyControls\(\);/);
 assert.match(app,/function moveMonth\(offset\)\{[^\n]+applyPreviewReadOnlyControls\(\)/);
 assert.doesNotMatch(css,/preview-readonly \.app-shell\{pointer-events:none/);
});

test('payment dates are clearly reported vs bank-verified and QA is visibly distinguished',()=>{
 assert.match(app,/家長回報付款日期/);
 assert.match(app,/老師登錄收款日期/);
 assert.match(app,/系統確認狀態，銀行實際入帳應由老師核對/);
 assert.match(app,/QA 測試紀錄 · 不列入正式入帳／應收統計/);
 assert.doesNotMatch(app,/家長實際付款：/);
 assert.doesNotMatch(app,/老師實際收款：/);
});

test('QA-PREVIEW-01 reveals only the explicit signed-out no-data shell',()=>{
 assert.match(css,/body\.preview-readonly\.login-required \.app-shell>\.sidebar/);
 assert.match(css,/body\.preview-readonly\.login-required \.app-shell>\.main-content/);
 assert.match(css,/body\.preview-readonly\.login-required \.app-shell>\.mobile-nav\{visibility:visible/);
 assert.match(app,/function enterPreviewReadOnly\(\)\{\s*if\(!previewBackendUnavailable\(\)\)return;/);
 assert.match(app,/clearUserSessionState\(\);\s*activeUser=null;\s*previewShellMode="personal";/);
 assert.match(app,/if\(!identified\)\{renderPreviewReadOnlyShell\(\);return\}/);
 assert.match(app,/function renderPreviewReadOnlyShell\(\)\{\s*if\(!previewBackendUnavailable\(\)\|\|!document\.body\.classList\.contains\("preview-readonly"\)\)return;/);
 assert.match(html,/id="preview-plan-panel"/);
 assert.match(html,/id="preview-team-panel"/);
});
test('QA-PREVIEW-01 permits only visual Team navigation and retains write interception',()=>{
 assert.match(app,/const PREVIEW_SAFE_BUTTONS='\[data-view\], \[data-team-section\]/);
 assert.match(css,/preview-readonly\.preview-team-shell \.side-nav \.nav-team\{display:flex!important\}/);
 assert.match(css,/preview-readonly\.preview-team-shell #view-settings \.settings-grid\{display:none!important\}/);
 assert.match(app,/if\(document\.body\.classList\.contains\("preview-readonly"\)\&\&previewBackendUnavailable\(\)\)/);
 assert.match(app,/ev\.preventDefault\(\);ev\.stopImmediatePropagation\(\);/);
 assert.doesNotMatch(app.slice(app.indexOf('function renderPreviewReadOnlyShell'),app.indexOf('function canDismissAccountModal')),/client\.from\(|client\.rpc\(|auth\.signIn/);
});

test('no-data Preview prices are absent from shared HTML and created only by the guarded renderer',()=>{
 assert.doesNotMatch(html,/NT\$99|NT\$399/,'student and unauthenticated DOM must not contain subscription prices');
 assert.match(html,/id="preview-plans" class="preview-plans"/);
 const source=app.slice(app.indexOf('function renderPreviewReadOnlyShell(){'),
  app.indexOf('function selectPreviewShellMode(',app.indexOf('function renderPreviewReadOnlyShell(){')));
 assert.match(source,/if\(!previewBackendUnavailable\(\)\|\|!document\.body\.classList\.contains\("preview-readonly"\)\)return/);
 assert.match(source,/const showPlan=!team&&state\.view==="settings"/);
 assert.match(source,/planRoot\.replaceChildren\(\)/);
 assert.match(source,/if\(showPlan\)\{/);
 assert.match(source,/NT\$99／月/);
 assert.match(source,/NT\$399／月/);
});
