import {rehearsal} from './ops-finance.js';
import {level,labels} from './admin-capacity.js';
const $=id=>document.getElementById(id);
const menus=[
 ['經營概況',['home','營運總覽'],['growth','成長與留存'],['courses','課程分析']],
 ['會員管理',['people','使用者'],['spaces','工作空間'],['teams','教學團隊'],['links','帳號關係']],
 ['商業與財務',['plans','方案與價格'],['orders','訂閱與訂單'],['finance','財務報表'],['offers','優惠與授權']],
 ['客戶服務',['support','客服中心'],['notice','公告與通知']],
 ['系統管理',['health','系統健康'],['audit','操作紀錄'],['backup','備份與復原'],['settings','系統設定'],['tools','進階維護']]
];
const pages=menus.flatMap(m=>m.slice(1)),titles=Object.fromEntries(pages);
const paths=['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z','M3 18l7-8 4 4 7-9m-6 0h6v6','M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5h4','M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 21a8 7 0 0 1 16 0','M3 6h7l2 3h9v11H3z','M5 21v-2a6 6 0 0 1 12 0v2M7 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0M18 5q5 3 0 7m1 3 3 5','M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2','M3 4h9l9 9-8 8-10-10zM8 8h.1','M3 5h18v14H3zM3 10h18M7 15h3','M4 20V9m6 11V4m6 16V13m5 7H2','M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C1 8 8-3 12 8 16-3 23 8 12 8','M3 4h18v14H9l-6 4zM8 9h8m-8 4h4','M4 10v5h5l10 4V5L9 10zM6 15l2 6','M2 12h5l3-8 4 16 3-8h5','M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4','M3 5h18v6H3zM3 13h18v6H3zM6 8h1m-1 8h1','M3 7h18M3 17h18M8 4v6m8 4v6','M12 3l9 4v5q0 6-9 10-9-4-9-10V7zM9 12l2 2 4-4'];
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[pages.findIndex(x=>x[0]===k)]+'"/></svg>';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function backupCards(data){
 const b=data.backups[0],events=data.recovery||{};
 const ok=b&&b.bytes>0&&recent(b.created_at,1.5)&&b.table_count===data.health?.expectedTables;
 const card=(label,good,detail,previous=false)=>'<article class="'+(good?'verified':'pending')+'"><small>'+label+'</small><strong>'+(previous?'前期已核對':good?'已核對':'待確認')+'</strong><span>'+esc(detail)+'</span></article>';
 const proof=(key,label,days)=>{
  const e=events[key],good=e?.status==='verified'&&recent(e.snapshot_at,days)&&
   Date.parse(e.snapshot_at)<=Date.parse(e.verified_at)&&Date.parse(e.verified_at)<=Math.min(Date.now(),Date.parse(data.checked_at));
  const reason=e?.status==='failed'?'驗證失敗':e?.status==='running'?'驗證中':e?.verified_at?'請核對快照日期':'尚無驗證紀錄';
  const previous=good&&b&&Date.parse(e.snapshot_at)<Date.parse(b.created_at);
  const same=good&&ok&&Date.parse(e.snapshot_at)===Date.parse(b.created_at);
  if(!b&&good)return card(label,true,'歷史快照 '+time(e.snapshot_at)+' · 目前無最新快照可比對',true);
  return card(label,same,good?'快照 '+time(e.snapshot_at)+' · 驗證 '+time(e.verified_at)+(previous?' · 尚未核對最新快照':''):reason,previous);
 };
 const c=data.capacity;
 const storage=c?'<article class="'+(c.used>=c.limit*.8||c.oldest&&!recent(c.oldest,1/24)?'pending':'verified')+'"><small>全站附件 · 免費空間</small><strong>'+esc((c.used/1e6).toFixed(1))+' / '+esc(c.limit/1e6)+' MB</strong><progress aria-label="附件容量" max="'+esc(c.limit)+'" value="'+esc(c.used)+'"></progress><span>已備份 '+esc(c.ready)+' · 待掃描 '+esc(c.queued)+' · 未通過 '+esc(c.rejected)+'</span><span>達上限停止上傳，不自動加購。私人連結不計入。</span></article>':'';
 return '<section class="recovery-grid" aria-label="備份與還原狀態">'+storage+
 card('資料庫快照',ok,b?time(b.created_at):'尚無快照')+
 proof('drive','Google Drive 異地副本',1.5)+proof('archive','Windows 月封存',35)+proof('restore','隔離還原演練',35)+
 '</section>';
}
const date=x=>x?new Date(x).toLocaleDateString('zh-TW',{timeZone:'Asia/Taipei'}):'—';
const time=x=>x?new Date(x).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'—';
const money=x=>'NT$ '+Number(x).toLocaleString('zh-TW',{maximumFractionDigits:2});
const plan=k=>({free:'Free',pro:'Plus',team:'Team'})[k]||'—';
const short=x=>String(x||'').slice(0,8);
export const kinds={founder:'創辦人',trial:'試用',gift:'贈送',credit:'補償',test:'內部測試',education:'教育合作',manual:'手動'};
const roles={teacher:'老師',student:'學生',parent:'家長',manager:'團隊管理員',test:'測試帳號',all:'全站'};
const stages={open:'待處理',working:'處理中',waiting:'等待補充',done:'已結案'};
const events={cost:'成本登錄',grant:'方案授權',qa:'歷史清理',note:'客服備註',ticket:'案件更新',proposal:'價格草案',notice:'建立公告',publish:'發布公告',withdraw:'公告下架'};
const orderStates={pending:'待付款',active:'有效',failed:'扣款失敗',cancel_pending:'待取消',cancelled:'已取消'};
let data,save,section='',range=30;
const panel=(title,content,cls='')=>'<article class="panel '+cls+'"><h2>'+esc(title)+'</h2>'+content+'</article>';
const muted=x=>'<p class="muted">'+esc(x)+'</p>';
const tag=(x,c='')=>'<span class="pill '+c+'">'+esc(x)+'</span>';
const empty=x=>'<div class="empty">'+esc(x)+'</div>';
const action=(key,label,id='')=>'<button type="button" class="sub" data-action="'+key+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const go=(key,label,filter='')=>'<a class="jump" href="#'+key+(filter?'?'+filter:'')+'">'+esc(label)+' <span>↗</span></a>';
const options=o=>Object.entries(o).map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('');
const table=(heads,rows,none='目前沒有符合條件的資料')=>rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>'<td data-label="'+esc(heads[i])+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>':empty(none);
const cards=items=>'<div class="cards">'+items.map(([name,n,key,filter])=>'<a class="metric" href="#'+key+(filter?'?'+filter:'')+'"><span>'+esc(name)+'　↗</span><b>'+esc(n)+'</b></a>').join('')+'</div>';
const row=(a,b)=>'<div class="line"><span>'+a+'</span><strong>'+b+'</strong></div>';
const bar=(name,n,total)=>'<div class="barrow">'+row(esc(name),n+' <small>／ '+total+'</small>')+'<progress value="'+n+'" max="'+Math.max(1,total)+'"></progress></div>';
const ws=id=>data.workspaces.find(x=>x.workspace_id===id);
const workspaceName=id=>esc(ws(id)?.workspace_name||short(id));
const account=id=>data.accounts.find(x=>x.id===id);
const person=u=>esc(u?.tester?'測試 '+u.tester+' · '+u.code:u?.code||'其他範圍');
const userRoles=u=>[...new Set([...(u.roles||[]),...(data.workspaces.some(w=>w.team&&w.manager===u.id)?['manager']:[])])];
const roleText=u=>(userRoles(u).map(k=>roles[k]||'其他').join('、')||'未設定')+(u.configured===false?'（尚未確認）':'');
const connections=u=>[u.learning?.length&&'學生已綁定',u.family?.length&&'家長已綁定',u.roster?.length&&'團隊成員',u.pending&&'有待接受邀請'].filter(Boolean).join('、')||'無已知綁定';
const due=w=>w.expires&&Date.parse(w.expires)>=Date.now()&&Date.parse(w.expires)<=Date.now()+604800000;
const recent=(x,n=30)=>x&&Date.parse(x)>=Date.now()-86400000*n;
const pending=t=>t.stage!=='done';
const badOrder=o=>['failed','cancel_pending'].includes(o.status);
function navItem([key,title]){return '<a href="#'+key+'">'+icon(key)+esc(title)+'</a>'}
$('rail').innerHTML=menus.map(([title,...items])=>'<div><small>'+title+'</small>'+items.map(navItem).join('')+'</div>').join('');
$('dock').innerHTML=['home','people','finance','support'].map(k=>navItem([k,{home:'總覽',people:'帳號',finance:'財務',support:'客服'}[k]])).join('')+'<button type="button" data-action="menu">☰ 更多</button>';
function menu(on){document.body.classList.toggle('expanded',on);$('menu').setAttribute('aria-expanded',String(on))}
$('menu').onclick=()=>menu(!document.body.classList.contains('expanded'));
$('rail').onclick=e=>{if(e.target.closest('a'))menu(false)};
function theme(v){document.documentElement.dataset.theme=v;$('mode').textContent=v==='dark'?'☀':'◐';try{localStorage.setItem('center-theme',v)}catch{}}
try{theme(localStorage.getItem('center-theme')||'light')}catch{}
$('mode').onclick=()=>theme(document.documentElement.dataset.theme==='dark'?'light':'dark');
function drawer(title,html){
 $('details').innerHTML='<h2>'+esc(title)+'</h2>'+html;
 if(!$('drawer').open)$('drawer').showModal();
 $('drawer').scrollTop=0;
}
$('drawer').querySelector('.close').onclick=()=>$('drawer').close();
$('drawer').addEventListener('close',()=>{$('details').replaceChildren()});
function perform(name,fields,question){
 if(!confirm(question))return;
 $('drawer').close();void save({...fields,action:name,confirm:'CENTER '+name});
}
export function reviewGrant(w,p,n){
 const days=Number($('duration').value);
 return confirm([w.workspace_name+' · '+short(w.workspace_id),plan(w.plan)+' → '+plan(p),
 '學生名額 '+w.student_limit+' → '+({free:2,pro:20,team:100}[p]+n),
 '生效時間 立即 · 收費 NT$0','管理員授權期間不寄平台催繳信，不會自動扣款。',days?days+' 天後還原 '+plan(w.expires?w.prior:w.plan):'永久有效',
 '授權原因 '+$('grant-reason').value,'確認套用此授權？'].join('\n'));
}
export function spaceRows(list){
 $('spaceList').innerHTML=table(['工作空間','擁有者','方案','學生／老師','到期日','用量','操作'],list.map(w=>[
 esc(w.workspace_name)+'<br><small>'+short(w.workspace_id)+'</small>',short(w.owner),plan(w.plan),
 w.student_used+'/'+w.student_limit+' · '+w.teacher_used+'/'+w.teacher_limit,date(w.expires),tag(labels[level(w)],level(w)),action('choose','查看',w.workspace_id)]));
}
function choose(id){
 const sel=$('workspace');
 sel.value=id;sel.dispatchEvent(new Event('change'));
 $('usage-note').scrollIntoView({block:'center'});
}
export function matchesAccount(u,q){
 const term=q.trim().toLowerCase();
 const tag=String(u.tester||'').toLowerCase();
 const alias=term.match(/(?:^|\+)rap48-([a-h])(?:-|@|$)/);
 if(alias)return tag===alias[1];
 if(/^[a-h]$/.test(term)&&tag)return tag===term;
 return (u.code+' '+u.email+(tag?' 測試 '+tag:'')).toLowerCase().includes(term);
}
function users(){
 const q=$('lookup').value.trim().toLowerCase(),r=$('roleFilter').value,f=$('userFilter').value;
 const filtered=data.accounts.filter(u=>(!r||userRoles(u).includes(r)||({learning:u.learning?.length,family:u.family?.length,unconfirmed:u.configured===false,dual:u.roles?.includes("teacher")&&u.roles?.includes("student"),invited:u.pending>0})[r])&&(!f||({verified:u.verified,pending:!u.verified,new:recent(u.joined),recent:recent(u.last_seen),paused:u.paused})[f])&&
 matchesAccount(u,q));
 let count=50;
 const show=()=>{
 $('accounts').innerHTML='<div class="lookup-note" role="status">'+(filtered.length?'':'沒有符合的帳號。')+
  (data.scope==='test'?'內部測試可輸入 A 至 H 或 RAP48 別名。':'查找測試帳號時，請將資料範圍切換至「內部測試」或「全部資料」。')+
  '一般帳號請輸入代碼或遮罩信箱。</div>'+muted('符合 '+filtered.length+' 個帳號 · 使用模式由本人選擇，綁定依目前資料範圍顯示。')+table(['帳號','信箱','身分','狀態','最近登入','操作'],filtered.slice(0,count).map(u=>[
 person(u),esc(u.email),esc(roleText(u))+'<br><small>'+connections(u)+'</small>',tag(u.paused?'暫停':u.verified?'已驗證':'待驗證'),date(u.last_seen),action('profile','查看詳情',u.id)]))+
 (filtered.length>count?'<button id="more">再顯示 50 筆</button>':'');
 if($('more'))$('more').onclick=()=>{count+=50;show()};
 };show();
}
function relation(u){
 return [['擁有空間','owned'],['參與團隊','roster'],['學生綁定','learning'],['家長綁定','family']].map(([t,k])=>row(t,(u[k]||[]).map(id=>go('spaces',ws(id)?.workspace_name||short(id),'id='+id)).join(' ')||'—')).join('')+
 row('團隊學生邀請','待接受 '+(u.pending||0)+' · 過期 '+(u.expired||0));
}
function profile(u){
 drawer('帳號詳情',row(person(u),esc(u.email))+row('使用模式',esc(roleText(u)))+row('綁定狀態',connections(u))+row('註冊',time(u.joined))+row('最後登入',time(u.last_seen))+
 '<h3>關係與授權</h3>'+relation(u)+u.owned.map(id=>row(workspaceName(id),plan(ws(id)?.plan)+' · '+date(ws(id)?.expires))).join('')+
 '<h3>相關工單</h3>'+(data.tickets.filter(t=>t.actor===u.id).map(t=>action('ticket',t.topic+' · '+stages[t.stage],t.id)).join('')||muted('尚無案件'))+
 '<h3>內部備註</h3>'+data.audit.filter(l=>l.target===u.id&&l.event==='note').map(l=>row(date(l.at),esc(l.detail.note))).join('')+
 '<form id="memo"><label>新增備註<textarea name="body" required minlength="2" maxlength="500" placeholder="勿填入密碼、付款或學生個資"></textarea></label><button>儲存備註</button></form>');
 $('memo').onsubmit=e=>{e.preventDefault();perform('note',{id:u.id,body:e.target.body.value},'將此備註寫入管理紀錄？')};
}
function search(){
 if(!data)return;
 drawer('快速搜尋','<input id="keyword" type="search" placeholder="功能、帳號、工作空間、訂單或案件代碼"><div id="results"></div>');
 const input=$('keyword');input.focus();
 input.oninput=()=>{
 const q=input.value.trim().toLowerCase();
 $('results').innerHTML=([...pages.map(([key,t])=>[t,go(key,t)]),
 ...data.accounts.map(u=>[u.email+' '+person(u),action('profile',u.code+' · '+u.email,u.id)]),
 ...data.workspaces.map(w=>[w.workspace_name+' '+w.workspace_id,go('spaces',w.workspace_name,'id='+w.workspace_id)]),
 ...data.orders.map(o=>[o.code,go('orders',o.code,'code='+o.code)]),
 ...data.tickets.map(t=>[short(t.id),action('ticket','工單 '+short(t.id),t.id)])].filter(([t])=>t.toLowerCase().includes(q)).slice(0,25).map(x=>x[1]).join(''))||empty('查無結果');
 };input.oninput();
}
$('finder').onclick=search;
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&data){e.preventDefault();search()}
 if(e.key==='Escape')menu(false);
});

const iso=(d,n=0)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
function days(n){
 return Array.from({length:n},(_,i)=>{
 const d=iso(data.date,i-n+1);
 const x=data.calendar.find(t=>t.d===d)||{};
 return {d,lessons:(x.planned||0)+(x.done||0),done:x.done||0,planned:x.planned||0,absent:x.absent||0,cancelled:x.cancelled||0,
  recurring:x.recurring||0,teachers:x.teachers||0,joined:data.accounts.filter(u=>u.joined&&new Date(Date.parse(u.joined)+28800000).toISOString().slice(0,10)===d).length};
 });
}
function chart(rows,k){
 const max=Math.max(1,...rows.map(x=>x[k]));
 return '<div class="chart" role="img" aria-label="最高單日 '+Math.max(...rows.map(x=>x[k]))+'">'+rows.map(x=>'<i title="'+esc(x.d)+' · '+x[k]+'" style="height:'+Math.max(2,Math.round(x[k]*100/max))+'%;opacity:'+(x[k]?1:0.15)+'"></i>').join('')+'</div>'+row(rows[0].d+' 起', '最高單日 '+Math.max(...rows.map(x=>x[k]))+' · 今天');
}
function home(){
 const u=data.accounts,w=data.workspaces,t=days(2),today=t.at(-1);
 const pendingCount=data.tickets.filter(pending).length,failed=data.orders.filter(badOrder).length,dueCount=w.filter(due).length;
 const latest=data.backups[0]?.created_at;
 const stale=!latest||!recent(latest,1.5)||!data.health?.expectedTables||data.backups[0]?.table_count!==data.health.expectedTables||!(data.backups[0]?.bytes>0);
 const mailLag=data.visits?.mailSilent===true;
 const issues=failed+pendingCount+dueCount+Number(stale)+Number(mailLag);
 const quick=(title,count,target)=>'<a class="line" href="#'+target+'"><span>'+title+'</span><strong>'+count+'　→</strong></a>';
 return '<div class="hero"><div><small>'+esc(data.date)+'　／　每日摘要</small><h2>'+(issues?'有 '+issues+' 項值得留意':'目前沒有待處理事項')+'</h2><p>昨天新增 '+t[0].joined+' 個帳號，完成 '+t[0].done+' 堂課。今天還有 '+today.planned+' 堂預排。</p></div>'+go(stale?'backup':'health',stale?'檢查備份':'查看系統狀態')+'</div>'+
 (mailLag?panel('約定通知等待超過 15 分鐘',muted('有已訂閱的約定尚未被領取。請核對 Apps Script 有效期限、排程與寄件額度，確認前勿重送。')+go('health','檢查寄件')):'')+
 cards([['註冊帳號',u.length,'people'],['近 30 天登入',u.filter(x=>recent(x.last_seen)).length,'people','recent'],['今日課程',today.lessons,'courses','today'],['教學團隊',w.filter(x=>x.team).length,'teams']])+
 '<div class="split">'+panel('近 14 日課程',chart(days(14),'lessons')+go('courses','查看課程明細'))+
 panel('需要處理',quick('客服未結案',pendingCount,'support?pending')+quick('訂單待核對',failed,'orders?attention')+quick('七日內授權到期',dueCount,'spaces?due')+quick('已額滿或超額',w.filter(x=>level(x)==='full').length,'spaces?full'))+'</div>'+
 '<div class="split">'+panel('工作空間分布',muted('按目前方案計算，含免費授權。')+['free','pro','team'].map(p=>'<a href="#spaces?plan='+p+'">'+bar(plan(p),w.filter(x=>x.plan===p).length,w.length)+'</a>').join(''))+
 panel('最近操作',(data.audit.slice(0,4).map(a=>row(events[a.event]||'其他',date(a.at))).join('')||empty('尚無異動'))+go('audit','檢視完整紀錄'))+'</div>';
}
export function chatPerformance(v){
 if(!v)return '';
 const line=(name,a,b)=>{
  const n=Number(a),d=Number(b);
  const pct=d>0?Math.round(1000*n/d)/10:null;
  return '<div class="chat-kpi"><span>'+name+'</span><b>'+(pct==null?'—':pct+'%')+'</b><small>'+(pct==null?'尚無分母':n+' / '+d+' 段對話')+'</small></div>';
 };
 return panel('從詢問到正式學生', '<div class="chat-kpis"><div class="chat-kpi"><span>有效對話</span><b>'+Number(v.rooms)+'</b><small>近 30 天新建立</small></div>'+
  line('24 小時內回覆',v.answered,v.mature)+line('曾確認試教',v.booked,v.rooms)+line('試教轉正式',v.enrolled,v.booked)+'</div>'+
  muted('全站含測試，固定統計近 30 天新建且有文字訊息的對話。回覆率只計首訊滿 24 小時的對話。試教以曾確認為準，改期不重複計算，轉正式以建檔為準。'),'chat-performance');
}
export function chatCapacity(v){
 if(!v)return '';
 const db=Number(v.dbBytes), chat=Number(v.chatBytes);
 const size=n=>Number.isFinite(n)?(n/1e6).toLocaleString('zh-TW',{maximumFractionDigits:2})+' MB':'無法核對';
 const pct=100*db/500e6;
 return panel('對話用量與預算',row('全站資料庫',size(db)+' / 500 MB')+
  (Number.isFinite(pct)?'<progress class="chat-storage" aria-label="全站資料庫用量" max="100" value="'+Math.min(100,pct)+'"></progress>':'')+
  (pct>=70?'<p class="chat-warning">已達預警值，請核對供應商用量及成本。系統不會自動升級。</p>':'')+
  row('其中訊息與試教資料',size(chat))+row('近 30 天文字訊息',Number(v.messages)+' 則')+
  row('近 30 天合併提醒',Number(v.digests)+' 封')+muted('全站含測試。依資料庫與索引大小估計，以 500 MB 為預算、70% 預警。流量、備份及代管費另計，實際費用以供應商帳單為準。一般帳號僅站內提醒。'));
}
function analysis(key,q){
 const rows=days(q==='today'?1:range);
 const total=k=>rows.reduce((sum,x)=>sum+x[k],0);
 const select='<div class="toolbar">'+[7,30,90].map(n=>action('range',(n===range&&q!=='today'?'✓ ':'')+'近 '+n+' 天',n)).join('')+'</div>';
 if(key==='courses')return panel(q==='today'?'今日課程':'課程量與出席',select+muted('台北日期 · 堂數包含固定課表與改期後的時段。請假與取消另計。')+
  row('預排 '+total('planned')+' 堂 · 已完成 '+total('done')+' 堂','請假 '+total('absent')+' · 取消 '+total('cancelled'))+
  chart(rows,'lessons')+table(['日期','授課老師','預排','含週期','完成','請假','取消'],rows.reverse().map(x=>[x.d,x.teachers,x.planned,x.recurring,x.done,x.absent,x.cancelled])));
 const u=data.accounts,cohort=u.filter(x=>x.joined&&Date.parse(x.joined)<=Date.now()-7*86400000);
 const back=cohort.filter(x=>Date.parse(x.last_seen)>=Date.parse(x.joined)+7*86400000);
 const teachers=u.filter(x=>x.configured&&x.roles?.includes('teacher')),started=teachers.filter(x=>x.students>0),taught=started.filter(x=>x.taught);
 const active=u.filter(x=>recent(x.last_seen)).length;
 const monthCost=data.scope==='test'?[]:data.costs.filter(c=>c.month.startsWith(data.date.slice(0,7)));
 return chatPerformance(data.visits?.chatOps)+panel('封閉試用進度',muted('目前資料範圍 · 依現有學生與歷史授課紀錄估算，未追蹤匿名訪客。')+
  row('已確認老師模式',teachers.length+' 人')+bar('已有使用中學生',started.length,teachers.length)+bar('有學生且完成過課程',taught.length,teachers.length)+
  row('已連結學生帳號',u.filter(x=>x.learning?.length).length+' 人')+row('已連結家長帳號',u.filter(x=>x.family?.length).length+' 人')+
  row('本月已登錄成本 ÷ 近 30 天登入人數',monthCost.length&&active?money(Math.round(monthCost.reduce((n,c)=>n+c.amount,0)/active)):'資料不足')+go('support','查看試用回饋與客服'))+
  panel('新帳號趨勢',select+row('區間新增',total('joined')+' 人')+chart(rows,'joined'))+
 '<div class="split">'+panel('啟用情形',muted('各項獨立計算，並非每個身分都需要建立學生。')+bar('完成身分設定',u.filter(x=>x.configured).length,u.length)+bar('有使用中學生',u.filter(x=>x.students).length,u.length)+bar('曾完成教學',u.filter(x=>x.taught).length,u.length))+
 panel('七日後曾回訪',bar('符合條件',back.length,cohort.length)+muted('分母為註冊滿七天的帳號。最後登入距註冊至少七天即計入，不代表持續七天使用。')+go('people','查詢新帳號','new'))+'</div>';
}
function financial(k,q){
 const orders=data.orders,active=orders.filter(o=>o.status==='active');
 const monthly=active.reduce((n,o)=>n+o.amount_twd/([990,3990].includes(o.amount_twd)?12:1),0);
 if(k==='orders'){
  const selected=q==='attention'?orders.filter(badOrder):q.startsWith('code=')?orders.filter(o=>o.code===q.slice(5)):q?orders.filter(o=>o.status===q):orders;
  return panel('平台訂單對帳','<div class="toolbar">'+go('orders','全部')+go('orders','待核對','attention')+go('orders','有效','active')+go('orders','已取消','cancelled')+'</div>'+table(['交易代碼','工作空間','方案','金額','最近付款','狀態'],selected.map(o=>[esc(o.code),workspaceName(o.workspace_id),plan(o.plan_code),money(o.amount_twd),time(o.last_payment_at),orderStates[o.status]]),'目前沒有符合條件的訂單')+muted('不含家教費。退款與銀行結算尚未接通，正式交易入口維持停用。'));
 }
 const month=/^\d{4}-\d{2}$/.test(q)?q:data.date.slice(0,7);
 const costs=data.costs.filter(c=>c.month.slice(0,7)===month);
 const total=costs.reduce((n,c)=>n+c.amount,0);
 return cards([['有效訂閱',active.length,'orders','active'],['月訂閱額',money(monthly),'orders','active'],['年化訂閱額',money(monthly*12),'orders','active'],['待核對',orders.filter(badOrder).length,'orders','attention']])+
 panel('每月營運成本','<label>月份<input type="month" id="month" min="2020-01" max="2100-01" value="'+month+'"></label>'+
 (data.scope==='test'?empty('測試範圍不顯示正式支出'):table(['成本項目','金額','編輯'],costs.map(c=>[esc(c.category),money(c.amount),action('cost','調整',c.category)]),'尚未登錄成本')+
 row('本月登錄合計',costs.length?money(total):'未登錄')+action('cost','登錄成本')))+
 panel('收支試算',muted('不儲存。請輸入實際收款和退款，已登錄的手續費不需再扣一次。')+
 '<div class="toolbar"><label>實收<input id="gross" type="number" min="0" placeholder="NT$"></label><label>退款<input id="refund" type="number" min="0" value="0"></label></div><p id="net">尚未串接銀行結算。月訂閱額不代表實收。</p>');
}
function tickets(q){
 const all=data.tickets;
 const replied=t=>!!String(t.reply||'').trim();
 const unresolved=all.filter(pending);
 const waiting=unresolved.filter(t=>!replied(t));
 const stuck=t=>t.topic==='試用回饋｜操作卡住';
 const queues={
  unanswered:['尚未回覆',waiting],
  following:['已回覆待跟進',unresolved.filter(replied)],
  urgent:['操作卡住待回覆',waiting.filter(stuck)],
  resolved:['已結案',all.filter(t=>!pending(t))]
 };
 // Context only describes how a user contacted support, never their account permissions.
 const roles={learner:'學生',family:'家長',privateTeacher:'個人教學',staff:'團隊老師',lead:'團隊主管',invited:'團隊邀請',team:'團隊教學'};
 const counts={};
 for(const t of all){
  const origin=String(t.context||'').split('／')[0].trim();
  const key=Object.keys(roles).find(k=>roles[k]===origin)||'unknown';
  if(!counts[key])counts[key]=[roles[key]||'未標註身分',[]];
  counts[key][1].push(t);
 }
 const scope=({live:'正式營運',test:'內部測試',all:'全部資料'})[data.scope]||'目前範圍';
 const cutoff=Date.parse(data.checked_at);
 const inWeek=t=>Date.parse(t.created_at)<=cutoff&&Date.parse(t.created_at)>cutoff-7*86400000;
 const datesKnown=Number.isFinite(cutoff)&&all.every(t=>Number.isFinite(Date.parse(t.created_at)));
 const weekly=datesKnown?all.filter(inWeek):[];
 const activity=datesKnown?'近 7 天新增 '+weekly.length+' 件，其中 '+weekly.filter(replied).length+' 件已有回覆':'日期不全，暫不計算近 7 天新增量';
 const summary='<div class="support-overview"><p>'+esc(scope)+' · 已載入 '+all.length+' 件工單 · '+activity+'</p>'+
  '<div class="support-queues">'+Object.entries(queues).map(([key,[label,list]])=>
   '<a href="#support?'+key+'"'+(q===key?' aria-current="true"':'')+'><span>'+label+'</span><strong>'+list.length+'</strong></a>').join('')+'</div>'+
  '<small>前兩欄為未結案工單。操作卡住待回覆已包含在尚未回覆內，內部備註不算回覆。</small>'+
  (all.length?'<div class="support-sources"><b>回報身分</b>'+Object.entries(counts).map(([key,[label,list]])=>go('support',label+' '+list.length,key)).join('')+'</div>':'')+'</div>';
 const feedback=data.tickets.filter(t=>t.topic==='試用回饋'||t.topic?.startsWith('試用回饋｜'));
 const filters={feedback:['使用回饋',feedback],blocked:['操作卡住',feedback.filter(t=>t.topic==='試用回饋｜操作卡住')],
  idea:['希望新增',feedback.filter(t=>t.topic==='試用回饋｜希望新增')],liked:['用得順手',feedback.filter(t=>t.topic==='試用回饋｜用得順手')]};
 const choices={...filters,...queues,...counts,pending:['未結案',unresolved]};
 const mode=Object.hasOwn(choices,q)?choices[q]:null;
 const rank=t=>!pending(t)?3:replied(t)?2:stuck(t)?0:1;
 const items=(mode?mode[1].slice():all.filter(t=>!q||t.stage===q)).sort((a,b)=>rank(a)-rank(b));
 const title=mode?mode[0]:Object.hasOwn(stages,q)?stages[q]:'所有案件';
 return panel('客服概況',summary)+panel('工單信箱','<div class="toolbar">'+go('support','全部')+Object.entries(stages).map(([k,v])=>go('support',v+' '+all.filter(t=>t.stage===k).length,k)).join('')+'</div>'+
 '<div class="toolbar">'+Object.entries(filters).map(([key,[title,list]])=>go('support',title+' '+list.length,key)).join('')+'</div>'+
 '<h3>'+esc(title)+' · '+(q==='resolved'||q==='done'||q==='pending'?'共 '+items.length+' 件':'未結案 '+items.filter(pending).length)+'</h3>'+
 table(['案件','類別','使用者','建立日期','狀態','操作'],items.map(t=>[short(t.id),esc(t.topic),person(account(t.actor)),time(t.created_at),tag(stages[t.stage])+'<small class="support-reply">'+(replied(t)?'已有回覆':'尚無回覆')+'</small>',action('ticket','處理',t.id)]),'目前沒有符合的工單'));
}
function editTicket(t){
 drawer('工單 '+short(t.id),row(esc(t.topic),time(t.created_at))+muted(t.context||'未提供裝置資訊')+panel('回報內容',esc(t.body))+
 action('profile','查看帳號',t.actor)+'<form id="edit"><label>進度<select name="stage">'+options(stages)+'</select></label><label>內部備註<textarea name="memo" maxlength="500">'+esc(t.memo)+'</textarea></label>'+
 '<label>給提問者的回覆<textarea name="reply" minlength="2" maxlength="800">'+esc(t.reply)+'</textarea></label><button>確認更新</button></form>');
 $('edit').elements.stage.value=t.stage;
 $('edit').onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));if(v.reply===t.reply)v.reply='';
 perform('ticket',{...v,id:t.id,before:t.stage},v.reply?'儲存並向提問者顯示這則回覆？':'儲存案件狀態與內部備註？')};
}
function notices(){
 return panel('公告管理',action('compose','新增公告')+muted('草稿不會對外顯示。已讀數依使用者主動標記計算。')+
 table(['標題','對象','期間','狀態','已讀','操作'],data.news.map(n=>[esc(n.title),roles[n.audience],date(n.starts_at)+' – '+date(n.expires_at),
 tag(n.withdrawn?'已下架':n.draft?'草稿':Date.parse(n.expires_at)<Date.now()?'已結束':Date.parse(n.starts_at)>Date.now()?'排程中':'刊登中'),n.readers,action('preview','查看',n.id)]),'尚無公告'));
}
function compose(){
 drawer('新增公告','<form id="compose"><label>標題<input required maxlength="80" name="title"></label><label>對象<select name="audience">'+options({test:'測試帳號',all:'全站',teacher:'老師',student:'學生',parent:'家長',manager:'團隊管理員'})+'</select></label>'+
 '<label>開始（裝置當地時間）<input type="datetime-local" required name="starts"></label><label>結束<input type="datetime-local" required name="expires"></label><label>內容<textarea name="body" required minlength="2" maxlength="500"></textarea></label><div id="sample"></div><button>儲存草稿</button></form>');
 const f=$('compose'),local=n=>new Date(Date.now()+86400000*n-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
 f.elements.starts.value=local(0);f.elements.expires.value=local(7);
 f.oninput=()=>{$('sample').innerHTML=panel(f.elements.title.value||'即時預覽',esc(f.elements.body.value))};
 f.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));
 if(v.expires<=v.starts)return alert('結束時間必須晚於開始時間');
 perform('notice',{...v,starts:new Date(v.starts).toISOString(),expires:new Date(v.expires).toISOString(),draft:true},'只儲存草稿，確認？')};
}

function details(l){
 const d=l.detail;
 if(l.event==='grant')return plan(d.from)+' +'+d.before+' → '+plan(d.to)+' +'+d.amount+' · '+esc(d.reason);
 if(l.event==='ticket')return stages[d.from]+' → '+stages[d.to];
 if(l.event==='cost')return (d.before==null?'未登錄':money(d.before))+' → '+money(d.amount);
 if(l.event==='proposal')return plan(d.plan)+' 月 '+money(d.monthly)+' ／ 年 '+money(d.yearly)+'，'+d.seats+' 席，預計 '+date(d.effective);
 if(l.event==='note')return '已新增內部備註';
 return esc(d.reason||roles[d.audience]||'已記錄');
}
function audit(){
 const q=$('logFind').value.trim().toLowerCase(),day=$('logDate').value,k=$('logKind').value;
 const logs=data.audit.filter(l=>(!k||l.event===k)&&(!day||new Date(Date.parse(l.at)+28800000).toISOString().startsWith(day))&&
  (l.actor+' '+l.target+' '+(ws(l.target)?.workspace_name||'')).toLowerCase().includes(q));
 const items=logs.map(l=>[time(l.at),esc(l.actor),events[l.event],ws(l.target)?workspaceName(l.target):esc(l.event==='cost'?l.target:short(l.target)),details(l)]);
 $('logRows').innerHTML=table(['時間','操作者','動作','對象','內容'],items);
 $('export').onclick=()=>{
 const csv=[['時間','操作者','動作','對象','內容'],...items].map(r=>r.map(s=>'"'+String(s).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'}));a.download='好好上課-操作紀錄.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 };
}
function healthPanel(){
 const h=data.health;
 if(!h)return panel('全站自動維護',muted('目前無法讀取維護紀錄。請重新整理，若持續發生請檢查資料庫版本與服務權限。'));
 const issue=(n,text)=>n?tag(n+' 筆 · '+text):'0 筆';
 return panel('全站自動維護',muted('包含測試帳號，不受上方篩選影響。')+
  row('寄件結果待確認',issue(h.review,'先核對寄件備份，避免重寄'))+
  row('授權逾期超過 30 分鐘',issue(h.lateGrants,'核對贈送期限與付款'))+
  row('定期付款待取消',issue(h.pendingCancel,'核對金流商回執'))+
  row('測試訂閱檢查',!h.scheduled?'沒有排定的測試訂閱':h.late?tag(h.late+' 筆待查，共 '+h.scheduled+' 筆'):h.scheduled+' 筆近期已檢查')+
  muted('未執行、最近失敗或超過 65 分鐘未更新的測試訂閱會列為待查。此處不代表郵件已送達。')+
  go('offers','核對授權')+go('orders','查看訂單'));
}
function content(k,q){
 const w=data.workspaces,users=data.accounts;
 switch(k){
  case 'home':return home();
  case 'growth':case 'courses':return analysis(k,q);
  case 'teams':return panel('團隊與教學專案',table(['團隊','現任主管','進行中專案','老師席次','學生名額','查看'],w.filter(x=>x.team).map(x=>[esc(x.workspace_name),x.manager?person(account(x.manager)):'未指定',x.projects,x.teacher_used+'/'+x.teacher_limit,x.student_used+'/'+x.student_limit,go('spaces','詳情','id='+x.workspace_id)])));
  case 'links':return panel('帳號關係圖',muted('選擇帳號，查看它如何連到教學空間與團隊。邀請數僅含團隊學生邀請。')+
   '<label>帳號<select id="rel">'+options(Object.fromEntries(users.map(u=>[u.id,(u.tester?'測試 '+u.tester+' · ':'')+u.code+' · '+u.email])))+'</select></label><div id="graph"></div>');
  case 'plans':return panel('現行方案',table(['方案','月費','規劃年費','學生','老師'],[['Free','免費','—',2,1],['Plus','NT$ 99','NT$ 990',20,1],['Team','NT$ 399','NT$ 3,990',100,10]])+
  muted('封閉測試期間只能規劃價格，草案不會自動生效，不影響現有授權與交易。')+action('proposal','新增價格草案'))+
  panel('版本紀錄',table(['建立時間','方案草案'],data.audit.filter(l=>l.event==='proposal').map(l=>[time(l.at),details(l)])));
  case 'orders':case 'finance':return financial(k,q);
  case 'offers':return panel('試用、贈送與合作',go('spaces','選擇工作空間調整授權')+
  table(['空間','類型','方案','期限','操作'],w.filter(x=>x.kind).map(x=>[esc(x.workspace_name),kinds[x.kind],plan(x.plan),x.expires?date(x.expires):'永久',go('spaces','查看','id='+x.workspace_id)])));
  case 'support':return tickets(q);
  case 'notice':return notices();
  case 'audit':return panel('最近 500 筆操作','<div class="toolbar"><input type="search" id="logFind" aria-label="搜尋紀錄" placeholder="操作者、工作空間或代碼"><select id="logKind" aria-label="紀錄類型">'+options({'':'所有動作',...events})+'</select><input type="date" id="logDate" aria-label="日期"><button id="export">匯出 CSV</button></div><div id="logRows"></div>');
  case 'health':return panel('即時檢查',row('管理員驗證',tag('已通過'))+row('資料庫最近回應',time(data.checked_at))+row('正式金流',tag('已關閉'))+
  row('網站、登入與備份','<span id="check">檢查中…</span>')+muted('外部監控由 GitHub Actions 每小時排程執行。失敗通知依 GitHub 個人設定。')+
  '<a class="jump" target="_blank" rel="noopener" href="https://github.com/zhichiangai/tutor-app/actions/workflows/center-health.yml">檢視監控紀錄 ↗</a>')+
  healthPanel()+(data.visits?.mailEnabled!=null?
    panel('通知投遞 · 限測',row('有效測試訂閱',Number(data.visits.mailEnabled))+row('待領取或處理中',Number(data.visits.mailPending))+
    row('近 24 小時回報寄出',Number(data.visits.mailSent))+row('約定等待超過 15 分鐘',data.visits.mailSilent?'待檢查寄件期限與排程':'無未領取的逾時約定')+
    muted('僅統計站內事件測試通道。回報寄出不代表收到郵件，收件匣須另外確認。'))+
    panel('開始使用 · 含測試資料',row('已完成授課的個人帳號',Number(data.visits.firstLessons))+row('已有完課的團隊',Number(data.visits.activeTeams))+row('已分享個人名片',Number(data.visits.pages))+row('已分享團隊介紹',Number(data.visits.studios))):'')+
  chatCapacity(data.visits?.chatOps)+(data.visits?.privateTrials?panel('私人試教 · 全站',[
   ['total','對話總數'],['waiting','等待回覆'],['late','已等超過一天'],['minutes','首次回覆分鐘數'],['confirmed','已約好'],['cancelled','取消'],['converted','已轉正式'],['blocked','已封鎖'],['reports','收到檢舉'],['mailReview','通知待核對']
  ].map(([key,label])=>row(label,data.visits.privateTrials[key]==null?'尚無紀錄':Number(data.visits.privateTrials[key]))).join('')+muted('包含測試資料。這裡不顯示對話或聯絡資料。')):'')+
  panel('實體家教 · 全站',data.visits?
   row('搜尋與新申請',data.visits.locked?'已關閉':'請檢查發布限制')+
   row('詢問與試教紀錄',Number(data.visits.trials))+row('老師標記已轉正式',Number(data.visits.converted))+
   row('試教直接建立學生',Number(data.visits.enrolled||0))+row('預排含交通費',Number(data.visits.fees||0))+row('待確認上課約定',Number(data.visits.waiting))+muted('僅統計保留中的紀錄，不含姓名、上課地點或聯絡資料。'):muted('暫時無法核對，請稍後重新整理。'))+panel('資料檢查',row('用量待核對',w.filter(x=>level(x)==='unknown').length)+row('有過期團隊邀請的帳號',users.filter(u=>u.expired).length)+go('backup','查看備份'));
  case 'backup':return backupCards(data)+panel('加密快照',row('台灣時間每天 03:15',tag(recent(data.backups[0]?.created_at,1.5)?'36 小時內已建立':'需要檢查'))+
   row('最新快照／現有應用表',data.health?(data.backups[0]?.table_count??0)+' ／ '+data.health.expectedTables+' 張':'無法核對')+
   muted(!data.health?'暫時讀不到現有表數，請稍後再查。':data.backups[0]?.table_count===data.health.expectedTables?
    (data.recovery?.restore?.status==='verified'&&Date.parse(data.recovery.restore.snapshot_at)===Date.parse(data.backups[0]?.created_at)?'表數符合，這份快照已完成隔離還原。':'表數符合，這份快照尚未完成隔離還原。'):'表數不符，請核對快照時間與資料庫變更。')+
   muted('排程時間為台灣時間。上次備份未滿 20 小時會跳過。')+
   table(['建立時間','資料表','密文大小','SHA-256 前綴'],data.backups.map(b=>[time(b.created_at),b.table_count,Math.ceil(b.bytes/1024)+' KB',esc(b.fingerprint)])))+
   panel('復原程序',muted('同庫保留最近七份。Windows 另存發布前備份。請先核對雜湊，在獨立環境還原並比對，再核准必要的復原範圍。此頁不提供直接覆寫。'));
  case 'settings':return panel('使用偏好',row('畫面外觀',action('theme','切換深淺色'))+row('全站搜尋',action('search','Ctrl + K'))+
   row('目前站台','好好上課 · 封閉測試')+row('訂閱扣款',tag('伺服器已停用'))+go('plans','管理方案草案'))+
   panel('安全與維護',muted('唯一管理員由伺服器指定。資料庫復原、開啟收費及變更管理員需獨立驗證。')+go('audit','查看操作紀錄')+go('tools','測試工具'));
  case 'tools':return panel('角色體驗預覽','<div class="toolbar"><select id="persona" aria-label="預覽身分">'+options({teacher:'老師',student:'學生',parent:'家長',manager:'團隊管理員'})+'</select><select id="device" aria-label="裝置">'+options({phone:'手機',desktop:'桌機'})+'</select><select id="tier" aria-label="預覽方案">'+options({free:'Free',pro:'Plus',team:'Team'})+'</select></div><div id="mock"></div>')+'<div id="sim"></div>';
  default:return '';
 }
}
function preview(){
 const k=$('persona').value,p=$('tier').value;
 const demo={teacher:['今天要教的課','新增學生','排課','收款紀錄'],student:['今天要上的課','課表','學習回饋','請假'],parent:['孩子的課程','孩子課表','付款紀錄','提出請假'],manager:['團隊行程','教學專案','成員','團隊帳務']}[k];
 $('mock').innerHTML='<div class="demo '+k+' '+$('device').value+'"><small>模擬資料 · '+roles[k]+' ／ '+plan(p)+'</small>'+
 (k==='manager'&&p!=='team'?'<h3>此方案不含團隊管理</h3>':'<h3>'+demo[0]+'</h3><p>14:00　數學 · 函數練習</p>'+demo.slice(1).map(v=>tag(v)).join(' '))+'</div>';
}
function handleAction(k,id){
 if(k==='menu')return menu(true);
 if(k==='theme')return $('mode').click();
 if(k==='search')return search();
 if(k==='profile')return profile(account(id));
 if(k==='choose')return choose(id);
 if(k==='range'){range=Number(id);if(location.hash.includes('?'))location.hash=section;else route(true);return}
 if(k==='ticket')return editTicket(data.tickets.find(t=>t.id===id));
 if(k==='compose')return compose();
 if(k==='preview'){
  const n=data.news.find(x=>x.id===id);
  return drawer(n.title,tag(roles[n.audience])+muted(time(n.starts_at)+' – '+time(n.expires_at))+'<p class="copy">'+esc(n.body)+'</p>'+
  (n.withdrawn?'':(n.draft?action('publish','確認發布',id):'')+action('withdraw',n.draft?'撤回草稿':'立即下架',id)));
 }
 if(k==='publish'||k==='withdraw'){
  const n=data.news.find(x=>x.id===id);
  return perform(k,{id},(k==='publish'?'確認發布給「'+roles[n.audience]+'」？':'確認下架？')+'\n'+n.title);
 }
 if(k==='cost'){
  const month=$('month').value;
  drawer('登錄成本 · '+month,'<form id="cost"><label>類別<select name="category">'+['主機','資料庫','網域','手續費','其他'].map(x=>'<option>'+x+'</option>').join('')+'</select></label><label>當月此類別合計（NT$）<input name="amount" required type="number" min="0" max="100000000"></label><button>儲存合計</button></form>');
  const f=$('cost'),c=f.elements.category;
  const current=()=>data.costs.find(x=>x.category===c.value&&x.month.startsWith(month))?.amount??null;
  if(id)c.value=id;c.onchange=()=>{f.elements.amount.value=current()??''};c.onchange();
  f.onsubmit=e=>{e.preventDefault();const amount=Number(f.elements.amount.value);perform('cost',{month,category:c.value,amount,before:current()},month+' '+c.value+' 合計更新為 '+money(amount)+'？')};return;
 }
 if(k==='proposal'){
  drawer('價格草案','<form id="proposal"><label>方案<select name="plan"><option value="pro">Plus</option><option value="team">Team</option></select></label><label>月費<input required type="number" min="1" name="monthly"></label><label>年費<input required type="number" min="1" name="yearly"></label><label>學生上限<input required type="number" min="1" name="seats"></label><label>預計生效日期<input required type="date" name="effective"></label><p id="impact"></p><button>保存草案</button></form>');
  const f=$('proposal');
  f.oninput=()=>{$('impact').textContent='目前該方案有 '+data.workspaces.filter(w=>w.plan===f.elements.plan.value).length+' 個空間。草案不會修改既有權益。'};f.oninput();
  f.onsubmit=e=>{e.preventDefault();perform(k,Object.fromEntries(new FormData(f)),'只保存版本，不啟用收費？')};
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-action]');
 if(b&&data)handleAction(b.dataset.action,b.dataset.id);
 if(e.target.closest('#drawer a'))$('drawer').close();
 if(e.target.closest('#view a,#dock a'))menu(false);
});
let last='';
export function route(force=false){
 if(!data)return;
 const [key,q='']=location.hash.slice(1).split('?');
 section=Object.hasOwn(titles,key)?key:'home';
 const same=last===location.hash&&force!==true;
 for(const s of document.querySelectorAll('[data-page]'))s.hidden=!s.dataset.page.split(' ').includes(section)||!!s.querySelector('form[data-locked]');
 if(same)return;
 last=location.hash;
 menu(false);$('drawer').close();window.scrollTo(0,0);
 $('crumb').textContent=menus.find(x=>x.slice(1).some(([k])=>k===section))[0]+'　/　好好上課';
 document.querySelector('h1').textContent=titles[section];
 for(const a of document.querySelectorAll('#rail a,#dock a')){
  if(a.hash==='#'+section)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 }
 const root=$('view');root.innerHTML=content(section,q);
 if(section==='spaces'||section==='tools'){
  $('workspace-search').value='';$('workspace').value='';
  $('filter-plan').value=q.startsWith('plan=')?q.slice(5):'';
  $('filter-usage').value=['full','due'].includes(q)?q:'';
  $('filter-plan').dispatchEvent(new Event('change'));
  if(q.startsWith('id=')&&ws(q.slice(3)))choose(q.slice(3));
 }
 if(section==='people'){
  $('lookup').value='';$('userFilter').value=['recent','new'].includes(q)?q:'';$('roleFilter').value='';users();
 }
 if(section==='links'){
  const rel=$('rel');rel.onchange=()=>{const u=account(rel.value);$('graph').innerHTML=u?relation(u)+action('profile','帳號詳情',u.id):empty('此範圍沒有帳號')};rel.onchange();
 }
 if(section==='tools'){
  $('sim').append(rehearsal());for(const k of ['persona','device','tier'])$(k).onchange=preview;preview();
 }
 if(section==='audit'){for(const id of ['logFind','logDate','logKind'])$(id).oninput=audit;audit()}
 if(section==='finance'){
  $('month').onchange=()=>{location.hash='finance?'+$('month').value};
  $('gross').oninput=$('refund').oninput=()=>{
   const sum=data.costs.filter(x=>x.month.startsWith($('month').value)).reduce((n,x)=>n+x.amount,0);
   $('net').textContent=$('gross').value&&$('gross').validity.valid&&$('refund').validity.valid?'試算結餘 '+money(Number($('gross').value)-Number($('refund').value)-sum)+'（已扣登錄成本 '+money(sum)+'）':'請輸入有效金額';
  };
 }
 if(section==='health'){
  const check=$('check');
  fetch('/api/center-health',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(async r=>{check.textContent=r.ok&&await r.text()==='ready'?'正常':'需檢查'}).catch(()=>{check.textContent='連線異常'});
 }
}
export function resetOps(){
 data=null;last='';menu(false);$('drawer').close();
 for(const id of ['rail','dock','scope-label'])$(id).hidden=true;
 for(const id of ['view','accounts','details'])$(id).replaceChildren();
 $('lookup').value='';$('finder').disabled=true;
}
export function renderOps(result,spaces,metric,mutate){
 data=result;save=mutate;
 for(const id of ['rail','dock','scope-label'])$(id).hidden=false;
 $('finder').disabled=false;$('lookup').oninput=users;$('roleFilter').onchange=users;$('userFilter').onchange=users;
 route(true);
}
