// Preferences never grant access. Membership, invitations and finance remain server-authorized.
const choices=[
 ['teacher','老師','個人接課或加入教學團隊','教'],
 ['student','學生','查看課表與學習回饋','學'],
 ['parent','家長','關心孩子的課程與費用','家'],
 ['manager','團隊管理','安排團隊老師與管理帳務','管']
];
export function preference(values,first,teaching){
 const roles=[...new Set(values.map(v=>v==='manager'?'teacher':v).filter(v=>['teacher','student','parent'].includes(v)))];
 if(!roles.length)throw Error('請先選擇身分');
 return {roles,role:roles.includes(first)?first:roles[0],team:teaching==='team'||(values.includes('manager')&&!values.includes('teacher'))};
}
export function beginJourney({defaults,save,exit}){
 document.querySelector('#first-journey')?.remove();
 const dialog=document.createElement('dialog');
 dialog.id='first-journey';
 dialog.setAttribute('aria-labelledby','journey-title');
 dialog.innerHTML='<form><div class="journey-brand">好好上課　·　初次設定</div>'+
 '<h2 id="journey-title">你想怎麼使用好好上課？</h2>'+
 '<div id="identity-step"><p>可以複選。自己接課或受邀授課，請選「老師」。</p><div class="identity-grid">'+
 choices.map(([value,title,detail,icon])=>'<label data-tone="'+value+'"><input type="checkbox" value="'+value+'"><b>'+icon+'</b><strong>'+title+'</strong><small>'+detail+'</small></label>').join('')+
 '</div><p>日後可在設定調整。加入團隊或查看孩子資料，仍須接受邀請及取得授權。</p></div>'+
 '<div id="preference-step" hidden><label>優先開啟<select id="first-mode"></select></label>'+
 '<label id="teaching-choice">教學方式<select id="teaching-kind"><option value="personal">個人家教</option><option value="team">團隊授課</option><option value="both">兩者都有，先開啟個人家教</option></select></label>'+
 '<p id="journey-note"></p></div><div role="alert"></div>'+
 '<footer><button type="button">登出</button><button class="primary-button">下一步 →</button></footer></form>';
 document.body.append(dialog);
 const get=s=>dialog.querySelector(s),form=get('form'),pick=get('#first-mode'),step=get('#identity-step'),back=get('footer button'),next=get('.primary-button'),error=get('[role="alert"]');
 const selected=()=>[...dialog.querySelectorAll('input:checked')].map(x=>x.value);
 for(const field of dialog.querySelectorAll('input'))field.checked=defaults.includes(field.value);
 if(defaults.length===1){
  const hint=document.createElement('p');
  hint.textContent='這個信箱有'+(defaults[0]==='parent'?'家長':'學生')+'邀請，已為你預選身分。可以更改，完成設定後再決定是否接受。';
  step.prepend(hint);
 }
 dialog.oncancel=e=>e.preventDefault();
 back.onclick=()=>{if(!step.hidden){exit();return}step.hidden=false;get('#preference-step').hidden=true;back.textContent='登出';next.textContent='下一步 →';error.textContent=''};
 form.onsubmit=async e=>{
  e.preventDefault();if(next.disabled)return;
  const values=selected();error.textContent='';
  if(!values.length){error.textContent='請至少選擇一種身分';return}
  if(!step.hidden){
   step.hidden=true;get('#preference-step').hidden=false;
   pick.replaceChildren(...preference(values).roles.map(r=>new Option(choices.find(c=>c[0]===r)[1],r)));
   get('#teaching-choice').hidden=!values.includes('teacher');
   get('#journey-note').textContent=[
    values.includes('student')?'學生可在設定接受邀請，連結後即可查看課程。':'',
    values.includes('parent')?'家長可在設定連結孩子，未連結前不會顯示私人資料。':'',
    values.includes('teacher')?'個人家教可先建立教學空間，團隊老師請先接受邀請。':'',
    values.includes('manager')?'團隊管理使用老師身分，僅獲授權的團隊會出現管理功能。':''
   ].join(' ');
   back.textContent='上一步';next.textContent='開始使用';pick.focus();return;
  }
  next.disabled=back.disabled=true;
  try{await save(preference(values,pick.value,get('#teaching-kind').value));dialog.close();dialog.remove()}
  catch{error.textContent='設定尚未儲存，請檢查連線後再試。'}
  finally{next.disabled=back.disabled=false}
 };
 dialog.showModal();
}
export function asCourse(row,role){
 const taipei=stamp=>new Date(Date.parse(stamp)+28800000).toISOString();
 const a=taipei(row.lesson_start),b=taipei(row.lesson_end);
 return {id:'team:'+row.id,source:'team',subject:row.subject,student:'團隊 · '+row.subject,
  lesson_date:a.slice(0,10),start_time:a.slice(11,16),end_time:b.slice(11,16),end_date:b.slice(0,10),
  type:row.status==='completed'?'lesson':row.status==='cancelled'?'leave':'planned',
  calendarRoles:[role]};
}
export function overlaps(rows,item,ignore){
 const stamp=(day,time)=>day+'T'+String(time).slice(0,5);
 const start=l=>stamp(l.lesson_date,l.start_time),end=l=>stamp(l.end_date||l.lesson_date,l.end_time);
 return rows.filter(l=>l.id!==ignore&&l.type!=='leave'&&l.type!=='moved'&&start(l)<end(item)&&start(item)<end(l));
}
