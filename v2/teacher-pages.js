export async function teacherPages(client,edit=false,handle=null){
 const root=document.querySelector('#teacher-pages');
 if(root.open)return;
 root.replaceChildren();
 const node=(tag,text='',parent=root)=>{
  const item=document.createElement(tag);
  item.textContent=text;parent.append(item);return item;
 };
 const button=(label,fn,parent)=>{
  const b=node('button',label,parent);b.type='button';b.className='secondary-button';b.onclick=fn;return b;
 };
 const url=slug=>new URL('/v2/index.html?teacher='+encodeURIComponent(slug),location.origin).href;
 const card=(item,parent)=>{
  const box=node('article','',parent);
  node('small',item.subjects,box);
  node('h3',item.title,box);
  node('p',item.bio,box);
  if(item.fees)node('p','收費方式 · '+item.fees,box);
  if(item.contact)node('p','聯絡方式 · '+item.contact,box);
  return box;
 };
 button('關閉',()=>root.close()).classList.add('page-close');
 node('h2',edit?'我的教學品牌頁':handle?'老師介紹':'尋找老師');
 const status=node('p','讀取中…');status.setAttribute('role','status');
 const alive=()=>root.open&&root.contains(status);
 root.showModal();
 if(!edit){
  const form=node('form'),search=node('input','',form);
  form.hidden=!!handle;search.type='search';search.maxLength=80;
  search.placeholder='搜尋科目或老師名稱';search.setAttribute('aria-label',search.placeholder);
  node('button','搜尋',form).className='primary-button';
  const results=node('div');
  let version=0;
  form.onsubmit=async e=>{
   e?.preventDefault();
   const id=++version;
   results.replaceChildren();status.textContent='查詢中…';
   try{
    const {data,error}=await client.rpc('find_teacher_pages',{keyword:search.value.trim(),handle});
    if(!alive()||id!==version)return;
    if(error||!Array.isArray(data))throw Error();
    status.textContent=data.length?(handle?'公開教學資訊':'依更新時間顯示，最多 30 位老師'):handle?'這個頁面尚未公開或已下架。':'目前沒有符合的老師。';
    for(const row of data){
     const box=card(row,results);
     if(!handle)node('a','查看專屬頁面 →',box).href=url(row.slug);
    }
   }catch{if(alive()&&id===version)status.textContent='暫時無法搜尋，請稍後再試。'}
  };
  if(handle)button('搜尋其他老師',()=>{root.close();teacherPages(client)});
  return form.onsubmit();
 }
 let current;
 try{
  const {data,error}=await client.rpc('my_teacher_page');
  if(error)throw error;
  current=data||{};
 }catch{status.textContent='無法讀取原有內容，請稍後再試。';return}
 if(!alive())return;
 status.textContent='不會自動公開帳號資料。請勿填入學生個資或私人聯絡資訊。';
 const form=node('form'),fields={};
 for(const [key,label,max] of [['slug','專屬網址代稱（儲存後固定）',40],['title','公開名稱',48],['subjects','教學科目',120],['bio','教學介紹',800],['fees','收費方式（選填）',100],['contact','公開聯絡方式（選填）',120]]){
  const input=node(key==='bio'?'textarea':'input','',node('label',label,form));
  input.maxLength=max;input.required=!['fees','contact'].includes(key);
  input.value=current[key]||'';input.name=key;fields[key]=input;
 }
 fields.slug.readOnly=!!current.slug;
 fields.slug.pattern='[a-z][a-z0-9\\-]{2,39}';
 fields.slug.placeholder='小寫英文開頭，3 至 40 個英數字或連字號';
 const visibility=node('select','',node('label','誰能查看',form));
 for(const [v,label] of [['draft','草稿，只有自己看得到'],['link','公開連結，可被轉傳'],['listed','公開連結並加入站內搜尋']])visibility.add(new Option(label,v));
 visibility.value=current.listed?'listed':current.published?'link':'draft';
 const note=node('p','',form);note.setAttribute('role','status');
 const save=node('button','儲存設定',form);save.className='primary-button';
 const preview=node('div');
 function update(){
  const draft=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value.trim()]));
  preview.replaceChildren();node('h3','頁面預覽',preview);card(draft,preview);
  if(current.published){
   const link=node('a','開啟已發布頁面',preview);link.href=url(current.slug);link.target='_blank';link.rel='noopener';
   button('複製公開網址',async()=>{
    try{await navigator.clipboard.writeText(link.href);note.textContent='網址已複製。'}
    catch{note.textContent=link.href}
   },preview);
  }
  return {...draft,published:visibility.value!=='draft',listed:visibility.value==='listed',updated_at:current.updated_at};
 }
 form.oninput=update;update();
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!alive()||save.disabled)return;
  const draft=update();
  if(draft.published&&!confirm('確認公開預覽中的所有文字？任何取得網址的人都可以閱讀。'))return;
  save.disabled=true;form.inert=true;note.textContent='儲存中…';
  try{
   const {data,error}=await client.rpc('save_teacher_page',{draft});
   if(!alive())return;
   if(error||!data){note.textContent=error?.code==='23505'?'這個網址已有人使用。':'未能儲存，請重新開啟核對最新內容。';return}
   current=data;fields.slug.readOnly=true;update();
   note.textContent=data.listed?'已加入站內搜尋。':data.published?'已公開，可分享連結。':'已儲存為私人草稿。';
  }catch{note.textContent='連線中斷，請重新開啟確認。'}
  finally{form.inert=false;save.disabled=false}
 };
}
