// Offline rehearsal. No customer data, storage, gateway, or service credentials.
export function reconcile(events){
 const seen=new Map(),payments=new Map();
 let active=false,received=0,refunded=0,failed=0;
 for(const event of events){
  const {id,type,amount,source}=event;
  if(!id||!Number.isSafeInteger(amount)||amount<0)throw Error('金額或交易代號錯誤');
  if(seen.has(id)){
   if(seen.get(id)!==JSON.stringify(event))throw Error('同一交易代號的內容不一致');
   continue;
  }
  seen.set(id,JSON.stringify(event));
  if(type==='refund'){
   if(!amount||!(payments.get(source)>=amount))throw Error('退款超過原交易餘額');
   payments.set(source,payments.get(source)-amount);
   refunded+=amount;
  }else if(type==='paid'||type==='renew'){
   if(![99,399,990,3990].includes(amount)||active!==(type==='renew'))throw Error('方案或訂閱狀態錯誤');
   active=true;received+=amount;payments.set(id,amount);
  }else if(type==='cancel'&&!amount&&active)active=false;
  else if(type==='failed'&&!amount)failed++;
  else throw Error('未知操作');
 }
 return {active,received,refunded,net:received-refunded,failed};
}
export function rehearsal(){
 const box=document.createElement('details');
 box.className='panel';
 box.innerHTML='<summary>金流演練 · 僅在本頁試算</summary><p>不產生訂單、不連線金流。重新整理即清空。</p><label>測試方案<select><option value="99">Plus 月繳</option><option value="399">Team 月繳</option><option value="990">Plus 年繳</option><option value="3990">Team 年繳</option></select></label><div class="toolbar"></div><p role="status"></p><ol></ol>';
 const select=box.querySelector('select'),events=[];
 const note=box.querySelector('p[role]'),log=box.querySelector('ol');
 for(const [type,label] of Object.entries({paid:'首次付款',renew:'續訂',failed:'扣款失敗',duplicate:'重送通知',refund:'退還最近款項',cancel:'取消續訂',reset:'重設'})){
  const btn=document.createElement('button');btn.textContent=label;btn.type='button';
  btn.onclick=()=>{
   if(type==='reset'){events.length=0;log.replaceChildren();note.textContent='已清空演練';select.disabled=false;return}
   const last=events.findLast(x=>['paid','renew'].includes(x.type));
   const event=type==='duplicate'?events.at(-1):{id:String(events.length+1),type,amount:['failed','cancel'].includes(type)?0:Number(select.value),source:type==='refund'?last?.id:null};
   if(!event){note.textContent='尚無通知可重送';return}
   try{
    const v=reconcile([...events,event]);
    events.push(event);select.disabled=true;
    note.textContent='模擬實收 '+v.received+' − 退款 '+v.refunded+' ＝ 淨額 NT$ '+v.net+' · '+(v.active?'訂閱中':'未訂閱')+' · 失敗 '+v.failed+' 次';
    const li=document.createElement('li');li.textContent=label+' · 模擬交易 '+event.id;log.append(li);
   }catch(e){note.textContent=e.message}
  };
  box.querySelector('.toolbar').append(btn);
 }
 return box;
}
