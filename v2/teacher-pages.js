// Public cards never read the account profile or automatically copy a personal card.
const photoPattern=/^https:\/\/(i\.imgur\.com|lh3\.googleusercontent\.com|images\.unsplash\.com|images\.pexels\.com|res\.cloudinary\.com)\/[A-Za-z0-9_./~?&=%+,!:@-]+$/;
const slugs=/^[a-z][a-z0-9-]{2,39}$/;
const colors={brick:'暖磚橘',pine:'松葉綠',indigo:'靛藍',plum:'梅紫'};
const layouts={classic:'簡約並排',cover:'置中封面'};
// The public endpoint also checks the teacher's enabled roles. A manager's
// approval alone cannot establish that a card is visible to visitors.
function consentState(studio,item,{manager=false,withdrawn=false,publicCards}={}){
 const stage=(label,hint,tone='neutral')=>({label,hint,tone});
 if(withdrawn&&!item)return stage('已撤回','團隊簡介已移除。若要再次展示，請重新填寫並送審。');
 if(!studio.available)return stage('暫停展示',item?'教室的 Team 方案未啟用。你仍可撤回簡介。':'教室的 Team 方案未啟用，暫時無法送審。');
 if(!studio.studio_version)return stage('尚未開放送審','請管理者先儲存教室名片，再送出你的簡介。');
 if(!item)return stage('未授權','填寫後可先預覽，勾選同意並送審後才會交給管理者。關閉前請留意，未送審的內容不會保留。');
 if(item.state==='pending')return stage('待審閱',manager?'請核對公開內容，再決定通過或退回。':'等待管理者審閱，訪客還看不到你的簡介。','waiting');
 if(item.state==='returned')return stage('已退回',manager?'已停止展示，等待老師修改後重新送審。':'訪客看不到這份簡介。請修改後重新送審。','edit');
 if(item.state!=='approved')return stage('狀態待確認','請更新狀態後再操作。');
 if(!studio.public_slug)return stage('已核准・未公開',manager?'教室名片仍是私人草稿。發布教室名片後才可展示。':'教室名片尚未公開，無須再次送審。');
 if(!Array.isArray(publicCards))return stage('已核准・展示待確認','教室已公開，請開啟公開頁面確認簡介。');
 const same=card=>['title','subjects','headline','bio','photo'].every(k=>card?.[k]===item.card?.[k]);
 return publicCards.some(same)
  ?stage('已公開','這份簡介已顯示在教室分享頁，取得連結的人都能閱讀。','live')
  :stage('已核准・尚未展示','教室分享頁未列出此簡介。請確認老師身分及團隊資格，再更新狀態。','waiting');
}
const shareURL=(slug,studio)=>new URL('/v2/index.html?'+(studio?'studio':'teacher')+'='+encodeURIComponent(slug),location.origin).href;
function el(parent,tag,text='',css=''){
 const node=document.createElement(tag);
 node.textContent=text;
 if(css)node.className=css;
 parent.append(node);
 return node;
}
function button(parent,text,action,primary=false){
 const b=el(parent,'button',text,primary?'primary-button':'secondary-button');
 b.type='button';b.onclick=action;return b;
}
function cardStatus(parent,{label,hint,tone}){
 const box=el(parent,'section','','brand-progress');
 box.setAttribute('role','status');
 box.dataset.stage=tone;
 el(box,'strong',label);
 el(box,'span',hint);
 return box;
}
function modal(studio,title){
 const root=document.querySelector('#teacher-pages');
 if(root.open)return;
 root.replaceChildren();
 root.classList.add('brand-dialog');
 root.classList.toggle('studio',studio);
 root.setAttribute('aria-label',title);
 const close=button(root,'關閉',()=>root.close());
 close.classList.add('page-close');
 el(root,'small',studio?'團隊教室':'個人教學','brand-tag');
 el(root,'h2',title);
 const status=el(root,'p','正在讀取…','brand-status');
 status.setAttribute('role','status');
 const body=el(root,'div');
 root.showModal();
 close.focus({preventScroll:true});
 root.scrollTop=0;
 root.onclose=()=>{if(!root.open)root.replaceChildren()};
 return {root,status,body,alive:()=>root.open&&root.contains(status)};
}
function portrait(parent,item){
 const circle=el(parent,'span',Array.from(item.title||'課')[0],'brand-avatar');
 circle.setAttribute('aria-hidden','true');
 if(!photoPattern.test(item.photo))return;
 const img=el(circle,'img');
 img.alt='';img.referrerPolicy='no-referrer';img.loading='lazy';
 img.onerror=()=>img.remove();
 img.src=item.photo;
}
function heading(parent,item,tag='h3'){
 const heading=el(parent,'div','','brand-heading');
 portrait(heading,item);
 const text=el(heading,'div');
 el(text,tag,item.title||'公開名稱');
 el(text,'small',[item.subjects,item.area].filter(Boolean).join(' · ')||'教學科目');
}
function renderCard(parent,item,studio=false){
 const entry=el(parent,'article','','brand-card');
 entry.dataset.tone=Object.hasOwn(colors,item.tone)?item.tone:studio?'indigo':'brick';
 entry.dataset.layout=item.layout==='cover'?'cover':'classic';
 heading(entry,item);
 if(item.headline)el(entry,'h4',item.headline);
 el(entry,'p',item.bio||'用一小段話介紹你的教學方式。');
 const info=el(entry,'dl');
 for(const [field,label] of [['method','上課方式'],['duration','每堂時間'],['trial','試教方式'],['fees','收費方式']]){
  if(item[field]){el(info,'dt',label);el(info,'dd',item[field])}
 }
 if(studio&&item.members?.length){
  el(entry,'h4','認識我們的老師');
  for(const member of item.members){
   const details=el(entry,'details');
   const summary=el(details,'summary');
   heading(summary,member,'strong');
   if(member.headline)el(details,'strong',member.headline);
   el(details,'p',member.bio);
  }
 }
 if(item.contact){
  const contact=el(entry,'footer');
  el(contact,'strong',studio?'教室統一聯絡窗口':'公開聯絡方式');
  el(contact,'p',item.contact);
 }
 return entry;
}
function share(parent,slug,studio){
 const url=shareURL(slug,studio);
 const box=el(parent,'section','','brand-share');
 const actions=el(box,'div');
 const link=el(actions,'a',studio?'查看教室公開頁':'開啟已發布頁面');
 link.href=url;link.rel='noopener noreferrer';link.target='_blank';
 const note=el(actions,'small');note.setAttribute('role','status');
 button(actions,studio?'複製教室網址':'複製公開網址',async()=>{
  try{await navigator.clipboard.writeText(url);note.textContent='網址已複製。'}
  catch{note.textContent=url}
 });
 if(navigator.share)button(actions,'分享連結',async()=>{
  try{await navigator.share({url})}catch(error){if(error.name!=='AbortError')note.textContent=url}
 });
 const qr=el(box,'div','','brand-qr');
 qr.setAttribute('role','img');qr.setAttribute('aria-label','掃描 QR Code 開啟已發布的介紹頁');
 try{
  new window.QRCode(qr,{text:url,width:180,height:180,correctLevel:window.QRCode.CorrectLevel.M});
 }catch{qr.remove();note.textContent='QR Code 暫時無法顯示，請複製網址。'}
}
async function publicPage(client,handle,studio,account={}){
 const view=modal(studio,studio?'團隊介紹頁':'老師介紹');
 if(!view)return;
 const {status,body,alive}=view;
 if(!slugs.test(handle||'')){status.textContent='請使用老師或教室分享的完整連結。';return}
 try{
  const {data,error}=await client.rpc('open_brand',{handle,studio_page:studio});
  if(!alive())return;
  if(error)throw error;
  if(!data){status.textContent='這個頁面尚未公開或已下架。';return}
  status.textContent=studio?'請透過教室統一聯絡及安排試教。':'如已約定上課，請老師從學生名單寄出私人邀請。';
  renderCard(body,data,studio);
 }catch{status.textContent='暫時無法讀取介紹，請稍後再試。';return}
 // Existing requests remain revocable. No search, request or automatic invitation.
 if(studio||!['student','parent'].includes(account.role)||!account.email||!account.valid?.())return;
 const mine=el(body,'div');
 async function refresh(){
  const {data,error}=await client.rpc('page_inbox',{teaching:false});
  if(!alive()||!account.valid())return;
  mine.replaceChildren();
  if(error||!Array.isArray(data)){el(mine,'p','暫時無法查詢已送出的申請。');return}
  for(const row of data){
   const entry=el(mine,'article');
   el(entry,'strong',row.title+' · '+(row.purpose==='parent'?'家長':'學生')+'申請中');
   el(entry,'p','老師發出邀請後，請回首頁確認。');
   button(entry,'撤回申請',async()=>{
    if(!account.valid()||!confirm('確定撤回申請？已送出的邀請不受影響。'))return;
    const result=await client.rpc('review_page_request',{rid:row.request_id,student:null});
    if(!alive()||!account.valid())return;
    status.textContent=result.error?'申請可能已處理，請回首頁查看。':'已撤回申請。';
    await refresh();
   });
  }
 }
 await refresh();
}

function options(form,legend,choices,key,current){
 const group=el(form,'fieldset');
 el(group,'legend',legend);
 for(const [value,title] of Object.entries(choices)){
  const label=el(group,'label');
  const option=el(label,'input');option.name=key;option.type='radio';option.value=value;option.checked=current===value;
  const item=el(label,'span',title);item.dataset.tone=value;
 }
}
function profileForm(body,initial,{studio=false,member=false,submit,members=[]}){
 let current=initial||{};
 const fields={};
 const panel=el(body,'div','','brand-panel');
 const form=el(panel,'form');
 const preview=el(panel,'section','','brand-preview');
 const surface=el(preview,'div');
 const links=el(preview,'div');
 const previewBtn=button(form,'查看名片預覽',()=>{
  preview.tabIndex=-1;preview.focus({preventScroll:true});preview.scrollIntoView({block:'start'});
 });
 const back=button(preview,'回到編輯區',()=>{
  previewBtn.closest('dialog').scrollTop=0;
  previewBtn.focus({preventScroll:true});
 });
 back.classList.add('brand-back');
 if(studio&&!member)previewBtn.textContent='查看團隊預覽';
 function input(key,title,size,hint='',required=false){
  const label=el(form,'label',title+(required||(studio&&key==='contact')?'':'（選填）'));
  const node=el(label,key==='bio'?'textarea':'input');
  node.name=key;node.maxLength=size;node.required=required;node.value=current[key]||'';node.placeholder=hint;
  fields[key]=node;return node;
 }
 if(!member){
  const slug=input('slug','專屬網址代稱',40,studio?'sun-studio':'lin-math',true);
  slug.pattern='[a-z][a-z0-9\\-]{2,39}';slug.readOnly=!!current.slug;
  el(form,'small','小寫英文開頭，3 至 40 個英數字或連字號。儲存後無法更改。');
 }
 input('title',studio&&!member?'教室名稱':'公開名稱',48,studio&&!member?'禾光教室':'林老師',true);
 input('subjects','教學科目',120,'國中數學、自然',true);
 if(!member)input('area','授課區域',64,'大安區、信義區，請勿填寫詳細地址');
 input('headline','一句話介紹',64,'先把題目讀懂，再練習解法。');
 input('bio','教學介紹',800,'適合哪些學生？會如何陪伴學習？',true);
 const photo=input('photo',studio&&!member?'教室圖片網址':'個人照片網址',500,'https://…');
 photo.type='url';
 el(form,'small','限公開的 Imgur、Google 相片 lh3、Unsplash、Pexels 或 Cloudinary 圖片直連。預覽與訪客瀏覽會向該網站載入圖片，留空顯示首字。');
 let visibility,consent;
 if(member){
  const label=el(form,'label','','brand-consent');
  consent=el(label,'input');consent.type='checkbox';consent.required=true;
  el(label,'span','我同意本團隊審閱這份簡介。通過後可顯示在教室分享頁，任何取得連結的人都能閱讀。');
 }else{
  input('method','上課方式',60,'實體到府、約定場所');
  input('duration','每堂時間',48,'90 分鐘');
  input('trial','試教方式',100,'先了解程度，再安排試教');
  input('fees','收費方式',100,'鐘點費及交通費說明');
  input('contact',studio?'教室統一聯絡窗口，公開時必填':'公開聯絡方式',120,'請使用對外聯絡資訊');
  options(form,'版型',layouts,'layout',current.layout||'classic');
  options(form,'主色',colors,'tone',current.tone||(studio?'indigo':'brick'));
  visibility=el(el(form,'label','誰能查看'),'select');
  visibility.add(new Option(studio?'草稿，僅管理者可預覽完整內容':'草稿，只有自己看得到','draft'));
  visibility.add(new Option('公開連結，可被轉傳','link'));
  visibility.value=current.published?'link':'draft';
 }
 const note=el(form,'p','','brand-status');note.setAttribute('role','status');
 const save=el(form,'button',member?'同意並送審':'儲存設定','primary-button');
 function update(){
  const d=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value.trim()]));
  photo.setCustomValidity(d.photo&&!photoPattern.test(d.photo)?'請使用支援的 HTTPS 圖片直連。':'');
  surface.replaceChildren();
  el(surface,'strong',member?'團隊簡介預覽':'訪客預覽','brand-tag');
  if(!member){
   d.published=visibility.value==='link';
   d.tone=form.elements.namedItem('tone').value;
   d.layout=form.elements.namedItem('layout').value;
   if(studio)fields.contact.setCustomValidity(d.published&&!d.contact?'公開前請填寫教室聯絡窗口。':'');
  }
  renderCard(surface,{...d,members},studio);
  return d;
 }
 function refreshShare(){
  links.replaceChildren();
  if(!member&&current.published)share(links,current.slug,studio);
 }
 form.oninput=update;update();refreshShare();
 form.onsubmit=async e=>{
  e.preventDefault();
  if(save.disabled)return;
  const d=update();
  if(!form.reportValidity())return;
  if(d.published&&!confirm('公開預覽中的內容？任何取得連結的人都可以閱讀及轉傳。'))return;
  save.disabled=true;form.inert=true;note.textContent='儲存中…';
  try{
   const next=await submit({...d,version:current.version,updated_at:current.updated_at,consent:consent?.checked});
   if(!form.isConnected)return;
   current=next;
   if(fields.slug)fields.slug.readOnly=true;
   note.textContent=current.published?'已公開，可分享連結。':'已儲存為私人草稿。';
   refreshShare();
   if(current.published)links.scrollIntoView({block:'nearest'});
  }catch(error){
   note.textContent=error?.code==='23505'?'這個網址已有人使用。':'未能儲存，請重新開啟核對最新內容與權限。';
  }finally{form.inert=false;save.disabled=false}
 };
}

export async function teacherPages(client,edit=false,handle=null,account={}){
 if(!edit)return publicPage(client,handle,false,account);
 const view=modal(false,'我的教學名片');
 if(!view)return;
 const {body,status,alive}=view;
 try{
  const {data,error}=await client.rpc('my_teacher_page');
  if(!alive())return;
  if(error)throw error;
  status.textContent='個人名片與團隊分開。請勿填入學生個資、住址或私人聯絡資訊。';
  profileForm(body,{...data,...data?.appearance},{submit:async draft=>{
   if(!alive()||(account.valid&&!account.valid()))throw Error();
   const result=await client.rpc('save_teacher_page',{draft});
   if(result.error||!result.data)throw result.error||Error();
   return result.data;
  }});
 }catch{status.textContent='無法讀取原有內容，請稍後再試。'}
}
export async function teamBrandPublic(client,handle){
 return publicPage(client,handle,true);
}
export async function teamBrand(client,workspaceId,isManager){
 const view=modal(true,'團隊介紹頁');
 if(!view)return;
 const {root,status,body,alive}=view;
 let state,busy=false;
 async function sync(op='read',draft={}){
  if(!alive()||busy)throw Error();
  busy=true;body.inert=true;
  try{
   const {data,error}=await client.rpc('studio_brand',{space:workspaceId,op,draft});
   if(!alive()||error||!data)throw error||Error();
   state=data;
   return state;
  }finally{busy=false;body.inert=false}
 }
 try{await sync()}catch{status.textContent='無法載入教室，請確認團隊身分後再試。';return}
 let dirty=false;
 body.oninput=()=>{dirty=true};
 function show(tab,message='',withdrawn=false){
  dirty=false;
  body.replaceChildren();
  root.scrollTop=0;
  const manager=state.manager&&isManager;
  const mine=state.mine;
  const pending=state.roster.filter(r=>r.state==='pending').length;
  status.textContent=message||(!state.available?'Team 方案未啟用，介紹頁暫停顯示。':state.name||'先由管理者建立教室名片，老師即可送出專屬簡介。');
  const refresh=button(body,'更新狀態',async()=>{
   if(busy||dirty&&!confirm('更新將捨棄未儲存的修改，確定更新？'))return;
   try{await sync();show(tab,'已更新狀態。')}catch{status.textContent='未能更新，請重新開啟核對。'}
  });
  refresh.classList.add('brand-refresh');
  // Reuse one public read per screen. Never block withdrawal on this request.
  const snapshot=state;
  let visitorRead;
  function introductionStatus(parent,item,review=false){
   const box=cardStatus(parent,consentState(snapshot,item,{manager:review,withdrawn}));
   if(item?.state!=='approved'||!snapshot.available||!snapshot.public_slug)return;
   visitorRead??=Promise.resolve().then(()=>client.rpc('open_brand',{handle:snapshot.public_slug,studio_page:true}));
   visitorRead.then(({data,error})=>{
    if(error||!Array.isArray(data?.members)||state!==snapshot||!alive()||!root.contains(box))return;
    const next=consentState(snapshot,item,{manager:review,publicCards:data.members});
    box.dataset.stage=next.tone;
    box.children[0].textContent=next.label;
    box.children[1].textContent=next.hint;
   }).catch(()=>{}); // Keep the unverified state; the user can retry.
  }
  function studioStatus(parent){
   const count=state.roster.filter(r=>r.state==='approved').length;
   cardStatus(parent,{
    label:state.public_slug?'教室名片已公開':state.page?'教室名片・私人草稿':'尚未建立教室名片',
    hint:state.page?'待審閱 '+pending+' 份　已核准 '+count+' 份':'先儲存私人草稿，老師就能送審。公開前請先預覽。',
    tone:state.public_slug?'live':'neutral'
   });
  }
  if(manager&&state.available){
   const nav=el(body,'nav','','brand-nav');
   nav.setAttribute('aria-label','團隊介紹管理');
   for(const [key,title] of [['page','教室名片'],['review','審閱成員'+(pending?' · '+pending:'')],['member','我的簡介']]){
    const btn=button(nav,title,async()=>{
     if(key===tab||busy||dirty&&!confirm('尚未儲存的內容將捨棄，要切換嗎？'))return;
     try{await sync();show(key)}catch{status.textContent='無法更新，請重新開啟。'}
    },tab===key);
    btn.setAttribute('aria-pressed',String(tab===key));
   }
  }
  if(tab==='page'&&manager&&state.available){
   const overview=el(body,'div');
   studioStatus(overview);
   el(body,'p','僅顯示同意展示並通過審閱的老師。所有聯絡及試教均由教室統一安排。');
   profileForm(body,state.page,{studio:true,members:state.roster.filter(r=>r.state==='approved').map(r=>r.card),
    submit:async draft=>{
     const result=await sync('save',draft);dirty=false;
     status.textContent=result.name;
     overview.replaceChildren();studioStatus(overview);
     return result.page;
    }});
   return;
  }
  if(tab==='review'&&manager&&state.available){
   studioStatus(body);
   el(body,'p',state.roster.length?'請確認內容適合公開，且沒有學生資料或老師私人聯絡方式。只能審閱，無法代替成員編輯。':'目前沒有簡介。請老師從團隊介紹頁送出自己的簡介。');
   const queue=[...state.roster].sort((a,b)=>Number(b.state==='pending')-Number(a.state==='pending'));
   for(const item of queue){
    const entry=renderCard(body,item.card,true);
    introductionStatus(entry,item,true);
    const review=async op=>{
     if(op==='approve'&&!confirm(state.public_slug?'教室已公開，通過後訪客就能看見這份簡介。確定通過？':'通過後仍不公開，直到你發布教室名片。確定通過？'))return;
     if(op==='return'&&!confirm('退回後將停止展示這份簡介。確定退回？'))return;
     try{
      await sync(op,{member:item.member,version:item.version});
      show('review',op==='approve'?'已通過審閱。':'已退回，簡介不再顯示。');
     }catch{status.textContent='成員或簡介可能已變更，請重新開啟。'}
    };
    if(item.state==='pending')button(entry,'通過審閱',()=>review('approve'),true);
    if(['pending','approved'].includes(item.state))button(entry,item.state==='approved'&&state.public_slug?'停止展示並退回':'退回修改',()=>review('return'));
   }
   return;
  }
  el(body,'h3','我的團隊簡介');
  introductionStatus(body,mine);
  el(body,'p','個人名片不會跟著公開。請勿加入私人聯絡方式，由教室統一聯絡。離開團隊後簡介將自動移除。');
  if(mine){
   button(body,'撤回團隊簡介',async()=>{
    if(!confirm('撤回後，這份簡介會從團隊介紹頁移除。個人名片不受影響。'))return;
    try{await sync('withdraw',{version:mine.version});show('member','已撤回簡介。',true)}
    catch{status.textContent='簡介狀態已變更，請重新開啟。'}
   });
   if(mine.state==='approved')el(body,'p','重新送審後會暫停展示，通過後才會再次顯示。');
  }
  if(state.public_slug){
   if(mine?.state==='approved')share(body,state.public_slug,true);
   else{
    const link=el(body,'a','查看教室公開頁');
    link.href=shareURL(state.public_slug,true);
    link.target='_blank';link.rel='noopener noreferrer';
   }
  }
  if(state.available&&state.studio_version){
   profileForm(body,{...mine?.card,version:mine?.version},{studio:true,member:true,submit:async draft=>{
    await sync('submit',{...draft,studio_version:state.studio_version});
    show('member','已送審，通過後會隨教室名片公開。');
   }});
  }
 }
 show(state.manager&&isManager?'page':'member');
}
export async function connectionInbox(client,students,valid,refresh){
 const root=document.querySelector('#connect-now');
 if(root.open||!valid())return;
 root.replaceChildren();root.setAttribute('aria-label','連結申請');
 const add=(tag,label,parent=root)=>{
  const el=document.createElement(tag);el.textContent=label;parent.append(el);return el;
 };
 const close=add('button','關閉');close.className='connect-close';close.onclick=()=>root.close();
 add('h2','連結申請');
 const status=add('p','讀取中…');status.setAttribute('role','status');
 const alive=()=>valid()&&root.open&&root.contains(status);
 root.showModal();
 const {data,error}=await client.rpc('page_inbox',{teaching:true});
 if(!alive())return;
 if(error||!Array.isArray(data)){status.textContent='暫時無法取得申請。';return}
 status.textContent=!data.length?'目前沒有待處理的申請。':students.length?
  '請先向本人核對信箱與學生身分，確認後才發出邀請。':'請先回首頁新增學生，再回來邀請。';
 const list=add('div','');list.className='slot-list';
 for(const item of data){
  const entry=add('article','',list);
  const label=item.purpose==='parent'?'家長':'學生';
  add('strong',label+' · '+item.address,entry);
  const pick=add('select','',entry);pick.setAttribute('aria-label','選擇對應學生');
  pick.add(new Option('請選擇對應學生',''));
  for(const s of students)pick.add(new Option(s.name+(s.subject?' · '+s.subject:''),s.id));
  const send=add('button','發出'+label+'邀請',entry);
  send.disabled=true;pick.onchange=()=>{send.disabled=!pick.value};
  const dismiss=add('button','略過這筆申請',entry);
  const act=async student=>{
   if(!alive()||entry.inert)return;
   const text=student?'邀請 '+item.address+' 以'+label+'身分查看「'+student.name+'」的課程'+(item.purpose==='parent'?'與費用':'與回饋')+'？':'確認略過這筆申請？';
   if(!confirm(text))return;
   entry.inert=true;
   try{
    const result=await client.rpc('review_page_request',{rid:item.request_id,student:student?.id||null});
    if(!alive())return;
    if(result.error)throw result.error;
    entry.remove();
    status.textContent=student?'已發出站內邀請，等對方確認後才會連結。':'已略過。';
    if(student)await refresh();
   }catch{if(alive()){entry.inert=false;status.textContent='請重新開啟，確認申請是否有效、是否已邀請或已連結。'}}
  };
  send.onclick=()=>{const student=students.find(s=>s.id===pick.value);if(student)void act(student)};
  dismiss.onclick=()=>act(null);
 }
}
