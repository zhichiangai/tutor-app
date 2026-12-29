// V5.1: read-only plan and cumulative quota display.
// Plan changes are ONLY allowed through privileged audited backend operations.
const PLAN_TEXT={
 free:{name:'Free',price:'免費',student:2,teacher:1},
 pro:{name:'Plus',price:'NT$99／月',student:20,teacher:1},
 team:{name:'Team',price:'NT$399／月',student:100,teacher:10}
};
const safeNumber=value=>{
 const n=Number(value);
 return Number.isSafeInteger(n)&&n>=0?n:0;
};
const PLAN_RANK={free:0,pro:1,team:2};
export function createV5PlanUI({getClient,getUser,getRole,isReady}){
 let generation=0,owner='',data=null,status='idle';
 const $=id=>document.getElementById(id);
 let checkoutBusy=false;
 function checkoutMessage(message){
  const root=$('v5-plan-content');if(!root)return;
  let note=root.querySelector('[data-checkout-message]');
  if(!note){note=document.createElement('p');note.dataset.checkoutMessage='true';note.className='helper-note';root.append(note);}
  note.textContent=String(message);
 }
 function clear(){
  generation++;owner='';data=null;status='idle';
  const content=$('v5-plan-content');
  if(content)content.replaceChildren();
  const card=$('v5-plan-card');
  if(card)card.classList.add('hidden');
 }
 function appendPlanOptions(root,currentPlan=null){
  const details=document.createElement('details');
  const label=document.createElement('summary');
  label.textContent=globalThis.location?.hostname==='tutor.rapid4grad.com'?'比較方案與名額':'升級方案';
  details.append(label);
  const options=document.createElement('div');
  options.className='v5-plan-options';
  for(const [key,item] of Object.entries(PLAN_TEXT)){
   const cardEl=document.createElement('div');
   cardEl.className='v5-plan-option'+(key===currentPlan?' current':'');
   const head=document.createElement('strong');
   head.textContent=item.name+(key===currentPlan?' · 目前使用':'');
   const price=document.createElement('span');
   price.textContent=item.price;
   const limits=document.createElement('small');
   limits.textContent='同時使用中的學生 '+item.student+' 人 · 老師 '+item.teacher+' 位';
   const action=document.createElement('button');
   action.type='button';action.className='secondary-button';
   const isCurrent=key===currentPlan;
   const isUpgrade=!isCurrent&&PLAN_RANK[key]>PLAN_RANK[currentPlan||'free'];
   action.textContent=isCurrent?'目前方案':isUpgrade?'升級至'+item.name:'較低方案';
   const closed=globalThis.location?.hostname==='tutor.rapid4grad.com';
   action.disabled=closed||!isUpgrade;
   if(closed&&isUpgrade)action.textContent='封閉測試中';
   if(isUpgrade&&!closed){
    action.setAttribute('data-plan-checkout',key);
    action.setAttribute('aria-label','升級至'+item.name+'，每月'+item.price);
   }
   const fit=document.createElement('p');
   fit.textContent={free:'剛開始接家教 · 分享個人名片、試教與排課',pro:'穩定經營 · 擴充學生名額，保留原有課程與名片',team:'多人協作 · 團隊介紹、老師指派、代課與團隊帳務'}[key];
   cardEl.append(head,price,fit,limits,action);
   options.append(cardEl);
  }
  details.append(options);
  const footer=document.createElement('p');
  footer.className='helper-note';
  footer.textContent='封閉測試期間不扣款。年繳規劃為 Plus NT$990、Team NT$3,990，尚未開放購買。';
  details.append(footer);
  root.append(details);
 }
 async function startCheckout(planCode){
  if(globalThis.location?.hostname==='tutor.rapid4grad.com'||checkoutBusy||!['pro','team'].includes(planCode)||!isReady()||
    !getUser()?.id||getRole()!=='teacher')return;
  const client=getClient();
  if(!client){checkoutMessage('付款服務尚未準備完成，請稍後再試。');return}
  checkoutBusy=true;
  try{
   const {data:sessionData,error:sessionError}=await client.auth.getSession();
   const token=sessionData?.session?.access_token;
   if(sessionError||!token)throw Error('登入狀態已過期，請重新登入。');
   const response=await fetch('/api/ecpay-checkout',{
    method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({plan_code:planCode})
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok)throw Error(response.status===503?
    '付款服務尚未完成設定，方案尚未變更。':result?.error||'目前無法開始付款。');
   let gateway;
   try{gateway=new URL(result?.gateway||'')}catch{}
   if(!gateway||gateway.protocol!=='https:'||
     !['payment.ecpay.com.tw','payment-stage.ecpay.com.tw'].includes(gateway.hostname)||
     gateway.pathname!=='/Cashier/AioCheckOut/V5'||
     !result?.fields||typeof result.fields!=='object')throw Error('付款服務回覆格式不正確。');
   const form=document.createElement('form');form.method='post';form.action=result.gateway;
   form.acceptCharset='UTF-8';form.hidden=true;
   for(const [name,value] of Object.entries(result.fields)){
    const input=document.createElement('input');input.type='hidden';
    input.name=name;input.value=String(value);form.append(input);
   }
   document.body.append(form);form.submit();
  }catch(error){checkoutMessage(error?.message||'目前無法開始付款。')}
  finally{checkoutBusy=false}
 }
 function render(){
  const card=$('v5-plan-card'),root=$('v5-plan-content');
  if(!card||!root)return;
  const show=Boolean(isReady()&&getUser()?.id&&getRole()==='teacher');
  card.classList.toggle('hidden',!show);
  if(!show){root.replaceChildren();return}
  if(status==='loading'&&!data){
   root.textContent='正在讀取會員方案及名額…';
   return;
  }
  if(status==='unavailable'||status==='error'||!data){
   root.replaceChildren();
   const note=document.createElement('p');
   note.className='section-sub';
   note.textContent=status==='unavailable'?
    '方案後端尚未啟用，以下為方案介紹；目前使用方案及名額尚無法確認。現有課程與帳務可繼續使用。':
    status==='error'?
    '暫時無法讀取目前方案及名額，以下僅供方案介紹。請重新進入設定頁再試。':
    '建立家教空間後，即可查看目前方案及學生名額。以下為方案介紹。';
   root.append(note);
   appendPlanOptions(root);
   return;
  }
  const plan=PLAN_TEXT[data.plan];
  if(!plan){root.textContent='方案設定未完成，請聯絡管理員。';return}
  const used=safeNumber(data.student_used),limit=safeNumber(data.student_limit);
  const teacherUsed=safeNumber(data.teacher_used),teacherLimit=safeNumber(data.teacher_limit);
  root.replaceChildren();
  const summary=document.createElement('div');
  summary.className='v5-plan-summary';
  const strong=document.createElement('strong');
  strong.textContent='目前方案：'+plan.name+' · '+plan.price;
  const student=document.createElement('p');
  student.textContent='同時使用中的學生 '+used+'／'+limit+' 人';
  const teachers=document.createElement('p');
  teachers.textContent='老師席次 '+teacherUsed+'／'+teacherLimit+' 位（包含管理者）';
  const note=document.createElement('p');
  note.className='section-sub';
  note.textContent=used>=limit?
   '學生名額已滿；封存學生會保留課程紀錄並釋出名額，恢復學生會重新計入。':
   '只有未封存的學生計入名額；永久刪除會刪除其相關課程與付款紀錄。';
  summary.append(strong,student,teachers,note);
  if(used>=limit){
   const action=document.createElement('p');
   action.className='v5-quota-next-step';
   action.setAttribute('role','status');
   action.textContent=globalThis.location?.hostname==='tutor.rapid4grad.com'
    ?'可封存不再授課的學生以釋出名額。封測期間未開放購買，如需更多名額，請從設定提供使用回饋。'
    :'下一步：封存不再授課的學生以釋出名額，或升級方案以增加使用中的學生名額。';
   summary.append(action);
  }
  root.append(summary);

  appendPlanOptions(root,data.plan);
 }
 const planRoot=$('v5-plan-content');
 if(typeof planRoot?.addEventListener==='function')planRoot.addEventListener('click',event=>{
  const button=event.target.closest('[data-plan-checkout]');
  if(button)void startCheckout(button.dataset.planCheckout);
 });
 async function refresh(){
  const id=getUser()?.id;
  const turn=++generation;
  if(!isReady()||!id||getRole()!=='teacher'){clear();return}
  if(owner!==id){owner=id;data=null}
  status='loading';render();
  const client=getClient();
  if(!client){status='unavailable';render();return}
  try{
   const {data:result,error}=await client.rpc('v5_my_plan');
   if(turn!==generation||getUser()?.id!==id||!isReady())return;
   if(error){
    status=/PGRST202|404|Could not find the function/i.test(error.message||'')?
     'unavailable':'error';
    data=null;
   }else{
    data=result&&typeof result==='object'?result:null;
    status='ready';
   }
  }catch{
   if(turn!==generation||getUser()?.id!==id||!isReady())return;
   status='error';data=null;
  }
  render();
 }
 function canAddStudent(){
  if(!isReady()||!getUser()?.id||getRole()!=='teacher')return true;
  // Unknown/loading backend state never acts as a client-side permission grant:
  // the PostgreSQL trigger independently enforces the actual quota.
  if(status!=='ready'||!data||owner!==getUser().id)return true;
  return safeNumber(data.student_used)<safeNumber(data.student_limit);
 }
 return {render,refresh,clear,canAddStudent};
}
