import {renderOps,resetOps,route,kinds} from './ops-ui.js';
window.addEventListener('hashchange',route);
// V5.1 operator UI: public credentials only; privileged actions stay server-side.
import {level,labels,matches} from './admin-capacity.js';
const $=id=>document.getElementById(id);
const state={client:null,workspaces:[],selected:null,busy:false};
// Keep the persisted plan code `pro`; only human-facing names change to Plus.
const displayPlan=code=>({free:'Free',pro:'Plus',team:'Team'})[code]||'—';
const confirmationPlan=code=>code==='pro'?'PLUS':String(code).toUpperCase();
function showStatus(message,isError=false){
 const status=$('status');
 status.textContent=String(message);
 status.classList.toggle('alert',isError);
}
function metric(label,value){
 const box=document.createElement('div'),caption=document.createElement('span'),
  number=document.createElement('b');
 box.className='metric';caption.textContent=label;number.textContent=String(value);
 box.append(caption,number);
 return box;
}
function current(){
 return state.workspaces.find(w=>w.workspace_id===$('workspace').value)||null;
}
function updateView(){
 const w=current();state.selected=w;
 for(const id of ['grant-form','qa-form']){
  $(id).reset();
  $(id).toggleAttribute('data-locked',!w||(id==='grant-form'&&w.kind==='founder'));
 }
 route();
 $('usage-note').textContent=w?[labels[level(w)],kinds[w.kind]||'既有授權',w.expires?'到期 '+new Date(w.expires).toLocaleDateString('zh-TW'):''].join(' · '):'';
 const root=$('current-plan');
 root.replaceChildren();
 if(!w){
  root.append(metric('工作空間','未選擇'));
  $('grant-phrase').textContent='';
  $('qa-phrase').textContent='';
  $('qa-submit').disabled=true;return;
 }
 root.append(
  metric('方案',displayPlan(w.plan)),
  metric('使用中學生',String(w.student_used)+'／'+String(w.student_limit)),
  metric('老師席次',String(w.teacher_used)+'／'+String(w.teacher_limit)),
  metric('已刪除 QA 可釋放',String(w.qa_deleted_eligible))
 );
 $('duration').querySelector('[value="0"]').disabled=false;
 $('plan').value=w.plan;
 $('extra').value=String(w.extra_student_seats);
 $('qa-count').value=String(w.qa_deleted_eligible);
 const phrase='SET '+confirmationPlan($('plan').value)+' '+w.workspace_id.slice(0,8);
 $('grant-phrase').textContent=phrase;
 $('qa-phrase').textContent='RELEASE QA '+w.qa_deleted_eligible+' '+w.workspace_id.slice(0,8);
 $('qa-submit').disabled=state.busy||Number(w.qa_deleted_eligible)<1;
}
function populate(workspaces){
 state.workspaces=Array.isArray(workspaces)?workspaces:[];
 const all=state.workspaces;
 const count=k=>all.filter(w=>level(w)===k).length;
 $('totals').replaceChildren(metric('工作空間',all.length),metric('已額滿或超額',count('full')),
  metric('八成至未滿',count('near')),metric('待核對',count('unknown')),
  metric('可釋放 QA 名額',all.reduce((n,w)=>n+Number(w.qa_deleted_eligible||0),0)));
 $('stamp').textContent=(state.environment==='production'?'正式環境':'隔離預覽')+' · 更新於 '+new Date().toLocaleString('zh-TW');
 renderWorkspaceOptions();
}
function renderWorkspaceOptions(){
 const selected=$('workspace').value,select=$('workspace');
 const query=$('workspace-search').value.trim().toLocaleLowerCase();
 const filtered=state.workspaces.filter(w=>matches(w,query,$('filter-plan').value,$('filter-usage').value));
 $('matches').textContent=filtered.length?'符合 '+filtered.length+' 個工作空間':'查無符合條件的工作空間';
 select.replaceChildren(new Option('請選擇工作空間',''));
 for(const w of filtered){
  const option=document.createElement('option');
  option.value=w.workspace_id;
  option.textContent=String(w.workspace_name||'未命名')+' · '+w.workspace_id.slice(0,8);
  select.append(option);
 }
 if(filtered.some(w=>w.workspace_id===selected))select.value=selected;
 updateView();
}
async function getToken(){
 const {data,error}=await state.client.auth.getSession();
  if(error||!data?.session?.access_token)throw Error('請先登入系統管理者帳號');
 return data.session.access_token;
}
async function request(method,payload){
 const token=await getToken();
 const response=await fetch('/api/v5-admin'+(method==='GET'?'?ops=1':''),{
  method,credentials:'omit',cache:'no-store',redirect:'error',
  headers:{authorization:'Bearer '+token,
   ...(payload?{'content-type':'application/json'}:{})},
  ...(payload?{body:JSON.stringify(payload)}:{})
 });
 const result=await response.json().catch(()=>null);
 if(!response.ok){
  const reason=result?.error||'操作失敗';
  if(response.status===401)throw Error('登入已過期，請重新登入');
  if(response.status===403)throw Error('此帳號沒有系統管理權限');
  if(response.status===404)throw Error('管理 API 尚未在此環境開放');
  if(response.status===409)throw Error('資料可能已變動，請重新整理狀態，確認是否已套用');
  throw Error(reason);
 }
 return result;
}
function clearConsole(){
 $('console').classList.add('hidden');
 resetOps();
 state.workspaces=[];
 $('workspace').replaceChildren();
 $('workspace-search').value='';
 $('totals').replaceChildren();
 updateView();
}
async function refresh(outcome='',failed=false){
 if(!state.client)return;
 if(state.busy)return;
 state.busy=true;
 $('console').inert=true;
 showStatus('正在讀取工作空間及名額…');
 try{
  const result=await request('GET');
  if(!Array.isArray(result?.workspaces))throw Error('管理資料格式錯誤');
  if(!result.ops)throw Error('尚未取得營運資料');
  populate(result.workspaces.map(w=>({...w,...result.ops.access?.[w.workspace_id]})));
  renderOps(result.ops,state.workspaces,metric,mutate);
  $('console').classList.remove('hidden');
  showStatus(outcome||'已核對系統管理者身分。',failed);
 }catch(err){
  clearConsole();
  showStatus([outcome,err.message||'無法讀取管理資料'].filter(Boolean).join(' '),true);
 }finally{
  state.busy=false;
  $('console').inert=false;
  $('qa-submit').disabled=!(current()?.qa_deleted_eligible>0);
 }
}
async function mutate(payload,form){
 if(state.busy)return;
 state.busy=true;
 $('console').inert=true;
 showStatus('正在處理管理操作，請勿重複提交…');
 let outcome='伺服器已受理，請核對最新用量。',failed=false;
 try{await request('POST',payload)}
 catch(err){outcome=err.message||'操作失敗';failed=true}
 finally{state.busy=false}
 await refresh(outcome,failed);
}
for(const id of ['filter-plan','filter-usage'])$(id).addEventListener('change',renderWorkspaceOptions);
for(const id of ['grant-kind','duration'])$(id).addEventListener('change',()=>{
 $('grant-confirm').value='';
 const trial=$('grant-kind').value==='trial';
 $('duration').querySelector('[value="0"]').disabled=trial;
 if(trial&&$('duration').value==='0')$('duration').value='7';
});
$('extra').addEventListener('input',()=>{$('grant-confirm').value=''});
$('workspace').addEventListener('change',updateView);
$('workspace-search').addEventListener('input',renderWorkspaceOptions);
$('plan').addEventListener('change',()=>{
 const w=current();if(!w)return;
 $('grant-phrase').textContent='SET '+confirmationPlan($('plan').value)+' '+w.workspace_id.slice(0,8);
 $('grant-confirm').value='';
});
$('reload').addEventListener('click',()=>void refresh());
$('grant-form').addEventListener('submit',event=>{
 event.preventDefault();
 const w=current();if(!w||w.kind==='founder')return;
 const plan=$('plan').value,extra=Number($('extra').value);
 const phrase=$('grant-phrase').textContent;
 if($('grant-confirm').value!==phrase){showStatus('確認文字不符，尚未提交',true);return}
 if($('grant-kind').value==='trial'&&Number($('duration').value)===0){showStatus('試用必須選擇期限',true);return}
 void mutate({
  action:'grant',workspace_id:w.workspace_id,plan,revision:w.revision,kind:$('grant-kind').value,days:Number($('duration').value),
  extra_students:extra,reason:$('grant-reason').value,
  confirm:$('grant-confirm').value
 },event.currentTarget);
});
$('qa-form').addEventListener('submit',event=>{
 event.preventDefault();const w=current();if(!w)return;
 const expected=Number(w.qa_deleted_eligible),phrase=$('qa-phrase').textContent;
 if(expected<1||$('qa-confirm').value!==phrase){
  showStatus('沒有可釋放名額，或確認文字不符',true);return;
 }
 void mutate({
  action:'release_qa',workspace_id:w.workspace_id,
  expected_count:expected,reason:$('qa-reason').value,
  confirm:$('qa-confirm').value
 },event.currentTarget);
});
(async()=>{
 const config=await window.V4_CONFIG_READY;
 const preview=config?.environment==='preview'&&config.isolated===true&&
  config.projectRef!=='vctisuglfoxyuwlvyjee'&&window.location.hostname.endsWith('.vercel.app');
 const production=config?.environment==='production'&&config.isolated===false&&
  config.projectRef==='vctisuglfoxyuwlvyjee'&&window.location.hostname==='tutor.rapid4grad.com';
 if(!preview&&!production){
  showStatus('管理介面尚未在此環境開放。',true);
  return;
 }
 if(!window.supabase?.createClient){showStatus('登入元件無法載入',true);return}
 state.environment=config.environment;
 state.client=window.supabase.createClient(config.url,config.publishableKey);
 state.client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(event==='SIGNED_IN'&&state.uid&&session?.user?.id!==state.uid)){
   clearConsole();
   location.reload();
  }
  state.uid=session?.user?.id;
 });
 window.addEventListener('pagehide',clearConsole);
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 await refresh();
})();
