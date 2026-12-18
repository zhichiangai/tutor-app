import {rehearsal} from './ops-finance.js';
const $=id=>document.getElementById(id);
function node(tag,value,cls){
 const n=document.createElement(tag);
 if(value!=null)n.textContent=value;
 if(cls)n.className=cls;
 return n;
}
const headings={home:'營運總覽',people:'使用者管理',spaces:'工作空間與授權',finance:'訂閱與財務',support:'客服與公告',health:'系統健康',audit:'授權紀錄',tools:'進階維護'};
export const kinds={founder:'創辦人',trial:'試用',gift:'贈送',credit:'補償',test:'內部測試',education:'教育合作',manual:'手動'};
export function route(){
 const key=location.hash.slice(1);
 const page=Object.hasOwn(headings,key)?key:'home';
 document.querySelector('h1').textContent=headings[page];
 document.querySelectorAll('[data-page]').forEach(el=>{
  el.hidden=!el.dataset.page.split(' ').includes(page)||!!el.querySelector('form[data-locked]');
 });
 for(const link of $('rail').children){
  if(link.hash==='#'+page)link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 }
}
const date=d=>d?new Date(d).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}):'—';
const dollars=x=>'NT$ '+x.toLocaleString('zh-TW');
const plan=k=>({free:'Free',pro:'Plus',team:'Team'})[k]||'—';
function row(...cells){
 const r=node('div',null,'row');
 for(const item of cells)r.append(item instanceof Node?item:node('span',item));
 return r;
}
function link(label,target){const a=node('a',label);a.href='#'+target;return a}
function list(id,items,empty){
 $(id).replaceChildren(...(items.length?items:[node('p',empty,'muted')]));
}
export function resetOps(){
 $('rail').hidden=true;
 $('lookup').value='';
 $('lookup').oninput=null;
 $('notice').reset();
 $('notice').onsubmit=null;
 for(const id of ['accounts','pulse','distribution','tasks','money','health-data','history','tickets','news'])$(id).replaceChildren();
}
export function renderOps(data,spaces,metric,mutate){
 const {orders=[],tickets=[],accounts=[],news=[],audit=[]}=data;
 const active=orders.filter(o=>o.status==='active');
 const pending=tickets.filter(t=>!t.answered_at).length;
 const failed=orders.filter(o=>['failed','cancel_pending'].includes(o.status)).length;
 const mrr=active.reduce((sum,o)=>sum+o.amount_twd,0);
 $('rail').hidden=false;
 $('pulse').replaceChildren(metric('非測試帳號',data.users??'—'),metric('30 天內登入',data.recent??'—'),metric('今日課程紀錄',data.today??'—'),metric('教學團隊',data.teams??'—'));
 $('distribution').replaceChildren(node('h2','方案分布'),node('small','含贈送與試用，非付費人數'));
 for(const key of ['free','pro','team']){
  const n=spaces.filter(w=>w.plan===key).length;
  const bar=node('meter');bar.max=Math.max(1,spaces.length);bar.value=n;bar.setAttribute('aria-label',plan(key));
  $('distribution').append(row(plan(key),n+' 個'),bar);
 }
 $('tasks').replaceChildren(node('h2','待處理事項'),row(link('客服待回覆','support'),pending),row(link('訂單待核對','finance'),failed),
 row(link('七日內授權到期','spaces'),spaces.filter(w=>w.expires&&Date.parse(w.expires)<=Date.now()+604800000).length),row(link('查看系統狀態 →','health')));
 $('lookup').oninput=()=>{
  const q=$('lookup').value.trim().toLowerCase();
  const found=accounts.filter(x=>(x.code+' '+x.email+(x.tester?' 測試 '+x.tester:'')).toLowerCase().includes(q));
  let count=0;
  const more=node('button','繼續顯示');
  function next(){
   more.remove();
   for(const x of found.slice(count,count+50)){
    const roles=(x.roles||'').split(', ').map(k=>({owner:'擁有者',admin:'管理者',teacher:'老師',student:'學生',parent:'家長'})[k]||k).join('、');
    $('accounts').append(row(x.tester?'測試 '+x.tester+' · '+x.code:x.code,x.email,x.verified?'已驗證':'未驗證',roles||'未加入空間',x.last_seen||'尚未登入'));
   }
   count+=50;
   if(count<found.length)$('accounts').append(more);
  }
  more.onclick=next;
  $('accounts').replaceChildren(node('small','符合 '+found.length+' 個帳號'));
  next();
 };
 $('lookup').oninput();
 const cards=node('div',null,'cards');
 cards.append(metric('有效訂閱',active.length),metric('月訂閱額',dollars(mrr)),metric('年化訂閱額',dollars(mrr*12)),metric('待核對',failed));
 const ledger=node('section',null,'panel');
 ledger.append(node('h2','平台訂單對帳'),node('p','只列平台訂閱。家教費、手動授權及試用不列入收入。月訂閱額為有效訂閱合計，非實收。'));
 const statuses={pending:'待付款',failed:'失敗',active:'有效',cancel_pending:'待取消',cancelled:'已取消'};
 for(const o of orders)ledger.append(row(o.code,plan(o.plan_code),dollars(o.amount_twd),statuses[o.status],date(o.last_payment_at)));
 if(!orders.length)ledger.append(node('p','目前沒有平台訂單。','muted'));
 ledger.append(row('實收、退款與手續費','尚未串接結算資料'),row('月費／年費規劃','Plus 99／990 · Team 399／3,990'));
 $('money').replaceChildren(cards,ledger,rehearsal());
 $('health-data').replaceChildren(node('h2','本次連線檢查'),row('身分驗證','已通過'),row('管理 API 與資料庫',date(data.checked_at)),row('正式金流','已關閉'),row('最近加密快照',date(data.backup_at),!data.backup_at||Date.now()-Date.parse(data.backup_at)>36*3600000?'需要檢查':'36 小時內已備份'),node('p','今日課程只統計已建立的課程紀錄，未展開週期預排。','muted'));
 list('history',audit.map(x=>row(date(x.created_at),'空間 '+x.code+' · 操作者 '+x.actor,plan(x.before_plan)+' +'+x.before_extra_students+' → '+plan(x.after_plan)+' +'+x.after_extra_students,x.reason)),'尚無授權異動');
 list('tickets',tickets.map(t=>{
  const box=row(date(t.created_at),t.body);
  if(t.answered_at)box.append(node('span','已回覆 · '+t.reply));
  else{
   const reply=node('button','回覆');
   reply.onclick=()=>{
    const body=prompt('回覆這則問題，請勿要求使用者提供密碼或付款資料。')?.trim();
    if(body?.length>=2&&body.length<=800&&confirm('確定將回覆送給提問者？'))void mutate({action:'reply',id:t.id,body,confirm:'REPLY'});
   };
   box.append(reply);
  }
  return box;
 }),'目前沒有客服案件');
 list('news',news.map(n=>row(n.body,'到期 '+date(n.expires_at))),'目前沒有生效中的公告');
 $('notice').onsubmit=e=>{
  e.preventDefault();
  const body=e.target.querySelector('textarea').value.trim();
  if(body.length>=2&&confirm('確定向全站登入者發布七天？')){void mutate({action:'announce',body,confirm:'PUBLISH'});e.target.reset()}
 };
 route();
}
